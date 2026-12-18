import { describe, expect, it } from 'vite-plus/test'
import { compileProfile, splitRuleArgs } from '@/builder/compile'
import { resolveConfig } from '@/config/resolve'
import { createDSL } from '@/dsl'
import type { BaseConfigDef, UserConfig } from '@/types/config'

const { group } = createDSL({ defaultTestUrl: 'https://example.com/204' })

describe('splitRuleArgs & compileProfile', () => {
  it('splits compound rules without breaking on inner commas', () => {
    expect(splitRuleArgs('AND,((DOMAIN,a.com),(DST-PORT,443))')).toEqual(['AND', '((DOMAIN,a.com),(DST-PORT,443))'])
    expect(splitRuleArgs('AND,((DOMAIN,a.com),(DST-PORT,443)),Proxy')).toEqual([
      'AND',
      '((DOMAIN,a.com),(DST-PORT,443))',
      'Proxy'
    ])
    expect(splitRuleArgs('IP-CIDR,10.0.0.0/8,no-resolve')).toEqual(['IP-CIDR', '10.0.0.0/8', 'no-resolve'])
  })

  it('compiles file-mode private rulesets, inline compound rules, metadata injection, and excludes', () => {
    const userConfig: UserConfig = {
      providerBaseUrl: 'https://example.com/rules',
      rulesets: [
        {
          name: 'public-set',
          behaviors: ['domain', 'ip'],
          sources: [{ id: 's1', url: 'https://example.com/s1.yaml' }]
        },
        {
          name: 'skipped-set',
          sources: [{ id: 's2', url: 'https://example.com/s2.yaml' }]
        },
        {
          name: 'private-set',
          private: true,
          behaviors: ['domain'],
          rules: ['DOMAIN-SUFFIX,corp.example.com', 'IP-CIDR,10.20.0.0/16'],
          fakeIpFilter: ['*.corp.example.com'],
          skipSniff: ['+.corp.example.com'],
          tunExclude: ['10.20.0.0/16']
        }
      ],
      base: {
        general: { 'mixed-port': 7890 },
        tun: { enable: false, 'route-exclude-address': ['192.168.0.0/16'] },
        dns: {
          enable: true,
          'fake-ip-filter': ['*.lan'],
          'nameserver-policy': { 'geosite:cn': ['223.5.5.5'] }
        },
        sniffer: { enable: true, 'skip-domain': ['+.apple.com'] },
        groups: [group.select('Proxy', { proxies: ['DIRECT'] })],
        routes: [
          { ruleset: 'public-set', target: 'Proxy' },
          { ruleset: 'skipped-set', target: 'Proxy' },
          { match: 'Proxy' }
        ]
      },
      profiles: [
        {
          name: 'work',
          excludeRulesets: ['skipped-set'],
          dns: { 'nameserver-policy': { '+.corp.example.com': ['10.20.0.2'] } },
          prependRoutes: [
            { rule: 'AND,((DOMAIN,a.com),(DST-PORT,443))', target: 'Proxy' },
            { rule: 'IP-CIDR,172.16.0.0/12', target: 'DIRECT' },
            { ruleset: 'private-set', target: 'DIRECT', mode: 'file' }
          ]
        }
      ]
    }

    const resolved = resolveConfig(userConfig, { root: '/tmp/mihomo-test' })
    const workProfile = resolved.profiles[0]
    expect(workProfile).toBeDefined()
    if (!workProfile) return

    const compiled = compileProfile({
      profile: workProfile,
      resolved,
      manifest: null,
      timestamp: '2026-12-18 00:00:00'
    })

    expect(compiled.warnings).toEqual([])
    expect(compiled.localRuleFiles).toHaveLength(1)
    expect(compiled.localRuleFiles[0]?.filename).toBe('private-set-domain.yaml')

    expect(compiled.config['rule-providers']).toEqual({
      'private-set-domain': {
        type: 'file',
        behavior: 'domain',
        path: './rule-providers/work/private-set-domain.yaml'
      },
      'public-set-domain': {
        type: 'http',
        behavior: 'domain',
        url: 'https://example.com/rules/public-set-domain.yaml',
        path: './rule-providers/public-set-domain.yaml',
        interval: 86400
      },
      'public-set-ip': {
        type: 'http',
        behavior: 'ipcidr',
        url: 'https://example.com/rules/public-set-ip.yaml',
        path: './rule-providers/public-set-ip.yaml',
        interval: 86400
      }
    })

    expect(compiled.config.rules).toEqual([
      'AND,((DOMAIN,a.com),(DST-PORT,443)),Proxy',
      'IP-CIDR,172.16.0.0/12,DIRECT,no-resolve',
      'RULE-SET,private-set-domain,DIRECT',
      'RULE-SET,public-set-domain,Proxy',
      'RULE-SET,public-set-ip,Proxy,no-resolve',
      'MATCH,Proxy'
    ])

    expect(compiled.config.dns?.['fake-ip-filter']).toEqual(['*.lan', '*.corp.example.com'])
    expect(compiled.config.dns?.['nameserver-policy']).toEqual({
      'geosite:cn': ['223.5.5.5'],
      '+.corp.example.com': ['10.20.0.2']
    })
    expect(compiled.config.sniffer?.['skip-domain']).toEqual(['+.apple.com', '+.corp.example.com'])
    expect(compiled.config.tun?.['route-exclude-address']).toEqual(['192.168.0.0/16', '10.20.0.0/16'])
  })

  it('throws when providerBaseUrl is missing for a public ruleset or route references an undefined ruleset', () => {
    const base: BaseConfigDef = {
      general: { 'mixed-port': 7890 },
      groups: [group.select('Proxy', { proxies: ['DIRECT'] })],
      routes: [{ ruleset: 'public-set', target: 'Proxy' }, { match: 'Proxy' }]
    }
    const baseConfig: UserConfig = {
      rulesets: [{ name: 'public-set', sources: [{ id: 's1', url: 'https://example.com/s1.yaml' }] }],
      base,
      profiles: [{ name: 'home' }]
    }

    const noBaseUrl = resolveConfig(baseConfig, { root: '/tmp/mihomo-test' })
    const home = noBaseUrl.profiles[0]
    if (!home) throw new Error('expected profile')
    expect(() =>
      compileProfile({ profile: home, resolved: noBaseUrl, manifest: null, timestamp: '2026-12-18 00:00:00' })
    ).toThrow(/providerBaseUrl/)

    const unknownRuleset = resolveConfig(
      {
        ...baseConfig,
        providerBaseUrl: 'https://example.com/rules',
        base: {
          ...base,
          routes: [{ ruleset: 'missing-set', target: 'Proxy' }, { match: 'Proxy' }]
        }
      },
      { root: '/tmp/mihomo-test' }
    )
    const home2 = unknownRuleset.profiles[0]
    if (!home2) throw new Error('expected profile')
    expect(() =>
      compileProfile({ profile: home2, resolved: unknownRuleset, manifest: null, timestamp: '2026-12-18 00:00:00' })
    ).toThrow(/未定义/)
  })
})
