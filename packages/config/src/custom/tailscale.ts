import { defineFragment } from '@mihomo-config/cli'

export const tailscale = defineFragment({
  name: 'tailscale',
  description: 'Tailscale / Headscale 控制面、进程与 CGNAT 网段直连（避免放行全局 UDP/3478 导致 WebRTC STUN 泄露）',
  rules: [
    'PROCESS-NAME,tailscaled',
    'PROCESS-NAME,Tailscale',
    'PROCESS-NAME,IPNExtension',
    'PROCESS-NAME,tailscaled.exe',
    'AND,((NETWORK,UDP),(SRC-PORT,41641))',
    'AND,((NETWORK,UDP),(DST-PORT,41641))',
    'DOMAIN-KEYWORD,headscale',
    'DOMAIN-SUFFIX,tailscale.com',
    'DOMAIN-SUFFIX,tailscale.io',
    'IP-CIDR,100.64.0.0/10',
    'IP-CIDR6,fd7a:115c:a1e0::/48'
  ],
  fakeIpFilter: ['+.ts.net', '+.tailscale.com', '+.tailscale.io'],
  skipSniff: ['+.tailscale.io'],
  tunExclude: ['100.64.0.0/10', 'fd7a:115c:a1e0::/48']
})
