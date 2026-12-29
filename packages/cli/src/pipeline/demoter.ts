import { validateCidr, validateDomainSetEntry } from '@/pipeline/validator'
import { RULE_TYPES, type RuleType } from '@/types/mihomo'

export interface DemotedResult {
  domains: Set<string>
  ips: Set<string>
  classical: Set<string>
  dropped: Map<string, number>
}

export interface DemoteOptions {
  keepProcessRules?: boolean
  /** 严格模式：遇非法域名或 CIDR 直接抛错（用于自定义规则） */
  strict?: boolean
  /** 输入规则语义：classical（默认）、domain（纯 DomainSet）或 ipcidr（纯 CIDR） */
  behavior?: 'classical' | 'domain' | 'ipcidr'
}

export function normalizeDomain(value: string): string {
  return value.trim().toLowerCase().replace(/\.+$/, '')
}

export function normalizeDomainSuffix(value: string): string {
  const cleaned = normalizeDomain(value)
    .replace(/^(?:\+\.|\*\.|\.+)/, '')
    .replace(/^\.+/, '')
  return `+.${cleaned}`
}

function recordDropped(dropped: Map<string, number>, key: string): void {
  dropped.set(key, (dropped.get(key) ?? 0) + 1)
}

export function demoteRules(payload: readonly string[], opts: DemoteOptions = {}): DemotedResult {
  const domains = new Set<string>()
  const ips = new Set<string>()
  const classical = new Set<string>()
  const dropped = new Map<string, number>()
  const behavior = opts.behavior ?? 'classical'

  for (const line of payload) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue

    if (behavior === 'domain') {
      const normalized = normalizeDomain(trimmed).replace(/^\./, '+.')
      const err = validateDomainSetEntry(normalized)
      if (err) {
        if (opts.strict) throw new Error(`非法域名条目 "${trimmed}": ${err}`)
        recordDropped(dropped, 'INVALID-DOMAIN')
        continue
      }
      domains.add(normalized)
      continue
    }

    if (behavior === 'ipcidr') {
      const err = validateCidr(trimmed)
      if (err) {
        if (opts.strict) throw new Error(`非法 CIDR 条目 "${trimmed}": ${err}`)
        recordDropped(dropped, 'INVALID-IP')
        continue
      }
      ips.add(trimmed)
      continue
    }

    const parts = trimmed.split(',').map((p) => p.trim())
    const type = parts[0] as RuleType

    if (!RULE_TYPES.includes(type)) {
      recordDropped(dropped, type || 'UNKNOWN')
      continue
    }

    switch (type) {
      case 'DOMAIN': {
        const rawDomain = parts[1]
        if (!rawDomain) break
        const normalized = normalizeDomain(rawDomain)
        const err = validateDomainSetEntry(normalized)
        if (err) {
          if (opts.strict) throw new Error(`非法域名规则 "${trimmed}": ${err}`)
          recordDropped(dropped, 'INVALID-DOMAIN')
          break
        }
        domains.add(normalized)
        break
      }
      case 'DOMAIN-SUFFIX': {
        const rawSuffix = parts[1]
        if (!rawSuffix) break
        const normalized = normalizeDomainSuffix(rawSuffix)
        const err = validateDomainSetEntry(normalized)
        if (err) {
          if (opts.strict) throw new Error(`非法域名后缀规则 "${trimmed}": ${err}`)
          recordDropped(dropped, 'INVALID-DOMAIN')
          break
        }
        domains.add(normalized)
        break
      }
      case 'IP-CIDR':
      case 'IP-CIDR6': {
        const rawCidr = parts[1]
        if (!rawCidr) break
        const normalized = rawCidr.trim()
        const err = validateCidr(normalized)
        if (err) {
          if (opts.strict) throw new Error(`非法 IP 规则 "${trimmed}": ${err}`)
          recordDropped(dropped, 'INVALID-IP')
          break
        }
        ips.add(normalized)
        break
      }

      case 'DOMAIN-WILDCARD':
      case 'DOMAIN-KEYWORD':
      case 'DOMAIN-REGEX':
      case 'GEOSITE':
      case 'IP-SUFFIX':
      case 'IP-ASN':
      case 'GEOIP':
      case 'SRC-GEOIP':
      case 'SRC-IP-ASN':
      case 'SRC-IP-CIDR':
      case 'SRC-IP-SUFFIX':
      case 'DST-PORT':
      case 'SRC-PORT':
      case 'IN-PORT':
      case 'IN-TYPE':
      case 'IN-USER':
      case 'IN-NAME':
      case 'NETWORK':
      case 'DSCP':
      case 'AND':
      case 'OR':
      case 'NOT':
        classical.add(trimmed)
        break

      case 'PROCESS-PATH':
      case 'PROCESS-PATH-WILDCARD':
      case 'PROCESS-PATH-REGEX':
      case 'PROCESS-NAME':
      case 'PROCESS-NAME-WILDCARD':
      case 'PROCESS-NAME-REGEX':
      case 'UID':
        if (opts.keepProcessRules) {
          classical.add(trimmed)
        }
        break

      default:
        recordDropped(dropped, type)
        break
    }
  }

  return { domains, ips, classical, dropped }
}
