import { mergeGroups } from '@/dsl/create'
import { compileRuleset, serializeRuleProviderYaml } from '@/pipeline/compiler'
import { collectCustomItems } from '@/pipeline/custom'
import { demoteRules } from '@/pipeline/demoter'
import type { ManifestDemoteType, ProfileDef, ResolvedConfig, RouteEntry } from '@/types/config'
import type {
  DemoteType,
  DnsConfig,
  MihomoConfig,
  ProxyGroup,
  ProxyNode,
  ProxyProvider,
  RuleProvider,
  SnifferConfig,
  TunConfig
} from '@/types/mihomo'

const IP_RULE_TYPES = new Set([
  'IP-CIDR',
  'IP-CIDR6',
  'IP-SUFFIX',
  'IP-ASN',
  'GEOIP',
  'SRC-GEOIP',
  'SRC-IP-ASN',
  'SRC-IP-CIDR',
  'SRC-IP-SUFFIX'
])

const ALL_DEMOTE_TYPES: readonly DemoteType[] = ['domain', 'ip', 'classical']

/**
 * 按顶层逗号拆分 Mihomo 规则字符串，忽略括号内部逗号
 */
export function splitRuleArgs(rule: string): string[] {
  const parts: string[] = []
  let current = ''
  let depth = 0

  for (const ch of rule) {
    if (ch === '(') {
      depth++
      current += ch
    } else if (ch === ')') {
      if (depth > 0) depth--
      current += ch
    } else if (ch === ',' && depth === 0) {
      parts.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }

  parts.push(current.trim())
  return parts
}

function uniqueMerge(base?: readonly string[], extra?: readonly string[]): string[] | undefined {
  const merged = [...(base ?? []), ...(extra ?? [])]
  if (merged.length === 0) return undefined
  return Array.from(new Set(merged))
}

function mergeRecord<T extends Record<string, unknown>>(base?: T, extra?: T): T | undefined {
  if (!base && !extra) return undefined
  return { ...base, ...extra } as T
}

function mergeByName<T extends { name: string }>(baseItems: readonly T[], extraItems: readonly T[]): T[] {
  const result = baseItems.map((item) => ({ ...item }))
  const indexByName = new Map(result.map((item, idx) => [item.name, idx]))

  for (const extra of extraItems) {
    const existingIdx = indexByName.get(extra.name)
    if (existingIdx !== undefined) {
      result[existingIdx] = { ...extra }
    } else {
      indexByName.set(extra.name, result.length)
      result.push({ ...extra })
    }
  }
  return result
}

function formatInlineRule(rawRule: string, defaultTarget: string, noResolve = true): string {
  const parts = splitRuleArgs(rawRule)
  const type = parts[0] ?? ''

  if (type === 'MATCH') {
    return parts.length >= 2 ? rawRule : `MATCH,${defaultTarget}`
  }

  if (parts.length === 2 && type) {
    return IP_RULE_TYPES.has(type) && noResolve
      ? `${type},${parts[1]},${defaultTarget},no-resolve`
      : `${type},${parts[1]},${defaultTarget}`
  }

  if (parts.length === 3 && parts[2] === 'no-resolve') {
    return noResolve ? `${type},${parts[1]},${defaultTarget},no-resolve` : `${type},${parts[1]},${defaultTarget}`
  }

  return rawRule
}

function formatRuleSetRule(key: string, target: string, demoteType: DemoteType): string {
  return demoteType === 'domain' ? `RULE-SET,${key},${target}` : `RULE-SET,${key},${target},no-resolve`
}

function createHttpRuleProvider(params: {
  key: string
  demoteType: ManifestDemoteType
  baseUrl: string
  interval: number
  proxy?: string
}): RuleProvider {
  const format = params.demoteType === 'classical' ? 'yaml' : 'mrs'
  const behavior = params.demoteType === 'ip' ? 'ipcidr' : params.demoteType === 'classical' ? 'classical' : 'domain'
  const filename = `${params.key}.${format}`

  return {
    type: 'http',
    behavior,
    format,
    url: `${params.baseUrl}/${filename}`,
    path: `./rule-providers/${filename}`,
    interval: params.interval,
    ...(params.proxy ? { proxy: params.proxy } : {})
  }
}

function resolveRuleSetExpression(expr: string, profileName: string): string {
  if (!expr.startsWith('rule-set:')) return expr

  const tokenMap: Record<string, string> = {
    'custom-direct-domain': `custom-${profileName}-direct-domain`,
    'custom-direct-ip': `custom-${profileName}-direct-ip`,
    'custom-direct-classical': `custom-${profileName}-direct-classical`,
    'custom-proxy-domain': `custom-${profileName}-proxy-domain`,
    'custom-proxy-ip': `custom-${profileName}-proxy-ip`,
    'custom-proxy-classical': `custom-${profileName}-proxy-classical`,
    'custom-fakeip': `custom-${profileName}-fakeip`
  }

  const names = expr
    .slice('rule-set:'.length)
    .split(',')
    .map((part) => {
      const trimmed = part.trim()
      return tokenMap[trimmed] ?? trimmed
    })

  return `rule-set:${names.join(',')}`
}

function expandNameserverPolicy(
  policy: Record<string, string | string[]> | undefined,
  profileName: string
): Record<string, string | string[]> | undefined {
  if (!policy) return undefined
  const expanded: Record<string, string | string[]> = {}
  for (const [key, value] of Object.entries(policy)) {
    expanded[resolveRuleSetExpression(key, profileName)] = value
  }
  return expanded
}

function isDnsResolvingGeoipRule(rule: string): boolean {
  const parts = splitRuleArgs(rule)
  return parts[0] === 'GEOIP' && !parts.includes('no-resolve')
}

export interface LocalRuleFile {
  filename: string
  content: string
}

export interface CompiledProfile {
  config: MihomoConfig
  localRuleFiles: LocalRuleFile[]
  warnings: string[]
}

export interface CompileProfileInput {
  profile: ProfileDef
  resolved: ResolvedConfig
  timestamp: string
}

/** 将 base、profile 与 rulesets 编译为 MihomoConfig */
export function compileProfile(input: CompileProfileInput): CompiledProfile {
  const { profile, resolved, timestamp } = input
  const base = resolved.base
  if (!base) {
    throw new Error(`[${profile.name}] 缺少 base 配置`)
  }
  const rulesetMap = new Map(resolved.rulesets.map((r) => [r.name, r]))
  const warnings: string[] = []
  const localRuleFiles: LocalRuleFile[] = []

  const mergedProxies: ProxyNode[] = mergeByName(base.proxies?.proxies ?? [], profile.proxies?.proxies ?? [])

  const mergedProxyProviders: Record<string, ProxyProvider> = {
    ...base.proxies?.providers,
    ...profile.proxies?.providers
  }

  const excluded = new Set(profile.excludeRulesets ?? [])
  const baseNonMatch: RouteEntry[] = []
  const baseMatch: RouteEntry[] = []

  for (const entry of base.routes) {
    if ('match' in entry) {
      baseMatch.push(entry)
      continue
    }
    if ('ruleset' in entry && excluded.has(entry.ruleset)) continue
    baseNonMatch.push(entry)
  }

  const orderedRoutes: RouteEntry[] = [
    ...(profile.prependRoutes ?? []),
    ...baseNonMatch,
    ...(profile.appendRoutes ?? []),
    ...baseMatch
  ]

  const customItems = collectCustomItems(base, profile)
  const ruleProviders: Record<string, RuleProvider> = {}
  const finalRules: string[] = []
  const publicFakeIpFilter: string[] = []
  const privateFakeIpFilter: string[] = []
  const extraSkipSniff: string[] = [...customItems.skipSniff]
  const extraTunExclude: string[] = [...customItems.tunExclude]

  const emittedProviderKeys = new Set<string>()
  const referencedPublicBehaviors = new Map<string, Set<DemoteType>>()
  const referencedCustomBehaviors = new Map<'direct' | 'proxy', Set<DemoteType>>()
  let firstNonPrivatePublicRuleIdx = -1

  const recordEmittedKey = (key: string) => {
    if (emittedProviderKeys.has(key)) {
      warnings.push(`[${profile.name}] rule-provider "${key}" 在规则表中被重复引用`)
    }
    emittedProviderKeys.add(key)
  }

  for (const route of orderedRoutes) {
    if ('match' in route) {
      finalRules.push(`MATCH,${route.match}`)
      continue
    }

    if ('rule' in route) {
      finalRules.push(formatInlineRule(route.rule, route.target, route.noResolve ?? true))
      continue
    }

    if ('custom' in route) {
      if (!resolved.providerBaseUrl) {
        throw new Error(`[${profile.name}] 自定义规则集 "custom-${route.custom}" 需要配置 providerBaseUrl`)
      }

      const target =
        route.custom === 'direct'
          ? (profile.custom?.directTarget ?? base.custom?.directTarget ?? route.target)
          : (profile.custom?.proxyTarget ?? base.custom?.proxyTarget ?? route.target)

      if (!target) {
        throw new Error(`[${profile.name}] 自定义规则集路由 custom="${route.custom}" 缺少 target`)
      }

      const behaviors = route.behaviors ?? ALL_DEMOTE_TYPES
      let seen = referencedCustomBehaviors.get(route.custom)
      if (!seen) {
        seen = new Set()
        referencedCustomBehaviors.set(route.custom, seen)
      }

      for (const demoteType of behaviors) {
        const key = `custom-${profile.name}-${route.custom}-${demoteType}`
        if (!ruleProviders[key]) {
          ruleProviders[key] = createHttpRuleProvider({
            key,
            demoteType,
            baseUrl: resolved.providerBaseUrl,
            interval: resolved.customProviderInterval,
            proxy: resolved.providerProxy
          })
        }
        recordEmittedKey(key)
        seen.add(demoteType)
        finalRules.push(formatRuleSetRule(key, target, demoteType))
      }
      continue
    }

    const ruleset = rulesetMap.get(route.ruleset)
    if (!ruleset) {
      throw new Error(`[${profile.name}] 路由引用的规则集 "${route.ruleset}" 未定义`)
    }

    if (ruleset.fakeIpFilter) {
      if (ruleset.private) {
        privateFakeIpFilter.push(...ruleset.fakeIpFilter)
      } else {
        publicFakeIpFilter.push(...ruleset.fakeIpFilter)
      }
    }
    if (ruleset.skipSniff) extraSkipSniff.push(...ruleset.skipSniff)
    if (ruleset.tunExclude) extraTunExclude.push(...ruleset.tunExclude)

    if (!ruleset.private) {
      if (!resolved.providerBaseUrl) {
        throw new Error(`[${profile.name}] 公开规则集 "${ruleset.name}" 需要配置 providerBaseUrl`)
      }

      const allowed = ruleset.behaviors ?? ALL_DEMOTE_TYPES
      const allowedSet = new Set<DemoteType>(allowed)
      const selected = route.behaviors ? [...route.behaviors] : [...allowed]

      for (const b of selected) {
        if (!allowedSet.has(b)) {
          throw new Error(`[${profile.name}] 路由引用规则集 "${ruleset.name}" 的 behavior "${b}" 未在规则集定义中启用`)
        }
      }

      let seen = referencedPublicBehaviors.get(ruleset.name)
      if (!seen) {
        seen = new Set()
        referencedPublicBehaviors.set(ruleset.name, seen)
      }

      for (const demoteType of selected) {
        const key = `${ruleset.name}-${demoteType}`
        if (!ruleProviders[key]) {
          ruleProviders[key] = createHttpRuleProvider({
            key,
            demoteType,
            baseUrl: resolved.providerBaseUrl,
            interval: resolved.providerInterval,
            proxy: resolved.providerProxy
          })
        }
        recordEmittedKey(key)
        seen.add(demoteType)
        if (firstNonPrivatePublicRuleIdx === -1 && ruleset.name !== 'private') {
          firstNonPrivatePublicRuleIdx = finalRules.length
        }
        finalRules.push(formatRuleSetRule(key, route.target, demoteType))
      }
      continue
    }

    const privateRules = ruleset.rules ?? []
    if (route.mode === 'file') {
      const compiled = compileRuleset([
        demoteRules(privateRules, { keepProcessRules: ruleset.keepProcessRules ?? true })
      ])
      const allowedBehaviors = ruleset.behaviors ? new Set<DemoteType>(ruleset.behaviors) : null
      const requestedBehaviors = route.behaviors ? new Set<DemoteType>(route.behaviors) : null
      const buckets: Array<{ type: DemoteType; items: string[] }> = [
        { type: 'domain', items: compiled.domains },
        { type: 'ip', items: compiled.ips },
        { type: 'classical', items: compiled.classical }
      ]
      for (const bucket of buckets) {
        if (bucket.items.length === 0) continue
        if (allowedBehaviors && !allowedBehaviors.has(bucket.type)) continue
        if (requestedBehaviors && !requestedBehaviors.has(bucket.type)) continue
        const key = `${ruleset.name}-${bucket.type}`
        const filename = `${key}.yaml`
        localRuleFiles.push({
          filename,
          content: serializeRuleProviderYaml(bucket.items, {
            name: key,
            updated: timestamp,
            total: bucket.items.length
          })
        })
        ruleProviders[key] = {
          type: 'file',
          behavior: bucket.type === 'domain' ? 'domain' : bucket.type === 'ip' ? 'ipcidr' : 'classical',
          format: 'yaml',
          path: `./rule-providers/${profile.name}/${filename}`
        }
        recordEmittedKey(key)
        finalRules.push(formatRuleSetRule(key, route.target, bucket.type))
      }
    } else {
      for (const r of privateRules) {
        const trimmed = r.trim()
        if (!trimmed || trimmed.startsWith('#')) continue
        finalRules.push(formatInlineRule(trimmed, route.target, true))
      }
    }
  }

  for (const [rulesetName, seen] of referencedPublicBehaviors) {
    const ruleset = rulesetMap.get(rulesetName)
    if (!ruleset) continue
    const expected = ruleset.behaviors ?? ALL_DEMOTE_TYPES
    for (const b of expected) {
      if (!seen.has(b)) {
        warnings.push(`[${profile.name}] 公开规则集 "${rulesetName}" 的 behavior "${b}" 未在任何路由中被引用`)
      }
    }
  }

  for (const [kind, seen] of referencedCustomBehaviors) {
    for (const b of ALL_DEMOTE_TYPES) {
      if (!seen.has(b)) {
        warnings.push(`[${profile.name}] 自定义规则集 "custom-${profile.name}-${kind}" 的 behavior "${b}" 未被引用`)
      }
    }
  }

  if (profile.blockQuic ?? base.blockQuic) {
    const quicRejectRule = 'AND,((NETWORK,UDP),(DST-PORT,443)),REJECT'
    const geoipIdx = finalRules.findIndex(isDnsResolvingGeoipRule)
    const matchIdx = finalRules.findIndex((r) => splitRuleArgs(r)[0] === 'MATCH')
    const insertIdx =
      firstNonPrivatePublicRuleIdx !== -1
        ? firstNonPrivatePublicRuleIdx
        : geoipIdx !== -1
          ? geoipIdx
          : matchIdx !== -1
            ? matchIdx
            : finalRules.length
    finalRules.splice(insertIdx, 0, quicRejectRule)
  }

  const mergedRouteExclude = uniqueMerge(
    uniqueMerge(base.tun?.['route-exclude-address'], profile.tun?.['route-exclude-address']),
    extraTunExclude
  )
  const mergedTun: TunConfig | undefined =
    base.tun || profile.tun || extraTunExclude.length > 0
      ? {
          ...base.tun,
          ...profile.tun,
          ...(mergedRouteExclude ? { 'route-exclude-address': mergedRouteExclude } : {})
        }
      : undefined

  const hasCustom = Boolean(base.custom || profile.custom || orderedRoutes.some((r) => 'custom' in r))
  let mergedFakeIpFilter: string[] | undefined
  if (hasCustom) {
    if (!resolved.providerBaseUrl) {
      throw new Error(`[${profile.name}] 自定义 fake-ip-filter 规则集需要配置 providerBaseUrl`)
    }
    const fakeIpKey = `custom-${profile.name}-fakeip`
    ruleProviders[fakeIpKey] = createHttpRuleProvider({
      key: fakeIpKey,
      demoteType: 'fakeip',
      baseUrl: resolved.providerBaseUrl,
      interval: resolved.customProviderInterval,
      proxy: resolved.providerProxy
    })
    mergedFakeIpFilter = uniqueMerge([`rule-set:${fakeIpKey}`], privateFakeIpFilter)
  } else {
    mergedFakeIpFilter = uniqueMerge(uniqueMerge(base.dns?.['fake-ip-filter'], profile.dns?.['fake-ip-filter']), [
      ...publicFakeIpFilter,
      ...privateFakeIpFilter
    ])
  }

  const mergedNameserverPolicy = expandNameserverPolicy(
    mergeRecord(base.dns?.['nameserver-policy'], profile.dns?.['nameserver-policy']),
    profile.name
  )
  const mergedHosts = mergeRecord(base.dns?.hosts, profile.dns?.hosts)
  const mergedDns: DnsConfig | undefined =
    base.dns || profile.dns || (mergedFakeIpFilter?.length ?? 0) > 0
      ? {
          ...base.dns,
          ...profile.dns,
          ...(mergedFakeIpFilter ? { 'fake-ip-filter': mergedFakeIpFilter } : {}),
          ...(mergedNameserverPolicy ? { 'nameserver-policy': mergedNameserverPolicy } : {}),
          ...(mergedHosts ? { hosts: mergedHosts } : {})
        }
      : undefined

  const mergedSkipDomain = uniqueMerge(
    uniqueMerge(base.sniffer?.['skip-domain'], profile.sniffer?.['skip-domain']),
    extraSkipSniff
  )
  const mergedForceDomain = uniqueMerge(base.sniffer?.['force-domain'], profile.sniffer?.['force-domain'])
  const mergedSniffer: SnifferConfig | undefined =
    base.sniffer || profile.sniffer || extraSkipSniff.length > 0
      ? {
          ...base.sniffer,
          ...profile.sniffer,
          ...(mergedForceDomain ? { 'force-domain': mergedForceDomain } : {}),
          ...(mergedSkipDomain ? { 'skip-domain': mergedSkipDomain } : {})
        }
      : undefined

  const mergedGroups: ProxyGroup[] = mergeGroups(base.groups, profile.groups, profile.name)

  const mihomoConfig: MihomoConfig = {
    ...base.general,
    ...profile.general,
    ...(mergedTun ? { tun: mergedTun } : {}),
    ...(mergedDns ? { dns: mergedDns } : {}),
    ...(mergedSniffer ? { sniffer: mergedSniffer } : {}),
    ...(mergedProxies.length > 0 ? { proxies: mergedProxies } : {}),
    ...(Object.keys(mergedProxyProviders).length > 0 ? { 'proxy-providers': mergedProxyProviders } : {}),
    'proxy-groups': mergedGroups,
    'rule-providers': ruleProviders,
    rules: finalRules
  }

  return {
    config: mihomoConfig,
    localRuleFiles,
    warnings
  }
}
