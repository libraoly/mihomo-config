import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import YAML from 'yaml'
import { compileProfile } from '@/builder/compile'
import { validateMihomoConfig } from '@/builder/validator'
import { logger } from '@/core/logger'
import type { ResolvedConfig, RulesetManifest } from '@/types/config'

async function readManifestIfExists(manifestPath: string): Promise<RulesetManifest | null> {
  try {
    const raw = await readFile(manifestPath, 'utf8')
    return JSON.parse(raw) as RulesetManifest
  } catch (err) {
    if ((err as NodeJS.ErrnoException | null)?.code === 'ENOENT') {
      return null
    }
    const msg = err instanceof Error ? err.message : String(err)
    throw new Error(`读取规则集清单 ${manifestPath} 失败：${msg}`)
  }
}

export interface BuildConfigOptions {
  profile?: string
}

/** 构建 Profile 的 mihomo 配置 YAML */
export async function buildConfigs(resolved: ResolvedConfig, opts: BuildConfigOptions = {}): Promise<void> {
  if (!resolved.base) {
    throw new Error('缺少 base 配置，无法构建环境配置文件')
  }

  await mkdir(resolved.profilesDir, { recursive: true })

  const manifest = await readManifestIfExists(resolved.manifestPath)
  const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 19)

  const targetProfiles = opts.profile
    ? resolved.profiles.filter((p) => p.name === opts.profile)
    : [...resolved.profiles]

  if (targetProfiles.length === 0) {
    const available = resolved.profiles.map((p) => p.name).join(', ')
    throw new Error(`未找到 profile "${opts.profile}"，可用环境：${available}`)
  }

  for (const profile of targetProfiles) {
    const compiled = compileProfile({
      profile,
      resolved,
      manifest,
      timestamp
    })

    for (const warning of compiled.warnings) {
      logger.warn(warning)
    }

    const issues = validateMihomoConfig(profile.name, compiled.config)
    for (const issue of issues) {
      if (issue.level === 'error') {
        logger.error(issue.message)
      } else {
        logger.warn(issue.message)
      }
    }
    if (issues.some((i) => i.level === 'error')) {
      throw new Error(`[${profile.name}] 配置引用校验未通过，请修复上述错误`)
    }

    if (compiled.localRuleFiles.length > 0) {
      const localRulesDir = path.join(resolved.profilesDir, 'rule-providers', profile.name)
      await mkdir(localRulesDir, { recursive: true })
      for (const file of compiled.localRuleFiles) {
        await writeFile(path.join(localRulesDir, file.filename), file.content, 'utf8')
      }
    }

    const outPath = path.join(resolved.profilesDir, `${profile.name}.yaml`)
    const providerCount = Object.keys(compiled.config['rule-providers'] ?? {}).length
    const ruleCount = compiled.config.rules?.length ?? 0
    const proxyCount = compiled.config.proxies?.length ?? 0
    const groupCount = compiled.config['proxy-groups']?.length ?? 0

    const header = `# PROFILE: ${profile.name}\n# UPDATED: ${timestamp}\n# RULE-PROVIDERS: ${providerCount}\n# RULES: ${ruleCount}\n\n`
    await writeFile(outPath, header + YAML.stringify(compiled.config), 'utf8')

    const displayPath = path.relative(resolved.root, outPath) || outPath
    logger.success(
      `[${profile.name}] 生成完成 -> ${displayPath}（${proxyCount} 个节点，${groupCount} 个策略组，${providerCount} 个 rule-provider，${ruleCount} 条规则）`
    )
  }
}
