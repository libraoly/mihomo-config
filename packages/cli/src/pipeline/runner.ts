import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { link, logger } from '@/core/logger'
import { type CompiledResult, compileRuleset, serializeRuleProviderYaml } from '@/pipeline/compiler'
import {
  collectCustomItems,
  collectPublicFakeIpFilter,
  detectCustomConflicts,
  detectDomainOverlaps
} from '@/pipeline/custom'
import { type DemotedResult, demoteRules } from '@/pipeline/demoter'
import { fetchSource, mapWithConcurrency } from '@/pipeline/fetcher'
import { applyRulesetExclusions, subtractCompiledRuleset } from '@/pipeline/filter'
import {
  convertToMrs,
  PLACEHOLDER_CLASSICAL,
  PLACEHOLDER_DOMAIN,
  PLACEHOLDER_IP,
  resolveMihomoBin
} from '@/pipeline/mrs'
import { parsePayloadWithMeta } from '@/pipeline/validator'
import type {
  ManifestDemoteType,
  ResolvedConfig,
  RulesetDef,
  RulesetManifest,
  RulesetManifestEntry
} from '@/types/config'
import type { DemoteType } from '@/types/mihomo'

const FETCH_CONCURRENCY = 6

export interface BuildRulesOptions {
  /** 允许部分上游规则源拉取失败时继续生成 */
  allowPartial?: boolean
  /** mihomo 可执行文件路径 */
  mihomoBin?: string
  /** 仅生成 YAML 而不转换为 .mrs（用于无 mihomo 二进制时的本地调试） */
  noMrs?: boolean
}

interface FailedSource {
  ruleset: string
  id: string
  urls: readonly string[]
  reason: string
}

function formatError(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}

interface EmitBucketOptions {
  ruleset: string
  profile?: string
  demoteType: ManifestDemoteType
  items: readonly string[]
  rulesDir: string
  now: string
  mihomoBin?: string
  noMrs: boolean
}

async function emitBucket(opts: EmitBucketOptions): Promise<RulesetManifestEntry> {
  const isPlaceholder = opts.items.length === 0
  const realCount = opts.items.length
  const placeholderItem =
    opts.demoteType === 'ip'
      ? PLACEHOLDER_IP
      : opts.demoteType === 'classical'
        ? PLACEHOLDER_CLASSICAL
        : PLACEHOLDER_DOMAIN

  const effectiveItems = isPlaceholder ? [placeholderItem] : [...opts.items]
  const key = opts.demoteType === 'fakeip' ? opts.ruleset : `${opts.ruleset}-${opts.demoteType}`
  const useMrs = !opts.noMrs && opts.demoteType !== 'classical'

  const yamlFilename = `${key}.yaml`
  const yamlContent = serializeRuleProviderYaml(effectiveItems, {
    name: key,
    updated: opts.now,
    total: effectiveItems.length
  })
  await writeFile(path.join(opts.rulesDir, yamlFilename), yamlContent, 'utf8')

  const formats: ('yaml' | 'mrs')[] = ['yaml']
  const files: string[] = [yamlFilename]

  if (useMrs) {
    if (!opts.mihomoBin) {
      throw new Error('缺少 mihomo 可执行文件路径，无法转换 .mrs')
    }
    const mrsFilename = `${key}.mrs`
    await convertToMrs({
      bin: opts.mihomoBin,
      behavior: opts.demoteType === 'ip' ? 'ipcidr' : 'domain',
      items: effectiveItems,
      outputPath: path.join(opts.rulesDir, mrsFilename)
    })
    formats.push('mrs')
    files.push(mrsFilename)
  }

  return {
    ruleset: opts.ruleset,
    ...(opts.profile ? { profile: opts.profile } : {}),
    demoteType: opts.demoteType,
    formats,
    files,
    count: realCount,
    placeholder: isPlaceholder
  }
}

async function emitCompiledBuckets(params: {
  ruleset: string
  profile?: string
  compiled: CompiledResult
  allowedBehaviors: readonly DemoteType[]
  rulesDir: string
  now: string
  mihomoBin?: string
  noMrs: boolean
}): Promise<RulesetManifestEntry[]> {
  const entries: RulesetManifestEntry[] = []
  const itemsByType: Record<DemoteType, string[]> = {
    domain: params.compiled.domains,
    ip: params.compiled.ips,
    classical: params.compiled.classical
  }

  for (const demoteType of params.allowedBehaviors) {
    const entry = await emitBucket({
      ruleset: params.ruleset,
      profile: params.profile,
      demoteType,
      items: itemsByType[demoteType],
      rulesDir: params.rulesDir,
      now: params.now,
      mihomoBin: params.mihomoBin,
      noMrs: params.noMrs
    })
    entries.push(entry)
  }

  return entries
}

async function compilePublicRuleset(params: {
  ruleset: RulesetDef
  failedSources: FailedSource[]
  allowPartial: boolean
}): Promise<CompiledResult | null> {
  const { ruleset, failedSources, allowPartial } = params
  const results: DemotedResult[] = []
  const sources = ruleset.sources ?? []
  const inlineRules = ruleset.rules ?? []

  if (sources.length > 0) {
    const settled = await mapWithConcurrency(sources, FETCH_CONCURRENCY, async (source) => {
      const { content } = await fetchSource(source.urls)
      const { payload } = parsePayloadWithMeta(content, source.format)
      return demoteRules(payload, {
        keepProcessRules: ruleset.keepProcessRules ?? false,
        behavior: source.behavior
      })
    })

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
          urls: source.urls,
          reason
        })
        logger.warn(`[${ruleset.name}] 来源 ${link(source.id, source.urls[0] ?? source.id)} 拉取失败：${reason}`)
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
    return null
  }

  let compiled = compileRuleset(results)
  if (ruleset.exclude && ruleset.exclude.length > 0) {
    const excluded = applyRulesetExclusions(compiled, ruleset.exclude)
    compiled = excluded.result
    const totalRemoved = excluded.removedDomains + excluded.removedIps + excluded.removedClassical
    if (totalRemoved > 0) {
      logger.info(
        `[${ruleset.name}] exclude 已移除 ${excluded.removedDomains} 条域名、${excluded.removedIps} 条 IP、${excluded.removedClassical} 条 classical`
      )
    }
  }

  return compiled
}

function orderBySubtractDependencies(rulesets: readonly RulesetDef[]): RulesetDef[] {
  const byName = new Map(rulesets.map((r) => [r.name, r]))
  const state = new Map<string, 0 | 1 | 2>()
  const ordered: RulesetDef[] = []

  const visit = (ruleset: RulesetDef, stack: string[]) => {
    const st = state.get(ruleset.name) ?? 0
    if (st === 2) return
    if (st === 1) {
      const cycleStart = stack.indexOf(ruleset.name)
      const cycle = [...stack.slice(cycleStart), ruleset.name].join(' -> ')
      throw new Error(`公开规则集 subtract 存在循环依赖：${cycle}`)
    }

    state.set(ruleset.name, 1)
    stack.push(ruleset.name)

    for (const depName of ruleset.subtract ?? []) {
      const dep = byName.get(depName)
      if (!dep) {
        throw new Error(`公开规则集 "${ruleset.name}" 的 subtract 引用了未定义或私有规则集 "${depName}"`)
      }
      visit(dep, stack)
    }

    stack.pop()
    state.set(ruleset.name, 2)
    ordered.push(ruleset)
  }

  for (const r of rulesets) {
    visit(r, [])
  }
  return ordered
}

/** 构建所有公开规则集与各 profile 的自定义规则集 */
export async function buildRules(config: ResolvedConfig, opts: BuildRulesOptions = {}): Promise<RulesetManifest> {
  const noMrs = opts.noMrs ?? false
  const mihomoBin = noMrs
    ? undefined
    : await resolveMihomoBin({
        configuredBin: opts.mihomoBin ?? config.mihomoBin,
        cacheDir: config.mihomoCacheDir,
        version: config.mihomoVersion
      })

  if (noMrs) {
    logger.warn('已启用 --no-mrs：domain/ipcidr 将以 YAML 格式输出（仅限本地调试）')
  } else if (mihomoBin) {
    logger.info(`使用 mihomo 转换 .mrs：${mihomoBin}`)
  }

  await rm(config.rulesDir, { recursive: true, force: true })
  await mkdir(config.rulesDir, { recursive: true })

  const publicRulesets = config.rulesets.filter((r) => !r.private)
  const now = new Date().toISOString()
  const allEntries: RulesetManifestEntry[] = []
  const failedSources: FailedSource[] = []
  const allowPartial = opts.allowPartial ?? false
  const domainSets = new Map<string, string[]>()

  logger.info(`开始构建公开规则集（共 ${publicRulesets.length} 个，已跳过私有规则集）...`)

  const orderedPublicRulesets = orderBySubtractDependencies(publicRulesets)
  const compiledByName = new Map<string, CompiledResult>()

  for (const ruleset of publicRulesets) {
    const compiled = await compilePublicRuleset({
      ruleset,
      failedSources,
      allowPartial
    })
    if (compiled) {
      compiledByName.set(ruleset.name, compiled)
    }
  }

  if (!allowPartial && failedSources.length > 0) {
    const details = failedSources.map((f) => `- [${f.ruleset}] ${f.id} (${f.urls[0] ?? ''}): ${f.reason}`).join('\n')
    throw new Error(
      `检测到 ${failedSources.length} 个上游规则源拉取失败，已中止发布（如需跳过请追加 --allow-partial）：\n${details}`
    )
  }

  for (const ruleset of orderedPublicRulesets) {
    let compiled = compiledByName.get(ruleset.name)
    if (!compiled || !ruleset.subtract || ruleset.subtract.length === 0) continue

    let totalDom = 0
    let totalIp = 0
    let totalClassical = 0
    for (const depName of ruleset.subtract) {
      const depCompiled = compiledByName.get(depName)
      if (!depCompiled) continue
      const sub = subtractCompiledRuleset(compiled, depCompiled)
      compiled = sub.result
      totalDom += sub.removedDomains
      totalIp += sub.removedIps
      totalClassical += sub.removedClassical
    }
    compiledByName.set(ruleset.name, compiled)
    if (totalDom + totalIp + totalClassical > 0) {
      logger.info(
        `[${ruleset.name}] subtract(${ruleset.subtract.join(', ')}) 已扣除 ${totalDom} 条域名、${totalIp} 条 IP、${totalClassical} 条 classical`
      )
    }
  }

  for (const ruleset of publicRulesets) {
    const compiled = compiledByName.get(ruleset.name)
    if (!compiled) continue

    const allowedBehaviors = ruleset.behaviors ?? ['domain', 'ip', 'classical']
    const entries = await emitCompiledBuckets({
      ruleset: ruleset.name,
      compiled,
      allowedBehaviors,
      rulesDir: config.rulesDir,
      now,
      mihomoBin,
      noMrs
    })

    const summary = entries
      .map((e) => `${e.demoteType}:${e.placeholder ? '0(placeholder)' : e.count}[${e.formats.join('+')}]`)
      .join(', ')
    logger.success(`[${ruleset.name}] 已生成 ${entries.length} 个 provider（${summary}）`)

    allEntries.push(...entries)
    if (compiled.domains.length > 0) {
      domainSets.set(ruleset.name, compiled.domains)
    }
  }

  const overlaps = detectDomainOverlaps(domainSets)
  for (const overlap of overlaps) {
    logger.info(
      `[规则诊断] ${overlap.a} 与 ${overlap.b} 存在 ${overlap.count} 处域名重叠（示例：${overlap.samples.join(', ')}）`
    )
  }

  if (config.base && config.profiles.length > 0) {
    logger.info(`开始构建自定义规则集（共 ${config.profiles.length} 个 profile）...`)
    for (const profile of config.profiles) {
      const customItems = collectCustomItems(config.base, profile)
      const directCompiled = compileRuleset([
        demoteRules(customItems.directRules, { keepProcessRules: true, strict: true })
      ])
      const proxyCompiled = compileRuleset([
        demoteRules(customItems.proxyRules, { keepProcessRules: true, strict: true })
      ])

      const conflicts = detectCustomConflicts(profile.name, directCompiled, proxyCompiled)
      if (conflicts.length > 0) {
        throw new Error(`自定义规则存在冲突：\n${conflicts.map((c) => `- ${c}`).join('\n')}`)
      }

      const directEntries = await emitCompiledBuckets({
        ruleset: `custom-${profile.name}-direct`,
        profile: profile.name,
        compiled: directCompiled,
        allowedBehaviors: ['domain', 'ip', 'classical'],
        rulesDir: config.rulesDir,
        now,
        mihomoBin,
        noMrs
      })

      const proxyEntries = await emitCompiledBuckets({
        ruleset: `custom-${profile.name}-proxy`,
        profile: profile.name,
        compiled: proxyCompiled,
        allowedBehaviors: ['domain', 'ip', 'classical'],
        rulesDir: config.rulesDir,
        now,
        mihomoBin,
        noMrs
      })

      const fakeIpItems = collectPublicFakeIpFilter(config.base, profile, publicRulesets)
      const fakeIpEntry = await emitBucket({
        ruleset: `custom-${profile.name}-fakeip`,
        profile: profile.name,
        demoteType: 'fakeip',
        items: fakeIpItems,
        rulesDir: config.rulesDir,
        now,
        mihomoBin,
        noMrs
      })

      allEntries.push(...directEntries, ...proxyEntries, fakeIpEntry)
      logger.success(
        `[custom-${profile.name}] direct(${directCompiled.domains.length}/${directCompiled.ips.length}/${directCompiled.classical.length}) ` +
          `proxy(${proxyCompiled.domains.length}/${proxyCompiled.ips.length}/${proxyCompiled.classical.length}) ` +
          `fakeip(${fakeIpItems.length})`
      )
    }
  }

  const manifest: RulesetManifest = {
    updatedAt: now,
    entries: allEntries
  }

  await writeFile(config.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')

  const totalRules = allEntries.reduce((sum, e) => sum + e.count, 0)
  const totalFiles = allEntries.reduce((sum, e) => sum + e.files.length, 0)
  const displayDir = path.relative(config.root, config.rulesDir) || config.rulesDir
  logger.success(
    `规则集构建完成：共 ${allEntries.length} 组 provider、${totalFiles} 个文件，${totalRules} 条真实规则 -> ${displayDir}/`
  )

  return manifest
}
