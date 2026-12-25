import type { CompiledResult } from '@/pipeline/compiler'
import { normalizeDomain } from '@/pipeline/demoter'
import { validateDomainSetEntry } from '@/pipeline/validator'
import type { BaseConfigDef, CustomFragmentDef, CustomRuleItem, ProfileDef, RulesetDef } from '@/types/config'

export function isCustomFragment(item: CustomRuleItem): item is CustomFragmentDef {
  return typeof item !== 'string'
}

export interface CollectedCustomItems {
  directRules: string[]
  proxyRules: string[]
  fakeIpFilter: string[]
  skipSniff: string[]
  tunExclude: string[]
}

function appendCustomItems(
  items: readonly CustomRuleItem[] | undefined,
  rulesOut: string[],
  fakeIpOut: string[],
  skipSniffOut: string[],
  tunExcludeOut: string[]
): void {
  if (!items) return
  for (const item of items) {
    if (isCustomFragment(item)) {
      rulesOut.push(...item.rules)
      if (item.fakeIpFilter) fakeIpOut.push(...item.fakeIpFilter)
      if (item.skipSniff) skipSniffOut.push(...item.skipSniff)
      if (item.tunExclude) tunExcludeOut.push(...item.tunExclude)
    } else {
      rulesOut.push(item)
    }
  }
}

function dedupeStrings(items: readonly string[]): string[] {
  return Array.from(new Set(items))
}

/**
 * 合并 base 与 profile 中的 custom 片段与单条规则
 */
export function collectCustomItems(base?: BaseConfigDef, profile?: ProfileDef): CollectedCustomItems {
  const directRules: string[] = []
  const proxyRules: string[] = []
  const fakeIpFilter: string[] = []
  const skipSniff: string[] = []
  const tunExclude: string[] = []

  appendCustomItems(base?.custom?.direct, directRules, fakeIpFilter, skipSniff, tunExclude)
  appendCustomItems(base?.custom?.proxy, proxyRules, fakeIpFilter, skipSniff, tunExclude)
  appendCustomItems(profile?.custom?.direct, directRules, fakeIpFilter, skipSniff, tunExclude)
  appendCustomItems(profile?.custom?.proxy, proxyRules, fakeIpFilter, skipSniff, tunExclude)

  return {
    directRules: dedupeStrings(directRules),
    proxyRules: dedupeStrings(proxyRules),
    fakeIpFilter: dedupeStrings(fakeIpFilter),
    skipSniff: dedupeStrings(skipSniff),
    tunExclude: dedupeStrings(tunExclude)
  }
}

/**
 * 汇总某个 profile 的所有公开 fake-ip-filter 条目并按 DomainSet 规范校验
 */
export function collectPublicFakeIpFilter(
  base: BaseConfigDef,
  profile: ProfileDef,
  publicRulesets: readonly RulesetDef[]
): string[] {
  const custom = collectCustomItems(base, profile)
  const excluded = new Set(profile.excludeRulesets ?? [])
  const referencedPublicNames = new Set<string>()

  for (const route of [...base.routes, ...(profile.prependRoutes ?? []), ...(profile.appendRoutes ?? [])]) {
    if ('ruleset' in route && !excluded.has(route.ruleset)) {
      referencedPublicNames.add(route.ruleset)
    }
  }

  const rawItems: string[] = [
    ...(base.dns?.['fake-ip-filter'] ?? []),
    ...(profile.dns?.['fake-ip-filter'] ?? []),
    ...custom.fakeIpFilter
  ]

  for (const ruleset of publicRulesets) {
    if (ruleset.private) continue
    if (!referencedPublicNames.has(ruleset.name)) continue
    if (ruleset.fakeIpFilter) rawItems.push(...ruleset.fakeIpFilter)
  }

  const normalizedSet = new Set<string>()
  for (const item of rawItems) {
    const trimmed = item.trim()
    if (!trimmed || trimmed.startsWith('rule-set:')) continue
    const normalized = normalizeDomain(trimmed)
    const err = validateDomainSetEntry(normalized)
    if (err) {
      throw new Error(`[${profile.name}] fake-ip-filter 条目 "${item}" 不符合 DomainSet 规范：${err}`)
    }
    normalizedSet.add(normalized)
  }

  return Array.from(normalizedSet).sort()
}

interface DomainIndex {
  exacts: Set<string>
  suffixBases: Set<string>
  rawByKey: Map<string, string>
}

function buildDomainIndex(domains: readonly string[]): DomainIndex {
  const exacts = new Set<string>()
  const suffixBases = new Set<string>()
  const rawByKey = new Map<string, string>()

  for (const entry of domains) {
    if (entry.startsWith('+.')) {
      const base = entry.slice(2)
      suffixBases.add(base)
      rawByKey.set(`s:${base}`, entry)
    } else if (!entry.includes('*')) {
      exacts.add(entry)
      rawByKey.set(`e:${entry}`, entry)
    }
  }

  return { exacts, suffixBases, rawByKey }
}

function findSuffixCovering(domain: string, suffixBases: ReadonlySet<string>): string | null {
  let current = domain
  while (current.length > 0) {
    if (suffixBases.has(current)) return `+.${current}`
    const dotIdx = current.indexOf('.')
    if (dotIdx === -1) break
    current = current.slice(dotIdx + 1)
  }
  return null
}

/**
 * 检测同一 profile 下 custom-direct 与 custom-proxy 之间的完全冲突或域名后缀覆盖冲突
 */
export function detectCustomConflicts(profileName: string, direct: CompiledResult, proxy: CompiledResult): string[] {
  const conflicts: string[] = []

  const directDomains = new Set(direct.domains)
  for (const d of proxy.domains) {
    if (directDomains.has(d)) {
      conflicts.push(`[${profileName}] custom direct 与 proxy 存在重复域名规则 "${d}"`)
    }
  }

  const directIps = new Set(direct.ips)
  for (const ip of proxy.ips) {
    if (directIps.has(ip)) {
      conflicts.push(`[${profileName}] custom direct 与 proxy 存在重复 IP 规则 "${ip}"`)
    }
  }

  const directClassical = new Set(direct.classical)
  for (const c of proxy.classical) {
    if (directClassical.has(c)) {
      conflicts.push(`[${profileName}] custom direct 与 proxy 存在重复 classical 规则 "${c}"`)
    }
  }

  const directIdx = buildDomainIndex(direct.domains)
  const proxyIdx = buildDomainIndex(proxy.domains)

  for (const pExact of proxyIdx.exacts) {
    const cover = findSuffixCovering(pExact, directIdx.suffixBases)
    if (cover) {
      conflicts.push(`[${profileName}] custom direct 后缀 "${cover}" 覆盖了 custom proxy 域名 "${pExact}"`)
    }
  }

  for (const pBase of proxyIdx.suffixBases) {
    const cover = findSuffixCovering(pBase, directIdx.suffixBases)
    if (cover && cover !== `+.${pBase}`) {
      conflicts.push(`[${profileName}] custom direct 后缀 "${cover}" 覆盖了 custom proxy 后缀 "+.${pBase}"`)
    }
  }

  for (const dExact of directIdx.exacts) {
    const cover = findSuffixCovering(dExact, proxyIdx.suffixBases)
    if (cover) {
      conflicts.push(`[${profileName}] custom proxy 后缀 "${cover}" 覆盖了 custom direct 域名 "${dExact}"`)
    }
  }

  for (const dBase of directIdx.suffixBases) {
    const cover = findSuffixCovering(dBase, proxyIdx.suffixBases)
    if (cover && cover !== `+.${dBase}`) {
      conflicts.push(`[${profileName}] custom proxy 后缀 "${cover}" 覆盖了 custom direct 后缀 "+.${dBase}"`)
    }
  }

  return conflicts
}

export interface DomainOverlapSummary {
  a: string
  b: string
  count: number
  samples: string[]
}

/**
 * 统计公开规则集之间的域名重叠（精确与后缀覆盖）用于构建诊断
 */
export function detectDomainOverlaps(sets: ReadonlyMap<string, readonly string[]>): DomainOverlapSummary[] {
  const names = Array.from(sets.keys())
  const indices = new Map<string, DomainIndex>()
  for (const [name, domains] of sets) {
    indices.set(name, buildDomainIndex(domains))
  }

  const summaries: DomainOverlapSummary[] = []

  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const a = names[i]
      const b = names[j]
      if (!a || !b) continue

      const idxA = indices.get(a)
      const idxB = indices.get(b)
      if (!idxA || !idxB) continue

      const hits = new Set<string>()

      for (const e of idxA.exacts) {
        if (idxB.exacts.has(e) || findSuffixCovering(e, idxB.suffixBases)) {
          hits.add(e)
        }
      }
      for (const s of idxA.suffixBases) {
        if (findSuffixCovering(s, idxB.suffixBases)) {
          hits.add(`+.${s}`)
        }
      }
      for (const e of idxB.exacts) {
        if (findSuffixCovering(e, idxA.suffixBases)) {
          hits.add(e)
        }
      }
      for (const s of idxB.suffixBases) {
        if (findSuffixCovering(s, idxA.suffixBases)) {
          hits.add(`+.${s}`)
        }
      }

      if (hits.size > 0) {
        const sorted = Array.from(hits).sort()
        summaries.push({
          a,
          b,
          count: sorted.length,
          samples: sorted.slice(0, 5)
        })
      }
    }
  }

  return summaries
}
