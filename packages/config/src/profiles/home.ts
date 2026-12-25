import { defineProfile } from '@mihomo-config/cli'
import { directPorts } from '@/custom'

export const home = defineProfile({
  name: 'home',
  description: '家庭网络环境',
  general: {
    'allow-lan': true,
    'external-controller': '0.0.0.0:9090'
  },
  tun: {
    enable: false
  },
  custom: {
    direct: [directPorts]
  }
})
