import { describe, expect, it } from 'vite-plus/test'
import { createDSL, defineBase, defineFragment, defineProfile } from '@/dsl'
import { compileRuleset } from '@/pipeline/compiler'
import {
  collectCustomItems,
  collectPublicFakeIpFilter,
  detectCustomConflicts,
  detectDomainOverlaps
} from '@/pipeline/custom'
import { demoteRules } from '@/pipeline/demoter'

const { group } = createDSL({ defaultTestUrl: 'https://example.com/204' })

describe('custom fragment aggregation & conflict detection', () => {
  it('merges base and profile custom items and collects public fake-ip-filter entries', () => {
    const frag = defineFragment({
      name: 'tailscale',
      rules: ['DOMAIN-SUFFIX,ts.net', 'DST-PORT,41641'],
      fakeIpFilter: ['*.ts.net'],
      skipSniff: ['+.tailscale.io'],
      tunExclude: ['100.64.0.0/10', 'fd7a:115c:a1e0::/48']
    })

    const base = defineBase({
      general: { 'mixed-port': 7890 },
      custom: {
        direct: [frag],
        proxy: ['DOMAIN-SUFFIX,day.app']
      },
      dns: {
        'fake-ip-filter': ['*.lan', 'time.*.com', '+.stun.*.*']
      },
      groups: [group.select('Proxy', { proxies: ['DIRECT'] })],
      routes: [{ match: 'Proxy' }]
    })

    const work = defineProfile({
      name: 'work',
      custom: {
        direct: ['PROCESS-NAME,RustDesk']
      }
    })

    const collected = collectCustomItems(base, work)
    expect(collected.directRules).toEqual(['DOMAIN-SUFFIX,ts.net', 'DST-PORT,41641', 'PROCESS-NAME,RustDesk'])
    expect(collected.proxyRules).toEqual(['DOMAIN-SUFFIX,day.app'])
    expect(collected.skipSniff).toEqual(['+.tailscale.io'])
    expect(collected.tunExclude).toEqual(['100.64.0.0/10', 'fd7a:115c:a1e0::/48'])

    const fakeIp = collectPublicFakeIpFilter(base, work, [])
    expect(fakeIp).toEqual(['*.lan', '*.ts.net', '+.stun.*.*', 'time.*.com'])
  })

  it('rejects invalid fake-ip-filter wildcards during collection', () => {
    const base = defineBase({
      general: { 'mixed-port': 7890 },
      dns: { 'fake-ip-filter': ['*bad.example.com'] },
      groups: [group.select('Proxy', { proxies: ['DIRECT'] })],
      routes: [{ match: 'Proxy' }]
    })

    expect(() => collectPublicFakeIpFilter(base, defineProfile({ name: 'home' }), [])).toThrow(/DomainSet/)
  })

  it('detects exact and domain suffix conflicts between custom direct and proxy', () => {
    const direct = compileRuleset([demoteRules(['DOMAIN-SUFFIX,example.com', 'IP-CIDR,1.2.3.4/32'])])
    const proxy = compileRuleset([demoteRules(['DOMAIN,api.example.com', 'IP-CIDR,1.2.3.4/32'])])

    const conflicts = detectCustomConflicts('home', direct, proxy)
    expect(conflicts.some((c) => c.includes('重复 IP 规则'))).toBe(true)
    expect(conflicts.some((c) => c.includes('覆盖了 custom proxy 域名'))).toBe(true)
  })

  it('computes domain overlap diagnostics across rulesets', () => {
    const overlaps = detectDomainOverlaps(
      new Map([
        ['direct', ['+.example.com', 'only-direct.com']],
        ['proxy', ['api.example.com', 'only-proxy.com']]
      ])
    )
    expect(overlaps).toHaveLength(1)
    expect(overlaps[0]?.count).toBe(1)
    expect(overlaps[0]?.samples).toEqual(['api.example.com'])
  })
})
