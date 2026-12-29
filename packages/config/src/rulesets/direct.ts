import { defineRuleset } from '@mihomo-config/cli'
import { mcx } from '@/dsl'

export const direct = defineRuleset({
  name: 'direct',
  description: '上游直连（中国大陆域名与 IP，自动扣除 private / ai / proxy 重叠项）',
  sources: [mcx('geosite', 'cn'), mcx('geoip', 'cn')],
  subtract: ['private', 'ai', 'proxy'],
  exclude: [
    'DOMAIN-SUFFIX,cloudflare-cn.com',
    'DOMAIN-SUFFIX,cloudflareanycast.net',
    'DOMAIN-SUFFIX,cloudflarechina.cn',
    'DOMAIN-SUFFIX,cloudflarecn.net',
    'DOMAIN-SUFFIX,cloudflareglobal.net',
    'DOMAIN-SUFFIX,cloudflareinsights-cn.com',
    'DOMAIN-SUFFIX,cloudflareip.com',
    'DOMAIN-SUFFIX,cloudflareperf.com',
    'DOMAIN-SUFFIX,cloudflareprod.com',
    'DOMAIN-SUFFIX,cloudflarestaging.com',
    'DOMAIN-SUFFIX,cloudflarestoragegw.com',
    'DOMAIN-SUFFIX,biliintl.com',
    'DOMAIN-SUFFIX,biliintl.co',
    'DOMAIN-SUFFIX,bilibili.tv'
  ],
  behaviors: ['domain', 'ip', 'classical']
})
