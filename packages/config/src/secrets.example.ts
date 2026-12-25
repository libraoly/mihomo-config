import { defineProxies, defineRuleset } from '@mihomo-config/cli'
import { group, provider, proxy } from '@/dsl'
import type { PrivateBundle } from '@/overlay'

/**
 * 私有节点、订阅与私有规则集示例模板：
 * - 运行 `pnpm mhc secrets init` 复制为 `src/secrets.local.ts`
 * - 运行 `pnpm mhc secrets lock` 加密归档为 `src/secrets.local.ts.age`
 */
export default {
  controllerSecret: 'REPLACE_WITH_CONTROLLER_SECRET',

  sharedProxies: defineProxies({
    proxies: [
      proxy.vless({
        name: 'Landing-JP',
        server: '1.2.3.4',
        port: 443,
        uuid: '00000000-0000-0000-0000-000000000000',
        flow: 'xtls-rprx-vision',
        'client-fingerprint': 'chrome',
        'dialer-proxy': '选择代理'
      })
    ],
    providers: {
      'Airport-Sub': provider.http('Airport-Sub', 'https://example.com/subscription', {
        interval: 3600
      })
    }
  }),

  base: {
    groups: [
      group.patch('选择代理', {
        includeAllProxies: false
      }),
      group.patch('自动选择', {
        exclude: /Relay|Direct|Landing/i
      }),
      group.patch('AI 服务', {
        proxies: ['Landing-JP', '选择代理', '自动选择', 'SG 新加坡', 'US 美国', '故障转移'],
        default: 'Landing-JP'
      })
    ]
  },

  profiles: {
    work: {
      proxies: defineProxies({
        proxies: [
          proxy.ss({
            name: 'Work-Proxy',
            server: '5.6.7.8',
            port: 8388,
            cipher: 'aes-256-gcm',
            password: 'REPLACE_WITH_PASSWORD',
            'dialer-proxy': '选择代理'
          })
        ]
      }),
      groups: [
        group.patch('自动选择', {
          exclude: /Relay|Direct|Landing|Work/i
        }),
        group.urlTest('Work-Group', {
          icon: 'China',
          includeAllProxies: true,
          filter: /Work/i,
          interval: 600,
          tolerance: 0
        })
      ],
      prependRoutes: [{ ruleset: 'private-example', target: 'Work-Group', mode: 'inline' }]
    }
  },

  privateRulesets: [
    defineRuleset({
      name: 'private-example',
      description: '私有规则集示例',
      private: true,
      rules: [
        'DOMAIN-SUFFIX,corp.example.com',
        'DOMAIN-SUFFIX,intranet.example.com,DIRECT',
        'DOMAIN-SUFFIX,internal.example.com,Work-Proxy'
      ],
      fakeIpFilter: ['*.corp.example.com']
    })
  ]
} satisfies PrivateBundle
