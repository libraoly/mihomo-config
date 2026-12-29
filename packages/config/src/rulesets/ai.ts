import { defineRuleset } from '@mihomo-config/cli'
import { mcx } from '@/dsl'

export const ai = defineRuleset({
  name: 'ai',
  description: 'OpenAI / Anthropic / Claude / Gemini / Cursor 等海外 AI 服务',
  sources: [mcx('geosite', 'category-ai-!cn')],
  rules: ['DOMAIN-SUFFIX,civitai.com', 'DOMAIN-SUFFIX,arkoselabs.com', 'DOMAIN-SUFFIX,auth0.com'],
  behaviors: ['domain', 'ip', 'classical']
})
