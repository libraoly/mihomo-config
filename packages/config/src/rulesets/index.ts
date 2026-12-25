import type { RulesetDef } from '@mihomo-config/cli'
import { ai } from '@/rulesets/ai'
import { direct } from '@/rulesets/direct'
import { proxy } from '@/rulesets/proxy'

export { ai, direct, proxy }

export const PUBLIC_RULESETS = [direct, proxy, ai] as const

export function createAllRulesets(privateRulesets: readonly RulesetDef[] = []) {
  return [...PUBLIC_RULESETS, ...privateRulesets] as const
}
