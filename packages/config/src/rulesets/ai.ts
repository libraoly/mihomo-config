import { defineRuleset } from '@mihomo-config/cli'
import { bm7 } from '@/dsl'

export const ai = defineRuleset({
  name: 'ai',
  description: 'OpenAI / Anthropic / Claude / Gemini 等 AI 服务',
  sources: [bm7('OpenAI'), bm7('Anthropic'), bm7('Claude'), bm7('Gemini'), bm7('BardAI'), bm7('Civitai')],
  behaviors: ['domain', 'ip', 'classical']
})
