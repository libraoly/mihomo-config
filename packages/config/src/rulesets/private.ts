import { defineRuleset } from '@mihomo-config/cli'
import { mcx } from '@/dsl'

export const privateNet = defineRuleset({
  name: 'private',
  description: '局域网与保留地址（域名与 IP，排除 Fake-IP 网段）',
  sources: [mcx('geosite', 'private'), mcx('geoip', 'private')],
  exclude: ['IP-CIDR,198.18.0.0/15', 'IP-CIDR6,fdfe:dcba:9876::/64'],
  behaviors: ['domain', 'ip']
})
