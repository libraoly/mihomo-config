import { splitRuleArgs } from '@/builder/compile'
import type { MihomoConfig, ProxyGroup, ProxyNode } from '@/types/mihomo'

const BUILTIN_TARGETS = new Set(['DIRECT', 'REJECT', 'REJECT-DROP', 'PASS', 'COMPATIBLE'])
const NON_PROXY_MATCH_TARGETS = new Set(['DIRECT', 'REJECT', 'REJECT-DROP', 'PASS'])
const DOMESTIC_DNS_HOST_PATTERNS = [
  /(?:^|\.)doh\.pub$/i,
  /(?:^|\.)dns\.pub$/i,
  /(?:^|\.)alidns\.com$/i,
  /^223\.[56]\.[56]\.[56]$/,
  /^119\.29\.29\.29$/,
  /^1\.12\.12\.12$/,
  /^120\.53\.53\.53$/,
  /^114\.114\.114\.114$/,
  /^180\.76\.76\.76$/
]

function extractListenHost(addr: string): string {
  const trimmed = addr.trim()
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']')
    return closeIdx !== -1 ? trimmed.slice(1, closeIdx).toLowerCase() : trimmed.toLowerCase()
  }
  const colonIdx = trimmed.lastIndexOf(':')
  if (colonIdx === -1) return trimmed.toLowerCase()
  return trimmed.slice(0, colonIdx).toLowerCase()
}

function isLoopbackHost(host: string): boolean {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1'
}

function extractDnsServerHost(entry: string): string | null {
  const cleaned = entry.trim().split('#')[0]?.trim() ?? ''
  if (!cleaned || cleaned === 'system' || cleaned.startsWith('dhcp://')) return null
  if (cleaned.includes('://')) {
    try {
      return new URL(cleaned).hostname.replace(/^\[|\]$/g, '').toLowerCase()
    } catch {
      return null
    }
  }
  return extractListenHost(cleaned)
}

function isDomesticDnsServer(entry: string): boolean {
  const host = extractDnsServerHost(entry)
  if (!host) return false
  return DOMESTIC_DNS_HOST_PATTERNS.some((re) => re.test(host))
}

export interface ValidationIssue {
  level: 'error' | 'warn'
  message: string
}

function compileMihomoRegex(pattern: string): { regex: RegExp | null; error?: string } {
  try {
    let source = pattern
    let flags = ''
    const inlineFlag = /^\(\?([imsu]+)\)/.exec(source)
    const flagChars = inlineFlag?.[1]
    if (inlineFlag && flagChars) {
      if (flagChars.includes('i')) flags += 'i'
      if (flagChars.includes('m')) flags += 'm'
      if (flagChars.includes('s')) flags += 's'
      source = source.slice(inlineFlag[0].length)
    }
    return { regex: new RegExp(source, flags) }
  } catch (err) {
    return { regex: null, error: err instanceof Error ? err.message : String(err) }
  }
}

function proxyMatchesGroup(proxy: ProxyNode, group: ProxyGroup): boolean {
  if (group['exclude-type']) {
    const excludedTypes = new Set(group['exclude-type'].split('|').map((s) => s.trim().toLowerCase()))
    if (excludedTypes.has(proxy.type.toLowerCase())) return false
  }
  if (group.filter) {
    const { regex: includeRe } = compileMihomoRegex(group.filter)
    if (includeRe && !includeRe.test(proxy.name)) return false
  }
  if (group['exclude-filter']) {
    const { regex: excludeRe } = compileMihomoRegex(group['exclude-filter'])
    if (excludeRe && excludeRe.test(proxy.name)) return false
  }
  return true
}

function detectCycles(profileName: string, config: MihomoConfig): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const edges = new Map<string, Set<string>>()
  const dialerNodes = new Set<string>()

  const addEdge = (from: string, to: string) => {
    let set = edges.get(from)
    if (!set) {
      set = new Set()
      edges.set(from, set)
    }
    set.add(to)
  }

  for (const p of config.proxies ?? []) {
    if (p['dialer-proxy']) {
      dialerNodes.add(p.name)
      addEdge(p.name, p['dialer-proxy'])
    }
  }

  for (const g of config['proxy-groups'] ?? []) {
    for (const ref of g.proxies ?? []) {
      addEdge(g.name, ref)
    }
    if (g['include-all'] || g['include-all-proxies']) {
      for (const p of config.proxies ?? []) {
        if (proxyMatchesGroup(p, g)) {
          addEdge(g.name, p.name)
        }
      }
    }
  }

  // 0 = unvisited, 1 = visiting (in stack), 2 = visited
  const state = new Map<string, 0 | 1 | 2>()
  const stack: string[] = []
  const seenSignatures = new Set<string>()

  const dfs = (node: string) => {
    state.set(node, 1)
    stack.push(node)

    for (const next of edges.get(node) ?? []) {
      const nextState = state.get(next) ?? 0
      if (nextState === 1) {
        const idx = stack.indexOf(next)
        const cycle = stack.slice(idx)
        const minNode = [...cycle].sort()[0]
        const minIdx = minNode ? cycle.indexOf(minNode) : 0
        const canonical = [...cycle.slice(minIdx), ...cycle.slice(0, minIdx)].join('->')
        if (!seenSignatures.has(canonical)) {
          seenSignatures.add(canonical)
          const cycleDisplay = [...cycle, next].join(' -> ')
          const involvesDialer = cycle.some((n) => dialerNodes.has(n))
          issues.push({
            level: 'error',
            message: involvesDialer
              ? `[${profileName}] 检测到 dialer-proxy 循环引用：${cycleDisplay}（请调整 dialer-proxy 目标、为策略组添加 exclude-filter，或改用 includeAllProviders）`
              : `[${profileName}] 检测到策略组循环引用：${cycleDisplay}`
          })
        }
      } else if (nextState === 0 && edges.has(next)) {
        dfs(next)
      }
    }

    stack.pop()
    state.set(node, 2)
  }

  for (const node of edges.keys()) {
    if ((state.get(node) ?? 0) === 0) {
      dfs(node)
    }
  }

  return issues
}

export function validateMihomoConfig(profileName: string, config: MihomoConfig): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const proxyNames = new Set((config.proxies ?? []).map((p) => p.name))
  const groupNames = new Set((config['proxy-groups'] ?? []).map((g) => g.name))
  const providerNames = new Set(Object.keys(config['proxy-providers'] ?? {}))

  const isKnownTarget = (name: string) => BUILTIN_TARGETS.has(name) || groupNames.has(name) || proxyNames.has(name)

  for (const g of config['proxy-groups'] ?? []) {
    const hasExplicitProxies = Boolean(g.proxies && g.proxies.length > 0)
    const hasExplicitUse = Boolean(g.use && g.use.length > 0)
    const hasIncludeAll = Boolean(g['include-all'])
    const hasIncludeAllProxies = Boolean(g['include-all-proxies'])
    const hasIncludeAllProviders = Boolean(g['include-all-providers'])

    if (!hasExplicitProxies && !hasExplicitUse && !hasIncludeAll && !hasIncludeAllProxies && !hasIncludeAllProviders) {
      issues.push({
        level: 'error',
        message: `[${profileName}] 策略组 "${g.name}" 缺少节点来源，必须至少配置 proxies、use 或 include-all* 之一`
      })
    } else if (
      hasIncludeAllProviders &&
      !hasExplicitProxies &&
      !hasExplicitUse &&
      !hasIncludeAll &&
      !hasIncludeAllProxies &&
      providerNames.size === 0
    ) {
      issues.push({
        level: 'error',
        message: `[${profileName}] 策略组 "${g.name}" 仅配置了 include-all-providers，但当前未定义任何 proxy-providers`
      })
    }

    for (const ref of g.proxies ?? []) {
      if (!isKnownTarget(ref)) {
        issues.push({
          level: 'error',
          message: `[${profileName}] 策略组 "${g.name}" 引用了未定义的目标 "${ref}"`
        })
      }
    }

    if (g.default) {
      const explicitProxies = new Set(g.proxies ?? [])
      if (g.proxies && g.proxies.length > 0 && !explicitProxies.has(g.default) && !g['include-all']) {
        issues.push({
          level: 'error',
          message: `[${profileName}] 策略组 "${g.name}" 的 default "${g.default}" 不在其 proxies 列表中`
        })
      } else if (!g.proxies?.includes(g.default) && groupNames.has(g.default)) {
        issues.push({
          level: 'error',
          message: `[${profileName}] 策略组 "${g.name}" 的 default "${g.default}" 是策略组，必须显式写入 proxies 数组（include-all 不包含策略组）`
        })
      }
    }

    if (g.filter) {
      const { error } = compileMihomoRegex(g.filter)
      if (error) {
        issues.push({
          level: 'warn',
          message: `[${profileName}] 策略组 "${g.name}" 的 filter 正则 "${g.filter}" 无法解析：${error}`
        })
      }
    }

    if (g['exclude-filter']) {
      const { error } = compileMihomoRegex(g['exclude-filter'])
      if (error) {
        issues.push({
          level: 'warn',
          message: `[${profileName}] 策略组 "${g.name}" 的 exclude-filter 正则 "${g['exclude-filter']}" 无法解析：${error}`
        })
      }
    }

    for (const u of g.use ?? []) {
      if (!providerNames.has(u)) {
        issues.push({
          level: 'error',
          message: `[${profileName}] 策略组 "${g.name}" 的 use 引用了未定义的 proxy-provider "${u}"`
        })
      }
    }
  }

  for (const p of config.proxies ?? []) {
    const dialer = p['dialer-proxy']
    if (typeof dialer === 'string' && dialer && !isKnownTarget(dialer)) {
      issues.push({
        level: 'error',
        message: `[${profileName}] 节点 "${p.name}" 的 dialer-proxy 引用了未定义目标 "${dialer}"`
      })
    }
  }

  issues.push(...detectCycles(profileName, config))

  const ruleProviders = config['rule-providers'] ?? {}
  const ruleProviderNames = new Set(Object.keys(ruleProviders))

  for (const [providerName, provider] of Object.entries(ruleProviders)) {
    if (provider.behavior === 'classical' && provider.format === 'mrs') {
      issues.push({
        level: 'error',
        message: `[${profileName}] rule-provider "${providerName}" 的 behavior 为 classical，不支持 format: mrs`
      })
    }
    if (provider.proxy && !isKnownTarget(provider.proxy)) {
      issues.push({
        level: 'error',
        message: `[${profileName}] rule-provider "${providerName}" 的 proxy 引用了未定义目标 "${provider.proxy}"`
      })
    }
  }

  const seenDnsPolicyProviders = new Map<string, string>()

  const validateDnsRuleSetRef = (expr: string, fieldLabel: string, trackDuplicates = false) => {
    if (!expr.startsWith('rule-set:')) return
    const names = expr
      .slice('rule-set:'.length)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    if (names.length === 0) {
      issues.push({
        level: 'error',
        message: `[${profileName}] ${fieldLabel} 的 rule-set 引用不能为空："${expr}"`
      })
      return
    }
    for (const name of names) {
      const provider = ruleProviders[name]
      if (!provider) {
        issues.push({
          level: 'error',
          message: `[${profileName}] ${fieldLabel} 引用了未定义的 rule-provider "${name}"`
        })
      } else if (provider.behavior !== 'domain') {
        issues.push({
          level: 'error',
          message: `[${profileName}] ${fieldLabel} 引用的 rule-provider "${name}" 必须是 domain behavior（当前为 ${provider.behavior}）`
        })
      }
      if (trackDuplicates) {
        const prev = seenDnsPolicyProviders.get(name)
        if (prev && prev !== expr) {
          issues.push({
            level: 'warn',
            message: `[${profileName}] dns.nameserver-policy 在多条策略中重复引用了 rule-provider "${name}"，可能导致 DNS 分流结果不确定`
          })
        } else {
          seenDnsPolicyProviders.set(name, expr)
        }
      }
    }
  }

  for (const policyKey of Object.keys(config.dns?.['nameserver-policy'] ?? {})) {
    validateDnsRuleSetRef(policyKey, 'dns.nameserver-policy', true)
  }

  for (const filterItem of config.dns?.['fake-ip-filter'] ?? []) {
    validateDnsRuleSetRef(filterItem, 'dns.fake-ip-filter')
  }

  if (config['external-controller']) {
    const controllerHost = extractListenHost(config['external-controller'])
    const hasSecret = Boolean(config.secret?.trim())
    if (!hasSecret) {
      if (!isLoopbackHost(controllerHost)) {
        issues.push({
          level: 'error',
          message: `[${profileName}] external-controller (${config['external-controller']}) 监听了非回环地址但未配置 secret，存在未授权控制风险`
        })
      } else {
        issues.push({
          level: 'warn',
          message: `[${profileName}] external-controller (${config['external-controller']}) 未配置 secret，建议设置鉴权密钥以防止本地浏览器跨站访问`
        })
      }
    }
  }

  if (config.dns?.enable !== false) {
    if (config.dns?.['respect-rules'] && !(config.dns['proxy-server-nameserver']?.length ?? 0)) {
      issues.push({
        level: 'error',
        message: `[${profileName}] 启用 dns.respect-rules 时必须配置 dns.proxy-server-nameserver，否则 mihomo 启动失败`
      })
    }

    if (config['allow-lan'] === false && config.dns?.listen) {
      const dnsHost = extractListenHost(config.dns.listen)
      if (!isLoopbackHost(dnsHost)) {
        issues.push({
          level: 'warn',
          message: `[${profileName}] allow-lan 为 false，但 dns.listen (${config.dns.listen}) 监听了非回环地址，可能向局域网暴露开放 DNS`
        })
      }
    }
  }

  let matchTarget: string | undefined
  const ruleSetPosition = new Map<string, number>()

  for (const [idx, rule] of (config.rules ?? []).entries()) {
    const parts = splitRuleArgs(rule)
    const type = parts[0]
    if (type === 'MATCH') {
      const target = parts[1]
      matchTarget = target
      if (target && !isKnownTarget(target)) {
        issues.push({
          level: 'error',
          message: `[${profileName}] MATCH 规则引用了未定义目标 "${target}"`
        })
      }
      continue
    }

    if (type === 'RULE-SET') {
      const providerKey = parts[1]
      const target = parts[2]
      if (providerKey && !ruleSetPosition.has(providerKey)) {
        ruleSetPosition.set(providerKey, idx)
      }
      if (providerKey && !ruleProviderNames.has(providerKey)) {
        issues.push({
          level: 'error',
          message: `[${profileName}] RULE-SET 引用了未定义的 rule-provider "${providerKey}"`
        })
      }
      if (target && !isKnownTarget(target)) {
        issues.push({
          level: 'error',
          message: `[${profileName}] RULE-SET "${providerKey}" 引用了未定义目标 "${target}"`
        })
      }
      continue
    }

    if (type === 'SUB-RULE') {
      continue
    }

    const target = parts[2]
    if (target && !isKnownTarget(target)) {
      issues.push({
        level: 'error',
        message: `[${profileName}] 规则 "${rule}" 引用了未定义目标 "${target}"`
      })
    }
  }

  const proxyByDefault = Boolean(matchTarget && !NON_PROXY_MATCH_TARGETS.has(matchTarget))
  if (proxyByDefault) {
    if (config.dns?.enable !== false && config.dns?.nameserver?.some(isDomesticDnsServer)) {
      issues.push({
        level: 'warn',
        message: `[${profileName}] MATCH 默认走代理 ("${matchTarget}")，但 dns.nameserver 包含国内 DNS，未命中规则的海外域名可能触发 DNS 泄露`
      })
    }

    if (config.dns?.['enhanced-mode'] === 'fake-ip') {
      for (const rule of config.rules ?? []) {
        const parts = splitRuleArgs(rule)
        if (parts[0] === 'GEOIP' && parts[1]?.toLowerCase() !== 'private' && !parts.includes('no-resolve')) {
          issues.push({
            level: 'warn',
            message: `[${profileName}] 规则 "${rule}" 未附加 no-resolve，在 fake-ip 模式下会对所有未命中域名的连接强制本地 DNS 解析并可能导致泄露`
          })
        }
      }
    }

    for (const suffix of ['domain', 'classical', 'ip'] as const) {
      const directPos = ruleSetPosition.get(`direct-${suffix}`)
      if (directPos === undefined) continue
      for (const higher of ['ai', 'proxy'] as const) {
        const higherPos = ruleSetPosition.get(`${higher}-${suffix}`)
        if (higherPos !== undefined && directPos < higherPos) {
          issues.push({
            level: 'warn',
            message: `[${profileName}] 规则顺序风险：direct-${suffix} 位于 ${higher}-${suffix} 之前，重叠条目会优先直连导致代理泄露`
          })
        }
      }
    }
  }

  return issues
}
