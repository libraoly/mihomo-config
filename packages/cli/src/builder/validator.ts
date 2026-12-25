import { splitRuleArgs } from '@/builder/compile'
import type { MihomoConfig, ProxyGroup, ProxyNode } from '@/types/mihomo'

const BUILTIN_TARGETS = new Set(['DIRECT', 'REJECT', 'REJECT-DROP', 'PASS', 'COMPATIBLE'])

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

  const validateDnsRuleSetRef = (expr: string, fieldLabel: string) => {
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
    }
  }

  for (const policyKey of Object.keys(config.dns?.['nameserver-policy'] ?? {})) {
    validateDnsRuleSetRef(policyKey, 'dns.nameserver-policy')
  }

  for (const filterItem of config.dns?.['fake-ip-filter'] ?? []) {
    validateDnsRuleSetRef(filterItem, 'dns.fake-ip-filter')
  }

  for (const rule of config.rules ?? []) {
    const parts = splitRuleArgs(rule)
    const type = parts[0]
    if (type === 'MATCH') {
      const target = parts[1]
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

  return issues
}
