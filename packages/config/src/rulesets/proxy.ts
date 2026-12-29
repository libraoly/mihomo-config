import { defineRuleset } from '@mihomo-config/cli'
import { mcx } from '@/dsl'

export const proxy = defineRuleset({
  name: 'proxy',
  description: '上游代理（海外常见服务、Google 全量含 CN 入口与主要海外服务 IP）',
  sources: [
    mcx('geosite', 'geolocation-!cn'),
    mcx('geosite', 'google'),
    mcx('geosite', 'google-cn'),
    mcx('geosite', 'ookla-speedtest'),
    mcx('geoip', 'google'),
    mcx('geoip', 'cloudflare'),
    mcx('geoip', 'telegram'),
    mcx('geoip', 'netflix'),
    mcx('geoip', 'twitter'),
    mcx('geoip', 'facebook'),
    mcx('geoip', 'cloudfront'),
    mcx('geoip', 'fastly')
  ],
  rules: ['IP-CIDR,203.208.32.0/19'],
  behaviors: ['domain', 'ip', 'classical']
})
