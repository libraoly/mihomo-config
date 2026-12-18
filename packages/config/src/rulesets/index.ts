import type { RulesetDef } from '@mihomo-config/cli'
import { ai } from '@/rulesets/ai'
import { cloudflared } from '@/rulesets/cloudflared'
import { direct } from '@/rulesets/direct'
import { directPorts } from '@/rulesets/direct-ports'
import { proxy } from '@/rulesets/proxy'
import { tailscale } from '@/rulesets/tailscale'

export { ai, cloudflared, direct, directPorts, proxy, tailscale }

export const PUBLIC_RULESETS = [direct, proxy, ai, tailscale, cloudflared, directPorts] as const

export function createAllRulesets(privateRulesets: readonly RulesetDef[] = []) {
  return [...PUBLIC_RULESETS, ...privateRulesets] as const
}
