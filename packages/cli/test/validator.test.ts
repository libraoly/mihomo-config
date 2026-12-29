import { describe, expect, it } from 'vite-plus/test'
import { validateMihomoConfig } from '@/builder/validator'
import type { MihomoConfig } from '@/types/mihomo'

describe('validateMihomoConfig', () => {
  it('detects dialer-proxy cycle caused by include-all', () => {
    const config: MihomoConfig = {
      proxies: [
        {
          name: 'Landing-JP',
          type: 'vless',
          server: '1.2.3.4',
          port: 443,
          uuid: '00000000-0000-0000-0000-000000000000',
          'dialer-proxy': 'Proxy'
        }
      ],
      'proxy-groups': [
        {
          name: 'Proxy',
          type: 'select',
          'include-all': true
        }
      ],
      rules: ['MATCH,Proxy']
    }

    const issues = validateMihomoConfig('test', config)
    expect(issues.some((i) => i.level === 'error' && i.message.includes('dialer-proxy 循环引用'))).toBe(true)
  })

  it('allows dialer-proxy when group excludes it via exclude-filter or uses include-all-providers', () => {
    const byExclude: MihomoConfig = {
      proxies: [
        {
          name: 'Landing-JP',
          type: 'vless',
          server: '1.2.3.4',
          port: 443,
          uuid: '00000000-0000-0000-0000-000000000000',
          'dialer-proxy': 'Proxy'
        }
      ],
      'proxy-groups': [
        {
          name: 'Proxy',
          type: 'select',
          'include-all': true,
          'exclude-filter': '(?i)landing'
        }
      ],
      rules: ['MATCH,Proxy']
    }

    const byProvidersOnly: MihomoConfig = {
      proxies: byExclude.proxies,
      'proxy-providers': {
        Airport: { type: 'http', url: 'https://example.com/sub' }
      },
      'proxy-groups': [
        {
          name: 'Proxy',
          type: 'select',
          'include-all-providers': true
        }
      ],
      rules: ['MATCH,Proxy']
    }

    expect(validateMihomoConfig('exclude', byExclude)).toEqual([])
    expect(validateMihomoConfig('providers', byProvidersOnly)).toEqual([])
  })

  it('detects transitive group cycles and invalid inline rule targets (including AND rules)', () => {
    const config: MihomoConfig = {
      'proxy-groups': [
        { name: 'GroupA', type: 'select', proxies: ['GroupB'] },
        { name: 'GroupB', type: 'select', proxies: ['GroupA'] }
      ],
      rules: [
        'AND,((DOMAIN,a.com),(DST-PORT,443)),GroupA',
        'DOMAIN-SUFFIX,bad.example.com,MissingTarget',
        'MATCH,GroupA'
      ]
    }

    const issues = validateMihomoConfig('cycle', config)
    expect(issues.some((i) => i.level === 'error' && i.message.includes('策略组循环引用'))).toBe(true)
    expect(issues.some((i) => i.level === 'error' && i.message.includes('MissingTarget'))).toBe(true)
    expect(issues.some((i) => i.message.includes('AND'))).toBe(false)
  })

  it('reports error for undefined proxy-provider in group.use and warns on invalid filter regex', () => {
    const config: MihomoConfig = {
      'proxy-groups': [
        {
          name: 'Proxy',
          type: 'select',
          use: ['MissingProvider'],
          filter: '[unclosed'
        }
      ],
      rules: ['MATCH,Proxy']
    }

    const issues = validateMihomoConfig('provider', config)
    expect(issues.some((i) => i.level === 'error' && i.message.includes('MissingProvider'))).toBe(true)
    expect(issues.some((i) => i.level === 'warn' && i.message.includes('无法解析'))).toBe(true)
  })

  it('treats undefined targets in groups, dialer-proxy, and rules as errors even when proxy-providers exist', () => {
    const config: MihomoConfig = {
      'proxy-providers': {
        Airport: { type: 'http', url: 'https://example.com/sub' }
      },
      proxies: [
        {
          name: 'Landing',
          type: 'ss',
          server: '1.2.3.4',
          port: 8388,
          cipher: 'aes-256-gcm',
          password: 'pw',
          'dialer-proxy': 'MissingDialer'
        }
      ],
      'proxy-groups': [
        {
          name: 'Proxy',
          type: 'select',
          proxies: ['MissingGroup'],
          use: ['Airport']
        }
      ],
      rules: ['DOMAIN-SUFFIX,example.com,MissingRuleTarget', 'MATCH,Proxy']
    }

    const issues = validateMihomoConfig('strict', config)
    expect(issues.filter((i) => i.level === 'error')).toHaveLength(3)
  })

  it('reports error when a proxy group has no proxies, use, or include-all*, or only include-all-providers without providers', () => {
    const emptyGroupConfig: MihomoConfig = {
      'proxy-groups': [
        {
          name: '自动选择',
          type: 'url-test',
          'exclude-filter': '(?i)Relay'
        }
      ],
      rules: ['MATCH,自动选择']
    }
    const emptyIssues = validateMihomoConfig('empty', emptyGroupConfig)
    expect(emptyIssues.some((i) => i.level === 'error' && i.message.includes('缺少节点来源'))).toBe(true)

    const noProviderConfig: MihomoConfig = {
      'proxy-groups': [
        {
          name: '自动选择',
          type: 'url-test',
          'include-all-providers': true
        }
      ],
      rules: ['MATCH,自动选择']
    }
    const noProviderIssues = validateMihomoConfig('no-provider', noProviderConfig)
    expect(noProviderIssues.some((i) => i.level === 'error' && i.message.includes('未定义任何 proxy-providers'))).toBe(
      true
    )
  })

  it('validates classical+mrs error, rule-provider.proxy targets, and dns rule-set references', () => {
    const config: MihomoConfig = {
      'proxy-groups': [{ name: 'Proxy', type: 'select', proxies: ['DIRECT'] }],
      'rule-providers': {
        'bad-classical': {
          type: 'http',
          behavior: 'classical',
          format: 'mrs',
          url: 'https://example.com/bad.mrs',
          proxy: 'MissingProxyGroup'
        },
        'ip-set': {
          type: 'http',
          behavior: 'ipcidr',
          format: 'mrs',
          url: 'https://example.com/ip.mrs'
        },
        'domain-set': {
          type: 'http',
          behavior: 'domain',
          format: 'mrs',
          url: 'https://example.com/domain.mrs'
        }
      },
      dns: {
        'fake-ip-filter': ['rule-set:ip-set', 'rule-set:missing-fakeip'],
        'nameserver-policy': {
          'rule-set:domain-set,ip-set': ['https://1.1.1.1/dns-query']
        }
      },
      rules: ['RULE-SET,domain-set,Proxy', 'MATCH,Proxy']
    }

    const issues = validateMihomoConfig('dns-ruleset', config)
    expect(issues.some((i) => i.level === 'error' && i.message.includes('不支持 format: mrs'))).toBe(true)
    expect(issues.some((i) => i.level === 'error' && i.message.includes('MissingProxyGroup'))).toBe(true)
    expect(issues.some((i) => i.level === 'error' && i.message.includes('missing-fakeip'))).toBe(true)
    expect(issues.filter((i) => i.level === 'error' && i.message.includes('必须是 domain behavior'))).toHaveLength(2)
  })

  it('flags security exposures, DNS leaks, missing respect-rules bootstrap, and direct-before-proxy ordering', () => {
    const insecure: MihomoConfig = {
      'allow-lan': false,
      'external-controller': '0.0.0.0:9090',
      'proxy-groups': [{ name: 'Proxy', type: 'select', proxies: ['DIRECT'] }],
      'rule-providers': {
        'direct-domain': { type: 'http', behavior: 'domain', format: 'mrs', url: 'https://example.com/dd.mrs' },
        'proxy-domain': { type: 'http', behavior: 'domain', format: 'mrs', url: 'https://example.com/pd.mrs' }
      },
      dns: {
        enable: true,
        listen: '0.0.0.0:1053',
        'enhanced-mode': 'fake-ip',
        'respect-rules': true,
        nameserver: ['https://doh.pub/dns-query'],
        'nameserver-policy': {
          'rule-set:direct-domain': ['https://223.5.5.5/dns-query'],
          'rule-set:direct-domain,proxy-domain': ['https://1.1.1.1/dns-query']
        }
      },
      rules: ['RULE-SET,direct-domain,DIRECT', 'RULE-SET,proxy-domain,Proxy', 'GEOIP,cn,DIRECT', 'MATCH,Proxy']
    }

    const issues = validateMihomoConfig('insecure', insecure)
    expect(issues.some((i) => i.level === 'error' && i.message.includes('external-controller'))).toBe(true)
    expect(issues.some((i) => i.level === 'error' && i.message.includes('proxy-server-nameserver'))).toBe(true)
    expect(issues.some((i) => i.level === 'warn' && i.message.includes('dns.listen'))).toBe(true)
    expect(issues.some((i) => i.level === 'warn' && i.message.includes('国内 DNS'))).toBe(true)
    expect(issues.some((i) => i.level === 'warn' && i.message.includes('no-resolve'))).toBe(true)
    expect(issues.some((i) => i.level === 'warn' && i.message.includes('direct-domain 位于 proxy-domain 之前'))).toBe(
      true
    )
    expect(issues.some((i) => i.level === 'warn' && i.message.includes('重复引用了 rule-provider'))).toBe(true)

    const hardened: MihomoConfig = {
      'allow-lan': false,
      'external-controller': '127.0.0.1:9090',
      secret: 'strong-secret',
      'proxy-groups': [{ name: 'Proxy', type: 'select', proxies: ['DIRECT'] }],
      'rule-providers': {
        'direct-domain': { type: 'http', behavior: 'domain', format: 'mrs', url: 'https://example.com/dd.mrs' },
        'proxy-domain': { type: 'http', behavior: 'domain', format: 'mrs', url: 'https://example.com/pd.mrs' }
      },
      dns: {
        enable: true,
        listen: '127.0.0.1:1053',
        'enhanced-mode': 'fake-ip',
        'respect-rules': true,
        'proxy-server-nameserver': ['https://223.5.5.5/dns-query'],
        'direct-nameserver': ['https://223.5.5.5/dns-query'],
        nameserver: ['https://1.1.1.1/dns-query'],
        'nameserver-policy': {
          'rule-set:direct-domain': ['https://223.5.5.5/dns-query']
        }
      },
      rules: [
        'GEOIP,private,DIRECT,no-resolve',
        'RULE-SET,proxy-domain,Proxy',
        'RULE-SET,direct-domain,DIRECT',
        'GEOIP,cn,DIRECT,no-resolve',
        'MATCH,Proxy'
      ]
    }

    expect(validateMihomoConfig('hardened', hardened)).toEqual([])
  })
})
