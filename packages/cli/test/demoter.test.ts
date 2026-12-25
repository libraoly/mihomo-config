import { describe, expect, it } from 'vite-plus/test'
import { demoteRules } from '@/pipeline/demoter'
import { parsePayload, parsePayloadWithMeta, validateCidr, validateDomainSetEntry } from '@/pipeline/validator'

describe('demoteRules', () => {
  it('demotes and normalizes domain, domain-suffix, ip-cidr and classical rules accurately', () => {
    const result = demoteRules([
      '# comment',
      '',
      'DOMAIN,API.Example.com.',
      'DOMAIN-SUFFIX,Example.com',
      'DOMAIN-SUFFIX,*.sub.example.com',
      'DOMAIN-SUFFIX,+.already.com',
      'DOMAIN-SUFFIX,.leading-dot.com',
      'IP-CIDR,10.0.0.0/8,no-resolve',
      'IP-CIDR6,fd00::/8',
      'DOMAIN-KEYWORD,google',
      'DST-PORT,443',
      'UNKNOWN-RULE,foo',
      'DOMAIN,*partial.example.com',
      'IP-CIDR,999.0.0.1/24'
    ])

    expect(Array.from(result.domains)).toEqual([
      'api.example.com',
      '+.example.com',
      '+.sub.example.com',
      '+.already.com',
      '+.leading-dot.com'
    ])
    expect(Array.from(result.ips)).toEqual(['10.0.0.0/8', 'fd00::/8'])
    expect(Array.from(result.classical)).toEqual(['DOMAIN-KEYWORD,google', 'DST-PORT,443'])
    expect(result.dropped.get('UNKNOWN-RULE')).toBe(1)
    expect(result.dropped.get('INVALID-DOMAIN')).toBe(1)
    expect(result.dropped.get('INVALID-IP')).toBe(1)
  })

  it('throws on invalid domain or CIDR in strict mode', () => {
    expect(() => demoteRules(['DOMAIN,*a.com'], { strict: true })).toThrow(/非法域名规则/)
    expect(() => demoteRules(['IP-CIDR,1.2.3.4/99'], { strict: true })).toThrow(/非法 IP 规则/)
  })

  it('respects keepProcessRules option', () => {
    const input = ['PROCESS-NAME,RustDesk', 'UID,1000']
    const dropped = demoteRules(input, { keepProcessRules: false })
    expect(dropped.classical.size).toBe(0)

    const kept = demoteRules(input, { keepProcessRules: true })
    expect(Array.from(kept.classical)).toEqual(['PROCESS-NAME,RustDesk', 'UID,1000'])
  })
})

describe('parsePayload & DomainSet/CIDR validation', () => {
  it('parses valid yaml and list payloads and throws on invalid payload shapes', () => {
    expect(parsePayload('payload:\n  - DOMAIN,a.com\n  - IP-CIDR,1.1.1.1/32\n', 'yaml')).toEqual([
      'DOMAIN,a.com',
      'IP-CIDR,1.1.1.1/32'
    ])
    expect(parsePayload('# comment\n\nDOMAIN,a.com\n', 'list')).toEqual(['DOMAIN,a.com'])

    expect(() => parsePayload('foo: bar', 'yaml')).toThrow(/Schema validation failed/)
    expect(() => parsePayload('payload:\n  - 123\n', 'yaml')).toThrow(/Schema validation failed/)
  })

  it('verifies # TOTAL header completeness via parsePayloadWithMeta', () => {
    const ok = parsePayloadWithMeta('# TOTAL: 2\npayload:\n  - DOMAIN,a.com\n  - DOMAIN,b.com\n', 'yaml')
    expect(ok.declaredTotal).toBe(2)
    expect(ok.payload).toHaveLength(2)

    expect(() => parsePayloadWithMeta('# TOTAL: 100\npayload:\n  - DOMAIN,a.com\n', 'yaml')).toThrow(
      /规则完整性校验失败/
    )
  })

  it('validates DomainSet entries according to mihomo and Concord rules', () => {
    expect(validateDomainSetEntry('*.lan')).toBeNull()
    expect(validateDomainSetEntry('time.*.com')).toBeNull()
    expect(validateDomainSetEntry('+.stun.*')).toBeNull()
    expect(validateDomainSetEntry('+.stun.*.*.*')).toBeNull()
    expect(validateDomainSetEntry('xbox.*.microsoft.com')).toBeNull()

    expect(validateDomainSetEntry('*a.com')).not.toBeNull()
    expect(validateDomainSetEntry('a*.com')).not.toBeNull()
    expect(validateDomainSetEntry('a.+.b')).not.toBeNull()
    expect(validateDomainSetEntry('+..example.com')).not.toBeNull()
    expect(validateDomainSetEntry('*')).not.toBeNull()
  })

  it('validates IPv4 and IPv6 CIDR strings', () => {
    expect(validateCidr('100.64.0.0/10')).toBeNull()
    expect(validateCidr('fd7a:115c:a1e0::/48')).toBeNull()

    expect(validateCidr('100.64.0.0/33')).not.toBeNull()
    expect(validateCidr('fd7a::/129')).not.toBeNull()
    expect(validateCidr('not-an-ip/24')).not.toBeNull()
  })
})
