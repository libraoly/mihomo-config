import { defineFragment } from '@mihomo-config/cli'

export const tailscale = defineFragment({
  name: 'tailscale',
  description: 'Tailscale / Headscale 控制面与 CGNAT 网段直连',
  rules: [
    'SRC-PORT,41641',
    'SRC-PORT,3478',
    'DST-PORT,41641',
    'DST-PORT,3478',
    'DOMAIN-KEYWORD,headscale',
    'DOMAIN-SUFFIX,tailscale.com',
    'DOMAIN-SUFFIX,ts.net',
    'DOMAIN-SUFFIX,tailscale.io',
    'IP-CIDR,100.64.0.0/10',
    'IP-CIDR6,fd7a:115c:a1e0::/48'
  ],
  fakeIpFilter: ['*.ts.net', '*.tailscale.com', '*.tailscale.io'],
  skipSniff: ['+.tailscale.io'],
  tunExclude: ['100.64.0.0/10', 'fd7a:115c:a1e0::/48']
})
