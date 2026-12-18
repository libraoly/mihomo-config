import { describe, expect, it } from 'vite-plus/test'
import { demoteRules } from '@/pipeline/demoter'
import { parsePayload } from '@/pipeline/validator'

describe('demoteRules', () => {
  it('demotes domain, domain-suffix, ip-cidr and classical rules accurately', () => {
    const result = demoteRules([
      '# comment',
      '',
      'DOMAIN,api.example.com',
      'DOMAIN-SUFFIX,example.com',
      'DOMAIN-SUFFIX,*.sub.example.com',
      'DOMAIN-SUFFIX,+.already.com',
      'IP-CIDR,10.0.0.0/8,no-resolve',
      'IP-CIDR6,fd00::/8',
      'DOMAIN-KEYWORD,google',
      'DST-PORT,443',
      'UNKNOWN-RULE,foo'
    ])

    expect(Array.from(result.domains)).toEqual([
      'api.example.com',
      '+.example.com',
      '+.sub.example.com',
      '+.already.com'
    ])
    expect(Array.from(result.ips)).toEqual(['10.0.0.0/8', 'fd00::/8'])
    expect(Array.from(result.classical)).toEqual(['DOMAIN-KEYWORD,google', 'DST-PORT,443'])
    expect(result.dropped.get('UNKNOWN-RULE')).toBe(1)
  })

  it('respects keepProcessRules option', () => {
    const input = ['PROCESS-NAME,RustDesk', 'UID,1000']
    const dropped = demoteRules(input, { keepProcessRules: false })
    expect(dropped.classical.size).toBe(0)

    const kept = demoteRules(input, { keepProcessRules: true })
    expect(Array.from(kept.classical)).toEqual(['PROCESS-NAME,RustDesk', 'UID,1000'])
  })
})

describe('parsePayload', () => {
  it('parses valid yaml and list payloads and throws on invalid payload shapes', () => {
    expect(parsePayload('payload:\n  - DOMAIN,a.com\n  - IP-CIDR,1.1.1.1/32\n', 'yaml')).toEqual([
      'DOMAIN,a.com',
      'IP-CIDR,1.1.1.1/32'
    ])
    expect(parsePayload('# comment\n\nDOMAIN,a.com\n', 'list')).toEqual(['DOMAIN,a.com'])

    expect(() => parsePayload('foo: bar', 'yaml')).toThrow(/Schema validation failed/)
    expect(() => parsePayload('payload:\n  - 123\n', 'yaml')).toThrow(/Schema validation failed/)
  })
})
