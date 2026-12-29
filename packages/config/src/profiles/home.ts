import { defineProfile } from '@mihomo-config/cli'
import { directPorts } from '@/custom'

export const home = defineProfile({
  name: 'home',
  description: '家庭网络环境',
  general: {
    'allow-lan': true,
    'bind-address': '*',
    'external-controller': '0.0.0.0:9090'
  },
  tun: {
    enable: false
  },
  appendRoutes: directPorts.rules.map((rule) => ({ rule, target: 'DIRECT' }))
})
