import { describe, expect, it } from 'vite-plus/test'
import { compileProfile, splitRuleArgs } from '@/builder/compile'
import { resolveConfig } from '@/config/resolve'
import { createDSL, defineFragment } from '@/dsl'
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

  it('compiles mrs/yaml rule-providers, classical no-resolve, custom routes, dns rule-sets, and blockQuic', () => {
    const tailscaleFragment = defineFragment({
      name: 'tailscale',
      rules: ['DOMAIN-SUFFIX,ts.net', 'IP-CIDR,100.64.0.0/10'],
      fakeIpFilter: ['*.ts.net'],
      skipSniff: ['+.tailscale.io'],
      tunExclude: ['100.64.0.0/10', 'fd7a:115c:a1e0::/48']
    })

    const userConfig: UserConfig = {
      providerBaseUrl: 'https://example.com/rules',
      providerInterval: 86400,
      customProviderInterval: 21600,
      providerProxy: 'Proxy',
      rulesets: [
        {
          name: 'public-set',
          behaviors: ['domain', 'ip', 'classical'],
          sources: [{ id: 's1', urls: ['https://example.com/s1.yaml'] }]
        },
        {
          name: 'skipped-set',
          sources: [{ id: 's2', urls: ['https://example.com/s2.yaml'] }]
        },
        {
          name: 'private-set',
          private: true,
          behaviors: ['domain', 'classical'],
          rules: ['DOMAIN-SUFFIX,corp.example.com', 'DOMAIN-KEYWORD,internal-corp'],
          fakeIpFilter: ['*.corp.example.com'],
          skipSniff: ['+.corp.example.com'],
          tunExclude: ['10.20.0.0/16']
        }
      ],
      base: {
        general: { 'mixed-port': 7890, secret: 'top-secret' },
        tun: { enable: false, 'route-exclude-address': ['192.168.0.0/16'] },
        custom: {
          direct: [tailscaleFragment],
          proxy: ['DOMAIN-SUFFIX,day.app']
        },
        dns: {
          enable: true,
          'fake-ip-filter': ['*.lan'],
          'nameserver-policy': {
            'rule-set:custom-direct-domain': ['https://doh.pub/dns-query'],
            'rule-set:custom-proxy-domain,public-set-domain': ['https://1.1.1.1/dns-query']
          }
        },
        sniffer: { enable: true, 'skip-domain': ['+.apple.com'] },
        groups: [group.select('Proxy', { proxies: ['DIRECT'] })],
        routes: [
          { custom: 'direct', target: 'DIRECT', behaviors: ['domain', 'ip'] },
          { custom: 'proxy', behaviors: ['domain', 'ip'] },
          { custom: 'direct', target: 'DIRECT', behaviors: ['classical'] },
          { custom: 'proxy', behaviors: ['classical'] },
          { ruleset: 'public-set', target: 'Proxy', behaviors: ['domain'] },
          { ruleset: 'public-set', target: 'Proxy', behaviors: ['classical', 'ip'] },
          { ruleset: 'skipped-set', target: 'Proxy' },
          { rule: 'GEOIP,cn', target: 'DIRECT', noResolve: false },
          { match: 'Proxy' }
        ]
      },
      profiles: [
        {
          name: 'work',
          blockQuic: true,
          excludeRulesets: ['skipped-set'],
          custom: {
            direct: ['PROCESS-NAME,RustDesk'],
            proxyTarget: 'WorkProxy'
          },
          groups: [group.select('WorkProxy', { proxies: ['Proxy'] })],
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
      timestamp: '2026-12-18T00:00:00.000Z'
    })

    expect(compiled.warnings).toEqual([])
    expect(compiled.localRuleFiles.map((f) => f.filename)).toEqual([
      'private-set-domain.yaml',
      'private-set-classical.yaml'
    ])
    expect(compiled.config.secret).toBe('top-secret')

    expect(compiled.config['rule-providers']).toEqual({
      'private-set-domain': {
        type: 'file',
        behavior: 'domain',
        format: 'yaml',
        path: './rule-providers/work/private-set-domain.yaml'
      },
      'private-set-classical': {
        type: 'file',
        behavior: 'classical',
        format: 'yaml',
        path: './rule-providers/work/private-set-classical.yaml'
      },
      'custom-work-direct-domain': {
        type: 'http',
        behavior: 'domain',
        format: 'mrs',
        url: 'https://example.com/rules/custom-work-direct-domain.mrs',
        path: './rule-providers/custom-work-direct-domain.mrs',
        interval: 21600,
        proxy: 'Proxy'
      },
      'custom-work-direct-ip': {
        type: 'http',
        behavior: 'ipcidr',
        format: 'mrs',
        url: 'https://example.com/rules/custom-work-direct-ip.mrs',
        path: './rule-providers/custom-work-direct-ip.mrs',
        interval: 21600,
        proxy: 'Proxy'
      },
      'custom-work-direct-classical': {
        type: 'http',
        behavior: 'classical',
        format: 'yaml',
        url: 'https://example.com/rules/custom-work-direct-classical.yaml',
        path: './rule-providers/custom-work-direct-classical.yaml',
        interval: 21600,
        proxy: 'Proxy'
      },
      'custom-work-proxy-domain': {
        type: 'http',
        behavior: 'domain',
        format: 'mrs',
        url: 'https://example.com/rules/custom-work-proxy-domain.mrs',
        path: './rule-providers/custom-work-proxy-domain.mrs',
        interval: 21600,
        proxy: 'Proxy'
      },
      'custom-work-proxy-ip': {
        type: 'http',
        behavior: 'ipcidr',
        format: 'mrs',
        url: 'https://example.com/rules/custom-work-proxy-ip.mrs',
        path: './rule-providers/custom-work-proxy-ip.mrs',
        interval: 21600,
        proxy: 'Proxy'
      },
      'custom-work-proxy-classical': {
        type: 'http',
        behavior: 'classical',
        format: 'yaml',
        url: 'https://example.com/rules/custom-work-proxy-classical.yaml',
        path: './rule-providers/custom-work-proxy-classical.yaml',
        interval: 21600,
        proxy: 'Proxy'
      },
      'custom-work-fakeip': {
        type: 'http',
        behavior: 'domain',
        format: 'mrs',
        url: 'https://example.com/rules/custom-work-fakeip.mrs',
        path: './rule-providers/custom-work-fakeip.mrs',
        interval: 21600,
        proxy: 'Proxy'
      },
      'public-set-domain': {
        type: 'http',
        behavior: 'domain',
        format: 'mrs',
        url: 'https://example.com/rules/public-set-domain.mrs',
        path: './rule-providers/public-set-domain.mrs',
        interval: 86400,
        proxy: 'Proxy'
      },
      'public-set-classical': {
        type: 'http',
        behavior: 'classical',
        format: 'yaml',
        url: 'https://example.com/rules/public-set-classical.yaml',
        path: './rule-providers/public-set-classical.yaml',
        interval: 86400,
        proxy: 'Proxy'
      },
      'public-set-ip': {
        type: 'http',
        behavior: 'ipcidr',
        format: 'mrs',
        url: 'https://example.com/rules/public-set-ip.mrs',
        path: './rule-providers/public-set-ip.mrs',
        interval: 86400,
        proxy: 'Proxy'
      }
    })

    expect(compiled.config.rules).toEqual([
      'AND,((DOMAIN,a.com),(DST-PORT,443)),Proxy',
      'IP-CIDR,172.16.0.0/12,DIRECT,no-resolve',
      'RULE-SET,private-set-domain,DIRECT',
      'RULE-SET,private-set-classical,DIRECT,no-resolve',
      'RULE-SET,custom-work-direct-domain,DIRECT',
      'RULE-SET,custom-work-direct-ip,DIRECT,no-resolve',
      'RULE-SET,custom-work-proxy-domain,WorkProxy',
      'RULE-SET,custom-work-proxy-ip,WorkProxy,no-resolve',
      'RULE-SET,custom-work-direct-classical,DIRECT,no-resolve',
      'RULE-SET,custom-work-proxy-classical,WorkProxy,no-resolve',
      'AND,((NETWORK,UDP),(DST-PORT,443)),REJECT',
      'RULE-SET,public-set-domain,Proxy',
      'RULE-SET,public-set-classical,Proxy,no-resolve',
      'RULE-SET,public-set-ip,Proxy,no-resolve',
      'GEOIP,cn,DIRECT',
      'MATCH,Proxy'
    ])

    expect(compiled.config.dns?.['fake-ip-filter']).toEqual(['rule-set:custom-work-fakeip', '*.corp.example.com'])
    expect(compiled.config.dns?.['nameserver-policy']).toEqual({
      'rule-set:custom-work-direct-domain': ['https://doh.pub/dns-query'],
      'rule-set:custom-work-proxy-domain,public-set-domain': ['https://1.1.1.1/dns-query'],
      '+.corp.example.com': ['10.20.0.2']
    })
    expect(compiled.config.sniffer?.['skip-domain']).toEqual(['+.apple.com', '+.tailscale.io', '+.corp.example.com'])
    expect(compiled.config.tun?.['route-exclude-address']).toEqual([
      '192.168.0.0/16',
      '100.64.0.0/10',
      'fd7a:115c:a1e0::/48',
      '10.20.0.0/16'
    ])
  })

  it('warns when a referenced ruleset omits enabled behaviors or references them twice', () => {
    const userConfig: UserConfig = {
      providerBaseUrl: 'https://example.com/rules',
      rulesets: [
        {
          name: 'public-set',
          behaviors: ['domain', 'ip'],
          sources: [{ id: 's1', urls: ['https://example.com/s1.yaml'] }]
        }
      ],
      base: {
        general: { 'mixed-port': 7890 },
        groups: [group.select('Proxy', { proxies: ['DIRECT'] })],
        routes: [
          { ruleset: 'public-set', target: 'Proxy', behaviors: ['domain'] },
          { ruleset: 'public-set', target: 'Proxy', behaviors: ['domain'] },
          { match: 'Proxy' }
        ]
      },
      profiles: [{ name: 'home' }]
    }

    const resolved = resolveConfig(userConfig, { root: '/tmp/mihomo-test' })
    const home = resolved.profiles[0]
    if (!home) throw new Error('expected profile')
    const compiled = compileProfile({ profile: home, resolved, timestamp: '2026-12-18T00:00:00.000Z' })
    expect(compiled.warnings.some((w) => w.includes('重复引用'))).toBe(true)
    expect(compiled.warnings.some((w) => w.includes('ip') && w.includes('未在任何路由中被引用'))).toBe(true)
  })

  it('throws when providerBaseUrl is missing or route references undefined ruleset/behavior', () => {
    const base: BaseConfigDef = {
      general: { 'mixed-port': 7890 },
      groups: [group.select('Proxy', { proxies: ['DIRECT'] })],
      routes: [{ ruleset: 'public-set', target: 'Proxy' }, { match: 'Proxy' }]
    }
    const baseConfig: UserConfig = {
      rulesets: [
        {
          name: 'public-set',
          behaviors: ['domain'],
          sources: [{ id: 's1', urls: ['https://example.com/s1.yaml'] }]
        }
      ],
      base,
      profiles: [{ name: 'home' }]
    }

    const noBaseUrl = resolveConfig(baseConfig, { root: '/tmp/mihomo-test' })
    const home = noBaseUrl.profiles[0]
    if (!home) throw new Error('expected profile')
    expect(() => compileProfile({ profile: home, resolved: noBaseUrl, timestamp: '2026-12-18T00:00:00.000Z' })).toThrow(
      /providerBaseUrl/
    )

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
      compileProfile({ profile: home2, resolved: unknownRuleset, timestamp: '2026-12-18T00:00:00.000Z' })
    ).toThrow(/未定义/)

    const invalidBehavior = resolveConfig(
      {
        ...baseConfig,
        providerBaseUrl: 'https://example.com/rules',
        base: {
          ...base,
          routes: [{ ruleset: 'public-set', target: 'Proxy', behaviors: ['ip'] }, { match: 'Proxy' }]
        }
      },
      { root: '/tmp/mihomo-test' }
    )
    const home3 = invalidBehavior.profiles[0]
    if (!home3) throw new Error('expected profile')
    expect(() =>
      compileProfile({ profile: home3, resolved: invalidBehavior, timestamp: '2026-12-18T00:00:00.000Z' })
    ).toThrow(/未在规则集定义中启用/)
  })
})
