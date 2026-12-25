import { defineFragment } from '@mihomo-config/cli'

export const directPorts = defineFragment({
  name: 'direct-ports',
  description: '常见远程管理与邮件端口直连',
  rules: [
    'DST-PORT,22',
    'DST-PORT,23',
    'DST-PORT,143',
    'DST-PORT,465',
    'DST-PORT,587',
    'DST-PORT,993',
    'DST-PORT,995',
    'DST-PORT,3389',
    'DST-PORT,5900',
    'DST-PORT,6443',
    'DST-PORT,9418'
  ]
})
