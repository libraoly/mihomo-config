import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { link, logger } from '@/core/logger'
import { compileRuleset, serializeRuleProviderYaml } from '@/pipeline/compiler'
import { type DemotedResult, demoteRules } from '@/pipeline/demoter'
import { fetchSource } from '@/pipeline/fetcher'
import { parsePayload } from '@/pipeline/validator'
import type { ResolvedConfig, RulesetDef, RulesetManifest, RulesetManifestEntry } from '@/types/config'
import type { DemoteType } from '@/types/mihomo'

export interface BuildRulesOptions {
  /** 允许部分上游规则源拉取失败时继续生成 */
  allowPartial?: boolean
}

interface FailedSource {
  ruleset: string
  id: string
  url: string
  reason: string
}

function formatError(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}

async function processRuleset(
  ruleset: RulesetDef,
  rulesDir: string,
  now: string,
  failedSources: FailedSource[],
  allowPartial: boolean
): Promise<RulesetManifestEntry[]> {
  const results: DemotedResult[] = []
  const sources = ruleset.sources ?? []
  const inlineRules = ruleset.rules ?? []

  if (sources.length > 0) {
    const settled = await Promise.allSettled(
      sources.map(async (source) => {
        const raw = await fetchSource(source.url)
        const payload = parsePayload(raw, source.format)
        return demoteRules(payload, { keepProcessRules: ruleset.keepProcessRules ?? false })
      })
    )

    for (const [i, item] of settled.entries()) {
      const source = sources[i]
      if (!source) continue
      if (item.status === 'fulfilled') {
        results.push(item.value)
      } else {
        const reason = formatError(item.reason)
        failedSources.push({
          ruleset: ruleset.name,
          id: source.id,
          url: source.url,
          reason
        })
        logger.warn(`[${ruleset.name}] 来源 ${link(source.id, source.url)} 拉取失败：${reason}`)
      }
    }
  }

  if (inlineRules.length > 0) {
    results.push(demoteRules(inlineRules, { keepProcessRules: ruleset.keepProcessRules ?? true }))
  }

  if (results.length === 0) {
    const msg = `[${ruleset.name}] 构建失败：无有效规则来源`
    if (!allowPartial) throw new Error(msg)
    logger.error(msg)
    return []
  }

  const compiled = compileRuleset(results)
  const allowedBehaviors = ruleset.behaviors ? new Set<DemoteType>(ruleset.behaviors) : null
  const entries: RulesetManifestEntry[] = []

  const buckets: Array<{ type: DemoteType; items: string[] }> = [
    { type: 'domain', items: compiled.domains },
    { type: 'ip', items: compiled.ips },
    { type: 'classical', items: compiled.classical }
  ]

  for (const bucket of buckets) {
    if (bucket.items.length === 0) continue
    if (allowedBehaviors && !allowedBehaviors.has(bucket.type)) continue

    const filename = `${ruleset.name}-${bucket.type}.yaml`
    const content = serializeRuleProviderYaml(bucket.items, {
      name: `${ruleset.name}-${bucket.type}`,
      updated: now,
      total: bucket.items.length
    })
    await writeFile(path.join(rulesDir, filename), content, 'utf8')
    entries.push({
      ruleset: ruleset.name,
      demoteType: bucket.type,
      filename,
      count: bucket.items.length
    })
  }

  const summary = entries.map((e) => `${e.demoteType}:${e.count}`).join(', ')
  logger.success(`[${ruleset.name}] 已生成 ${entries.length} 个 provider（${summary || '无匹配 behavior'}）`)

  return entries
}

/** 构建所有公开规则集 */
export async function buildRules(config: ResolvedConfig, opts: BuildRulesOptions = {}): Promise<RulesetManifest> {
  await rm(config.rulesDir, { recursive: true, force: true })
  await mkdir(config.rulesDir, { recursive: true })

  const publicRulesets = config.rulesets.filter((r) => !r.private)
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19)
  const allEntries: RulesetManifestEntry[] = []
  const failedSources: FailedSource[] = []

  const allowPartial = opts.allowPartial ?? false

  logger.info(`开始构建公开规则集（共 ${publicRulesets.length} 个，已跳过私有规则集）...`)

  for (const ruleset of publicRulesets) {
    const entries = await processRuleset(ruleset, config.rulesDir, now, failedSources, allowPartial)
    allEntries.push(...entries)
  }

  if (!allowPartial && failedSources.length > 0) {
    const details = failedSources.map((f) => `- [${f.ruleset}] ${f.id} (${f.url}): ${f.reason}`).join('\n')
    throw new Error(
      `检测到 ${failedSources.length} 个上游规则源拉取失败，已中止发布（如需跳过请追加 --allow-partial）：\n${details}`
    )
  }

  const manifest: RulesetManifest = {
    updatedAt: now,
    entries: allEntries
  }

  await writeFile(config.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')

  const totalRules = allEntries.reduce((sum, e) => sum + e.count, 0)
  const displayDir = path.relative(config.root, config.rulesDir) || config.rulesDir
  logger.success(`规则集构建完成：共 ${allEntries.length} 个文件，${totalRules} 条规则 -> ${displayDir}/`)

  return manifest
}
