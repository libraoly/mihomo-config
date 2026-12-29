import { defineProfile } from '@mihomo-config/cli'
import { directPorts } from '@/custom'

export const home = defineProfile({
  name: 'home',
  description: '家庭网络环境（OpenWrt Nikki 透明代理网关）',
  general: {
    'allow-lan': true,
    'bind-address': '*',
    'redir-port': 7891,
    'tproxy-port': 7892,
    'find-process-mode': 'off',
    'geodata-loader': 'memconservative',
    'external-controller': '[::]:9090'
  },
  tun: {
    enable: true,
    device: 'nikki',
    stack: 'mixed',
    'dns-hijack': [],
    'auto-route': false,
    'auto-detect-interface': false,
    'auto-redirect': false,
    'strict-route': false,
    'disable-icmp-forwarding': true
  },
  dns: {
    listen: '[::]:1053',
    'use-system-hosts': true,
    'fake-ip-filter': ['+.libraoly.app'],
    'nameserver-policy': {
      'rule-set:private-domain': ['127.0.0.1:53'],
      '+.libraoly.app': ['127.0.0.1:53']
    }
  },
  prependRoutes: [{ rule: 'DOMAIN-SUFFIX,libraoly.app', target: 'DIRECT' }],
  appendRoutes: directPorts.rules.map((rule) => ({ rule, target: 'DIRECT' }))
})
