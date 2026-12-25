import { defineFragment } from '@mihomo-config/cli'

export const cloudflared = defineFragment({
  name: 'cloudflared',
  description: 'Cloudflare Tunnel 域名、IP',
  rules: [
    'DOMAIN-SUFFIX,argotunnel.com',
    'DOMAIN-SUFFIX,cftunnel.com',
    'DOMAIN-SUFFIX,cfargotunnel.com',
    'IP-CIDR,198.41.192.0/24',
    'IP-CIDR,198.41.200.0/24',
    'IP-CIDR6,2606:4700:a0::/48',
    'IP-CIDR6,2606:4700:a8::/48'
  ],
  fakeIpFilter: ['+.argotunnel.com', '+.cftunnel.com', '+.cfargotunnel.com']
})
