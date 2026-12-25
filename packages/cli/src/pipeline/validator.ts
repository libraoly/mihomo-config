import { isIPv4, isIPv6 } from 'node:net'
import YAML from 'yaml'

const TOTAL_HEADER_RE = /^#\s*TOTAL:\s*(\d+)\s*$/m
const DOMAIN_LABEL_RE = /^[a-z0-9_-]+$/i

export function extractDeclaredTotal(raw: string): number | null {
  const match = TOTAL_HEADER_RE.exec(raw)
  if (!match?.[1]) return null
  const parsed = Number.parseInt(match[1], 10)
  return Number.isFinite(parsed) ? parsed : null
}

export function parsePayload(raw: string, format: 'yaml' | 'list' = 'yaml'): string[] {
  if (format === 'list') {
    return raw
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'))
  }

  const parsed: unknown = YAML.parse(raw)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Schema validation failed: expected YAML object with payload array')
  }

  const payload = (parsed as { payload?: unknown }).payload
  if (!Array.isArray(payload) || payload.some((item) => typeof item !== 'string')) {
    throw new Error('Schema validation failed: payload must be an array of strings')
  }

  return payload
}

export interface ParsedPayloadWithMeta {
  payload: string[]
  declaredTotal: number | null
}

/**
 * 解析上游规则文本，并校验实际条目数不低于文件头声明的 # TOTAL
 */
export function parsePayloadWithMeta(raw: string, format: 'yaml' | 'list' = 'yaml'): ParsedPayloadWithMeta {
  const payload = parsePayload(raw, format)
  const declaredTotal = extractDeclaredTotal(raw)

  if (declaredTotal !== null && payload.length < declaredTotal) {
    throw new Error(
      `规则完整性校验失败：声明 TOTAL=${declaredTotal}，实际仅解析出 ${payload.length} 条（可能拉取了拆分后的非全量文件）`
    )
  }

  return { payload, declaredTotal }
}

/**
 * 按 mihomo 与 Concord DomainSet 规范校验域名或通配条目，合法返回 null，否则返回原因
 */
export function validateDomainSetEntry(entry: string): string | null {
  if (!entry || /\s/.test(entry)) {
    return '域名条目不能为空或包含空白字符'
  }

  const labels = entry.split('.')
  if (labels.some((label) => label.length === 0)) {
    return '域名包含空标签（如前导点、尾随点或连续点）'
  }

  for (let i = 0; i < labels.length; i++) {
    const label = labels[i]
    if (!label) return '域名包含空标签'

    if (label === '+') {
      if (i !== 0 || labels.length < 2) {
        return '通配符 "+" 仅允许作为多段域名的首标签'
      }
      continue
    }

    if (label === '*') {
      if (labels.length < 2) {
        return '通配符 "*" 不能单独作为完整域名'
      }
      continue
    }

    if (label.includes('*') || label.includes('+')) {
      return '不允许标签内部分通配符（仅支持完整标签 "*" 或首标签 "+"）'
    }

    if (!DOMAIN_LABEL_RE.test(label)) {
      return `域名标签 "${label}" 包含非法字符`
    }
  }

  return null
}

/**
 * 校验 IPv4/IPv6 CIDR 字符串，合法返回 null，否则返回原因
 */
export function validateCidr(entry: string): string | null {
  if (!entry || /\s/.test(entry)) {
    return 'CIDR 条目不能为空或包含空白字符'
  }

  const slashIdx = entry.indexOf('/')
  if (slashIdx === -1 || entry.indexOf('/', slashIdx + 1) !== -1) {
    return `非法 CIDR 格式 "${entry}"`
  }

  const addr = entry.slice(0, slashIdx)
  const prefixStr = entry.slice(slashIdx + 1)
  if (!/^\d+$/.test(prefixStr)) {
    return `非法 CIDR 前缀 "${entry}"`
  }

  const prefix = Number.parseInt(prefixStr, 10)
  if (isIPv4(addr)) {
    return prefix >= 0 && prefix <= 32 ? null : `IPv4 前缀越界 "${entry}"`
  }
  if (isIPv6(addr)) {
    return prefix >= 0 && prefix <= 128 ? null : `IPv6 前缀越界 "${entry}"`
  }

  return `非法 IP 地址 "${entry}"`
}
