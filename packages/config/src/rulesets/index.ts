import type { RulesetDef } from '@mihomo-config/cli'
import { ai } from '@/rulesets/ai'
import { direct } from '@/rulesets/direct'
import { privateNet } from '@/rulesets/private'
import { proxy } from '@/rulesets/proxy'

export { ai, direct, privateNet, proxy }

export const PUBLIC_RULESETS = [privateNet, ai, proxy, direct] as const

export function createAllRulesets(privateRulesets: readonly RulesetDef[] = []) {
  return [...PUBLIC_RULESETS, ...privateRulesets] as const
}
