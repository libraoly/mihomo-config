import { isIPv4, isIPv6 } from 'node:net'
import type { CompiledResult } from '@/pipeline/compiler'
import { demoteRules, normalizeDomain } from '@/pipeline/demoter'
import { validateCidr, validateDomainSetEntry } from '@/pipeline/validator'
import { RULE_TYPES, type RuleType } from '@/types/mihomo'

export interface IpRange {
  version: 4 | 6
  start: bigint
  end: bigint
  raw?: string
}

function parseIpv4ToBigInt(addr: string): bigint {
  const parts = addr.split('.')
  if (parts.length !== 4) {
    throw new Error(`非法 IPv4 地址 "${addr}"`)
  }
  let value = 0n
  for (const part of parts) {
    const n = Number.parseInt(part, 10)
    if (!Number.isInteger(n) || n < 0 || n > 255) {
      throw new Error(`非法 IPv4 地址 "${addr}"`)
    }
    value = (value << 8n) | BigInt(n)
  }
  return value
}

function parseIpv6ToBigInt(addr: string): bigint {
  let normalized = addr.toLowerCase()
  const lastColon = normalized.lastIndexOf(':')
  if (lastColon !== -1 && normalized.slice(lastColon + 1).includes('.')) {
    const v4Part = normalized.slice(lastColon + 1)
    const v4 = parseIpv4ToBigInt(v4Part)
    const hi = ((v4 >> 16n) & 0xffffn).toString(16)
    const lo = (v4 & 0xffffn).toString(16)
    normalized = `${normalized.slice(0, lastColon + 1)}${hi}:${lo}`
  }

  const halves = normalized.split('::')
  if (halves.length > 2) {
    throw new Error(`非法 IPv6 地址 "${addr}"`)
  }

  const left = halves[0] ? halves[0].split(':') : []
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0
  if (missing < 0 || (halves.length === 1 && left.length !== 8)) {
    throw new Error(`非法 IPv6 地址 "${addr}"`)
  }

  const groups = [...left, ...Array.from({ length: missing }, () => '0'), ...right]
  if (groups.length !== 8) {
    throw new Error(`非法 IPv6 地址 "${addr}"`)
  }

  let value = 0n
  for (const group of groups) {
    const n = Number.parseInt(group, 16)
    if (!Number.isInteger(n) || n < 0 || n > 0xffff) {
      throw new Error(`非法 IPv6 地址 "${addr}"`)
    }
    value = (value << 16n) | BigInt(n)
  }
  return value
}

function formatIpv4(value: bigint): string {
  return [
    Number((value >> 24n) & 0xffn),
    Number((value >> 16n) & 0xffn),
    Number((value >> 8n) & 0xffn),
    Number(value & 0xffn)
  ].join('.')
}

function formatIpv6(value: bigint): string {
  const groups: number[] = []
  for (let i = 7; i >= 0; i--) {
    groups.push(Number((value >> BigInt(i * 16)) & 0xffffn))
  }

  let bestStart = -1
  let bestLen = 0
  let curStart = -1
  let curLen = 0

  for (let i = 0; i < 8; i++) {
    if (groups[i] === 0) {
      if (curStart === -1) curStart = i
      curLen++
      if (curLen > bestLen) {
        bestStart = curStart
        bestLen = curLen
      }
    } else {
      curStart = -1
      curLen = 0
    }
  }

  if (bestLen < 2) {
    return groups.map((g) => g.toString(16)).join(':')
  }

  const left = groups
    .slice(0, bestStart)
    .map((g) => g.toString(16))
    .join(':')
  const right = groups
    .slice(bestStart + bestLen)
    .map((g) => g.toString(16))
    .join(':')
  return `${left}::${right}`
}

export function parseCidrRange(cidr: string): IpRange {
  const err = validateCidr(cidr)
  if (err) throw new Error(err)

  const slashIdx = cidr.indexOf('/')
  const addr = cidr.slice(0, slashIdx)
  const prefix = Number.parseInt(cidr.slice(slashIdx + 1), 10)

  if (isIPv4(addr)) {
    const bits = 32n
    const hostBits = bits - BigInt(prefix)
    const ip = parseIpv4ToBigInt(addr)
    const start = (ip >> hostBits) << hostBits
    const end = start + (1n << hostBits) - 1n
    return { version: 4, start, end, raw: cidr }
  }

  if (isIPv6(addr)) {
    const bits = 128n
    const hostBits = bits - BigInt(prefix)
    const ip = parseIpv6ToBigInt(addr)
    const start = (ip >> hostBits) << hostBits
    const end = start + (1n << hostBits) - 1n
    return { version: 6, start, end, raw: cidr }
  }

  throw new Error(`非法 CIDR "${cidr}"`)
}

export function rangeToCidrs(version: 4 | 6, start: bigint, end: bigint): string[] {
  const maxBits = version === 4 ? 32 : 128
  const cidrs: string[] = []
  let current = start

  while (current <= end) {
    let maxStepBits = 0
    if (current === 0n) {
      maxStepBits = maxBits
    } else {
      while (maxStepBits < maxBits && ((current >> BigInt(maxStepBits)) & 1n) === 0n) {
        maxStepBits++
      }
    }

    const remaining = end - current + 1n
    while (maxStepBits > 0 && 1n << BigInt(maxStepBits) > remaining) {
      maxStepBits--
    }

    const prefix = maxBits - maxStepBits
    const addr = version === 4 ? formatIpv4(current) : formatIpv6(current)
    cidrs.push(`${addr}/${prefix}`)
    current += 1n << BigInt(maxStepBits)
  }

  return cidrs
}

function mergeIntervals(ranges: IpRange[]): Array<{ start: bigint; end: bigint }> {
  if (ranges.length === 0) return []
  const sorted = [...ranges].sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.end < b.end ? -1 : 1))
  const merged: Array<{ start: bigint; end: bigint }> = []

  for (const r of sorted) {
    const prev = merged[merged.length - 1]
    if (!prev || r.start > prev.end + 1n) {
      merged.push({ start: r.start, end: r.end })
    } else if (r.end > prev.end) {
      prev.end = r.end
    }
  }

  return merged
}

function subtractVersionCidrs(
  baseRanges: IpRange[],
  removeMerged: Array<{ start: bigint; end: bigint }>
): { cidrs: string[]; affectedCount: number } {
  if (baseRanges.length === 0) return { cidrs: [], affectedCount: 0 }
  if (removeMerged.length === 0) {
    return {
      cidrs: baseRanges.map((r) => r.raw ?? rangeToCidrs(r.version, r.start, r.end)[0] ?? ''),
      affectedCount: 0
    }
  }

  const out: string[] = []
  let affectedCount = 0

  for (const base of baseRanges) {
    // 二分查找首个 end >= base.start 的移除区间
    let lo = 0
    let hi = removeMerged.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      const item = removeMerged[mid]
      if (item && item.end < base.start) {
        lo = mid + 1
      } else {
        hi = mid
      }
    }

    const first = removeMerged[lo]
    if (!first || first.start > base.end) {
      if (base.raw) out.push(base.raw)
      continue
    }

    affectedCount++
    let cursor = base.start
    for (let i = lo; i < removeMerged.length; i++) {
      const rem = removeMerged[i]
      if (!rem || rem.start > base.end) break

      if (rem.start > cursor) {
        out.push(...rangeToCidrs(base.version, cursor, rem.start - 1n))
      }
      if (rem.end >= base.end) {
        cursor = base.end + 1n
        break
      }
      cursor = rem.end + 1n
    }

    if (cursor <= base.end) {
      out.push(...rangeToCidrs(base.version, cursor, base.end))
    }
  }

  return { cidrs: out, affectedCount }
}

/**
 * 从 baseCidrs 中精确扣除与 removeCidrs 重叠的 IPv4/IPv6 地址段（部分重叠时按 CIDR 精确拆分）
 */
export function subtractCidrs(
  baseCidrs: readonly string[],
  removeCidrs: readonly string[]
): { cidrs: string[]; removedCount: number } {
  if (baseCidrs.length === 0 || removeCidrs.length === 0) {
    return { cidrs: [...baseCidrs], removedCount: 0 }
  }

  const baseV4: IpRange[] = []
  const baseV6: IpRange[] = []
  for (const c of baseCidrs) {
    const r = parseCidrRange(c)
    if (r.version === 4) baseV4.push(r)
    else baseV6.push(r)
  }

  const remV4: IpRange[] = []
  const remV6: IpRange[] = []
  for (const c of removeCidrs) {
    const r = parseCidrRange(c)
    if (r.version === 4) remV4.push(r)
    else remV6.push(r)
  }

  const resV4 = subtractVersionCidrs(baseV4, mergeIntervals(remV4))
  const resV6 = subtractVersionCidrs(baseV6, mergeIntervals(remV6))

  return {
    cidrs: Array.from(new Set([...resV4.cidrs, ...resV6.cidrs])).sort(),
    removedCount: resV4.affectedCount + resV6.affectedCount
  }
}

function isDomainCoveredBySuffixes(domain: string, suffixBases: ReadonlySet<string>): boolean {
  let current = domain
  while (current.length > 0) {
    if (suffixBases.has(current)) return true
    const dotIdx = current.indexOf('.')
    if (dotIdx === -1) break
    current = current.slice(dotIdx + 1)
  }
  return false
}

/**
 * 从 baseDomains 中移除与 removeDomains 完全重复或被 removeDomains 后缀覆盖的条目
 */
export function subtractDomains(
  baseDomains: readonly string[],
  removeDomains: readonly string[]
): { domains: string[]; removedCount: number } {
  if (baseDomains.length === 0 || removeDomains.length === 0) {
    return { domains: [...baseDomains], removedCount: 0 }
  }

  const removeExact = new Set<string>(removeDomains)
  const removeSuffixBases = new Set<string>()
  for (const entry of removeDomains) {
    if (entry.startsWith('+.')) {
      removeSuffixBases.add(entry.slice(2))
    }
  }

  const kept: string[] = []
  let removedCount = 0

  for (const entry of baseDomains) {
    if (removeExact.has(entry)) {
      removedCount++
      continue
    }

    const domainPart = entry.startsWith('+.') ? entry.slice(2) : entry
    if (!domainPart.includes('*') && isDomainCoveredBySuffixes(domainPart, removeSuffixBases)) {
      removedCount++
      continue
    }

    kept.push(entry)
  }

  return { domains: kept, removedCount }
}

export interface SubtractStats {
  result: CompiledResult
  removedDomains: number
  removedIps: number
  removedClassical: number
}

/**
 * 从低优先级规则集扣除高优先级规则集的域名、IP CIDR 与 classical 条目
 */
export function subtractCompiledRuleset(base: CompiledResult, higher: CompiledResult): SubtractStats {
  const dom = subtractDomains(base.domains, higher.domains)
  const ip = subtractCidrs(base.ips, higher.ips)
  const removeClassical = new Set(higher.classical)
  const classical = base.classical.filter((item) => !removeClassical.has(item))

  return {
    result: {
      domains: dom.domains,
      ips: ip.cidrs,
      classical
    },
    removedDomains: dom.removedCount,
    removedIps: ip.removedCount,
    removedClassical: base.classical.length - classical.length
  }
}

/**
 * 解析规则集上的 exclude 列表（支持 classical 规则、DomainSet 条目或纯 CIDR）并从编译结果中扣除
 */
export function applyRulesetExclusions(base: CompiledResult, exclude: readonly string[]): SubtractStats {
  if (exclude.length === 0) {
    return { result: base, removedDomains: 0, removedIps: 0, removedClassical: 0 }
  }

  const classicalLines: string[] = []
  const extraDomains: string[] = []
  const extraIps: string[] = []

  for (const raw of exclude) {
    const trimmed = raw.trim()
    if (!trimmed || trimmed.startsWith('#')) continue

    const commaIdx = trimmed.indexOf(',')
    const maybeType = commaIdx !== -1 ? (trimmed.slice(0, commaIdx).trim() as RuleType) : null
    if (maybeType && RULE_TYPES.includes(maybeType)) {
      classicalLines.push(trimmed)
      continue
    }

    if (validateCidr(trimmed) === null) {
      extraIps.push(trimmed)
      continue
    }

    const normalized = normalizeDomain(trimmed).replace(/^\./, '+.')
    const domainErr = validateDomainSetEntry(normalized)
    if (domainErr) {
      throw new Error(`非法 exclude 条目 "${trimmed}": ${domainErr}`)
    }
    extraDomains.push(normalized)
  }

  const demoted = demoteRules(classicalLines, { keepProcessRules: true, strict: true })
  const removeCompiled: CompiledResult = {
    domains: Array.from(new Set([...demoted.domains, ...extraDomains])).sort(),
    ips: Array.from(new Set([...demoted.ips, ...extraIps])).sort(),
    classical: Array.from(demoted.classical).sort()
  }

  return subtractCompiledRuleset(base, removeCompiled)
}
