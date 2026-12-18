import { RULE_TYPES, type RuleType } from '@/types/mihomo'

export interface DemotedResult {
  domains: Set<string>
  ips: Set<string>
  classical: Set<string>
  dropped: Map<string, number>
}

export interface DemoteOptions {
  keepProcessRules?: boolean
}

function normalizeDomainSuffix(value: string): string {
  if (value.startsWith('+.')) return value
  if (value.startsWith('*.')) return `+.${value.slice(2)}`
  return `+.${value}`
}

export function demoteRules(payload: readonly string[], opts: DemoteOptions = {}): DemotedResult {
  const domains = new Set<string>()
  const ips = new Set<string>()
  const classical = new Set<string>()
  const dropped = new Map<string, number>()

  for (const line of payload) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue

    const parts = trimmed.split(',').map((p) => p.trim())
    const type = parts[0] as RuleType

    if (!RULE_TYPES.includes(type)) {
      dropped.set(type || 'UNKNOWN', (dropped.get(type || 'UNKNOWN') ?? 0) + 1)
      continue
    }

    switch (type) {
      case 'DOMAIN':
        if (parts[1]) domains.add(parts[1])
        break
      case 'DOMAIN-SUFFIX':
        if (parts[1]) domains.add(normalizeDomainSuffix(parts[1]))
        break
      case 'IP-CIDR':
      case 'IP-CIDR6':
        if (parts[1]) ips.add(parts[1])
        break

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
        dropped.set(type, (dropped.get(type) ?? 0) + 1)
        break
    }
  }

  return { domains, ips, classical, dropped }
}
