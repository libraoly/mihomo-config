import { describe, expect, it } from 'vite-plus/test'
import { compileRuleset } from '@/pipeline/compiler'
import { demoteRules } from '@/pipeline/demoter'
import {
  applyRulesetExclusions,
  parseCidrRange,
  rangeToCidrs,
  subtractCidrs,
  subtractCompiledRuleset,
  subtractDomains
} from '@/pipeline/filter'

describe('demoteRules domain & ipcidr behaviors', () => {
  it('parses domain-list and ipcidr-list payloads cleanly', () => {
    const dom = demoteRules(['# comment', '+.Google.com.', '.example.org', 'dl.google.com', '*bad.com'], {
      behavior: 'domain'
    })
    expect(Array.from(dom.domains)).toEqual(['+.google.com', '+.example.org', 'dl.google.com'])
    expect(dom.dropped.get('INVALID-DOMAIN')).toBe(1)

    const ip = demoteRules(['# comment', '203.208.32.0/19', '2404:6800::/32', 'invalid-cidr'], {
      behavior: 'ipcidr'
    })
    expect(Array.from(ip.ips)).toEqual(['203.208.32.0/19', '2404:6800::/32'])
    expect(ip.dropped.get('INVALID-IP')).toBe(1)
  })
})

describe('CIDR and domain subtraction', () => {
  it('splits IPv4 and IPv6 CIDRs accurately when partially overlapped', () => {
    const v4 = subtractCidrs(['10.0.0.0/22', '192.168.1.0/24'], ['10.0.1.0/24'])
    expect(v4.removedCount).toBe(1)
    expect(v4.cidrs).toEqual(['10.0.0.0/24', '10.0.2.0/23', '192.168.1.0/24'])

    const exact = subtractCidrs(['203.208.32.0/19', '1.1.8.0/24'], ['203.208.32.0/19'])
    expect(exact.removedCount).toBe(1)
    expect(exact.cidrs).toEqual(['1.1.8.0/24'])

    const v6 = subtractCidrs(['fc00::/7'], ['fdfe:dcba:9876::/64'])
    expect(v6.removedCount).toBe(1)
    const excludedRange = parseCidrRange('fdfe:dcba:9876::/64')
    for (const cidr of v6.cidrs) {
      const r = parseCidrRange(cidr)
      expect(r.end < excludedRange.start || r.start > excludedRange.end).toBe(true)
    }
    const baseRange = parseCidrRange('fc00::/7')
    const coveredTotal =
      v6.cidrs.reduce((acc, c) => {
        const r = parseCidrRange(c)
        return acc + (r.end - r.start + 1n)
      }, 0n) +
      (excludedRange.end - excludedRange.start + 1n)
    expect(coveredTotal).toBe(baseRange.end - baseRange.start + 1n)
  })

  it('decomposes arbitrary IPv4 ranges into minimal aligned CIDRs', () => {
    const start = parseCidrRange('192.168.0.0/32').start
    const end = parseCidrRange('192.168.2.255/32').end
    expect(rangeToCidrs(4, start, end)).toEqual(['192.168.0.0/23', '192.168.2.0/24'])
  })

  it('subtracts exact and suffix-covered domains while preserving unrelated domains', () => {
    const res = subtractDomains(
      ['+.baidu.com', '+.blog.google', '+.cn.bing.com', 'dl.google.com', '+.wang'],
      ['+.google.com', '+.blog.google', '+.bing.com', '+.apple-store.wang']
    )
    expect(res.removedCount).toBe(3)
    expect(res.domains).toEqual(['+.baidu.com', '+.wang'])
  })

  it('applies ruleset exclusions and cross-ruleset subtraction across all buckets', () => {
    const base = compileRuleset([
      demoteRules([
        'DOMAIN-SUFFIX,baidu.com',
        'DOMAIN-SUFFIX,cloudflare-cn.com',
        'DOMAIN,dl.google.com',
        'IP-CIDR,203.208.32.0/19',
        'IP-CIDR,223.4.0.0/14',
        'DOMAIN-KEYWORD,stripe',
        'DOMAIN-KEYWORD,baidu'
      ])
    ])
    const higher = compileRuleset([
      demoteRules(['DOMAIN-SUFFIX,google.com', 'IP-CIDR,203.208.32.0/19', 'DOMAIN-KEYWORD,stripe'])
    ])

    const afterExclude = applyRulesetExclusions(base, ['DOMAIN-SUFFIX,cloudflare-cn.com'])
    expect(afterExclude.removedDomains).toBe(1)

    const afterSubtract = subtractCompiledRuleset(afterExclude.result, higher)
    expect(afterSubtract.result).toEqual({
      domains: ['+.baidu.com'],
      ips: ['223.4.0.0/14'],
      classical: ['DOMAIN-KEYWORD,baidu']
    })
  })
})
