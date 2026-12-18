import YAML from 'yaml'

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
