import { defineRuleset } from '@mihomo-config/cli'
import { bm7 } from '@/dsl'

export const direct = defineRuleset({
  name: 'direct',
  description: '上游直连(中国大陆域名/IP、局域网、常见国内应用)',
  sources: [
    bm7('Direct'),
    bm7('Lan'),
    bm7('ChinaMax'),
    bm7('ChinaIPs', 'ChinaIPs_Classical'),
    bm7('ChinaIPsBGP', 'ChinaIPsBGP_Classical'),
    bm7('GovCN'),
    bm7('WeChat'),
    bm7('WeType'),
    bm7('Apple')
  ],
  behaviors: ['domain', 'ip', 'classical']
})
