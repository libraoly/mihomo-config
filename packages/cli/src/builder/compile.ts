import { mergeGroups } from '@/dsl/create'
import { compileRuleset, serializeRuleProviderYaml } from '@/pipeline/compiler'
import { demoteRules } from '@/pipeline/demoter'
import type { ProfileDef, ResolvedConfig, RouteEntry, RulesetDef, RulesetManifest } from '@/types/config'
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

function resolvePublicBehaviors(ruleset: RulesetDef, manifest: RulesetManifest | null): DemoteType[] {
  const allowed = ruleset.behaviors ? new Set<DemoteType>(ruleset.behaviors) : null

  if (manifest) {
    const matched = manifest.entries.filter((e) => e.ruleset === ruleset.name).map((e) => e.demoteType)
    if (matched.length > 0) {
      return allowed ? matched.filter((b) => allowed.has(b)) : matched
    }
  }

  const hasSources = (ruleset.sources?.length ?? 0) > 0
  if (!hasSources && ruleset.rules && ruleset.rules.length > 0) {
    const demoted = demoteRules(ruleset.rules, { keepProcessRules: ruleset.keepProcessRules ?? true })
    const behaviors: DemoteType[] = []
    if (demoted.domains.size > 0 && (!allowed || allowed.has('domain'))) behaviors.push('domain')
    if (demoted.ips.size > 0 && (!allowed || allowed.has('ip'))) behaviors.push('ip')
    if (demoted.classical.size > 0 && (!allowed || allowed.has('classical'))) behaviors.push('classical')
    return behaviors
  }

  return [...(ruleset.behaviors ?? ['domain', 'ip', 'classical'])]
}

function formatInlineRule(rawRule: string, defaultTarget: string): string {
  const parts = splitRuleArgs(rawRule)
  const type = parts[0] ?? ''

  if (type === 'MATCH') {
    return parts.length >= 2 ? rawRule : `MATCH,${defaultTarget}`
  }

  if (parts.length === 2 && type) {
    return IP_RULE_TYPES.has(type)
      ? `${type},${parts[1]},${defaultTarget},no-resolve`
      : `${type},${parts[1]},${defaultTarget}`
  }

  if (parts.length === 3 && parts[2] === 'no-resolve') {
    return `${type},${parts[1]},${defaultTarget},no-resolve`
  }

  return rawRule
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
  manifest: RulesetManifest | null
  timestamp: string
}

/** 将 base、profile 与 rulesets 编译为 MihomoConfig */
export function compileProfile(input: CompileProfileInput): CompiledProfile {
  const { profile, resolved, manifest, timestamp } = input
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

  const ruleProviders: Record<string, RuleProvider> = {}
  const finalRules: string[] = []
  const extraFakeIpFilter: string[] = []
  const extraSkipSniff: string[] = []
  const extraTunExclude: string[] = []

  for (const route of orderedRoutes) {
    if ('match' in route) {
      finalRules.push(`MATCH,${route.match}`)
      continue
    }

    if ('rule' in route) {
      finalRules.push(formatInlineRule(route.rule, route.target))
      continue
    }

    const ruleset = rulesetMap.get(route.ruleset)
    if (!ruleset) {
      throw new Error(`[${profile.name}] 路由引用的规则集 "${route.ruleset}" 未定义`)
    }

    if (ruleset.fakeIpFilter) extraFakeIpFilter.push(...ruleset.fakeIpFilter)
    if (ruleset.skipSniff) extraSkipSniff.push(...ruleset.skipSniff)
    if (ruleset.tunExclude) extraTunExclude.push(...ruleset.tunExclude)

    if (!ruleset.private) {
      if (!resolved.providerBaseUrl) {
        throw new Error(`[${profile.name}] 公开规则集 "${ruleset.name}" 需要配置 providerBaseUrl`)
      }
      const behaviors = resolvePublicBehaviors(ruleset, manifest)
      for (const demoteType of behaviors) {
        const key = `${ruleset.name}-${demoteType}`
        const filename = `${key}.yaml`
        ruleProviders[key] = {
          type: 'http',
          behavior: demoteType === 'domain' ? 'domain' : demoteType === 'ip' ? 'ipcidr' : 'classical',
          url: `${resolved.providerBaseUrl}/${filename}`,
          path: `./rule-providers/${filename}`,
          interval: resolved.providerInterval
        }
        finalRules.push(
          demoteType === 'ip' ? `RULE-SET,${key},${route.target},no-resolve` : `RULE-SET,${key},${route.target}`
        )
      }
      continue
    }

    const privateRules = ruleset.rules ?? []
    if (route.mode === 'file') {
      const compiled = compileRuleset([
        demoteRules(privateRules, { keepProcessRules: ruleset.keepProcessRules ?? true })
      ])
      const allowedBehaviors = ruleset.behaviors ? new Set<DemoteType>(ruleset.behaviors) : null
      const buckets: Array<{ type: DemoteType; items: string[] }> = [
        { type: 'domain', items: compiled.domains },
        { type: 'ip', items: compiled.ips },
        { type: 'classical', items: compiled.classical }
      ]
      for (const bucket of buckets) {
        if (bucket.items.length === 0) continue
        if (allowedBehaviors && !allowedBehaviors.has(bucket.type)) continue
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
          path: `./rule-providers/${profile.name}/${filename}`
        }
        finalRules.push(
          bucket.type === 'ip' ? `RULE-SET,${key},${route.target},no-resolve` : `RULE-SET,${key},${route.target}`
        )
      }
    } else {
      for (const r of privateRules) {
        const trimmed = r.trim()
        if (!trimmed || trimmed.startsWith('#')) continue
        finalRules.push(formatInlineRule(trimmed, route.target))
      }
    }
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

  const mergedFakeIpFilter = uniqueMerge(
    uniqueMerge(base.dns?.['fake-ip-filter'], profile.dns?.['fake-ip-filter']),
    extraFakeIpFilter
  )
  const mergedNameserverPolicy = mergeRecord(base.dns?.['nameserver-policy'], profile.dns?.['nameserver-policy'])
  const mergedHosts = mergeRecord(base.dns?.hosts, profile.dns?.hosts)
  const mergedDns: DnsConfig | undefined =
    base.dns || profile.dns || extraFakeIpFilter.length > 0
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
