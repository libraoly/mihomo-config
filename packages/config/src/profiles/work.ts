import { defineProfile } from '@mihomo-config/cli'

export const work = defineProfile({
  name: 'work',
  description: '工作电脑环境',
  general: {
    'allow-lan': false
  },
  tun: {
    enable: true
  },
  custom: {
    direct: ['PROCESS-NAME,RustDesk']
  }
})
