import { access } from 'node:fs/promises'
import path from 'node:path'
import { createJiti } from 'jiti'
import { resolveConfig } from '@/config/resolve'
import type { CommandKind, ConfigEnv, ResolvedConfig, UserConfig, UserConfigExport } from '@/types/config'

const DEFAULT_CONFIG_FILES = ['mihomo.config.ts', 'mihomo.config.mts', 'mihomo.config.js', 'mihomo.config.mjs'] as const

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath)
    return true
  } catch {
    return false
  }
}

export async function findDefaultConfigFile(cwd: string): Promise<string | undefined> {
  for (const filename of DEFAULT_CONFIG_FILES) {
    const candidate = path.join(cwd, filename)
    if (await fileExists(candidate)) return candidate
  }
  return undefined
}

function validateUserConfigForCommand(config: UserConfig, command: CommandKind, configPath: string): void {
  if (!config || typeof config !== 'object') {
    throw new Error(`配置文件 ${configPath} 必须默认导出由 defineConfig(...) 返回的合法配置对象`)
  }

  if (command === 'secrets') return

  if (!Array.isArray(config.rulesets)) {
    throw new Error(`配置文件 ${configPath} 缺少 rulesets 数组`)
  }

  if (command === 'rules') return

  if (!config.base || !Array.isArray(config.profiles)) {
    throw new Error(`配置文件 ${configPath} 缺少 base 或 profiles 配置`)
  }
}

export interface LoadConfigOptions {
  /** 显式指定的配置文件路径 */
  configFile?: string
  /** 查找配置文件的基准目录 */
  cwd?: string
  /** CLI 命令环境 */
  command?: CommandKind
  /** 当前构建的 profile 名称 */
  profile?: string
  /** 缺失密钥模块时是否允许降级使用 example */
  allowExampleSecrets?: boolean
  /** 覆盖输出目录 */
  outDir?: string
}

/**
 * 运行时动态查找、加载并归一化 mihomo.config.{ts,mts,js,mjs}
 */
export async function loadConfig(opts: LoadConfigOptions = {}): Promise<ResolvedConfig> {
  const cwd = opts.cwd ?? process.cwd()
  let resolvedFile: string | undefined

  if (opts.configFile) {
    const candidate = path.resolve(cwd, opts.configFile)
    if (!(await fileExists(candidate))) {
      throw new Error(`未找到指定的配置文件：${opts.configFile}`)
    }
    resolvedFile = candidate
  } else {
    resolvedFile = await findDefaultConfigFile(cwd)
  }

  if (!resolvedFile) {
    throw new Error(`在 ${cwd} 下未找到配置文件：${DEFAULT_CONFIG_FILES.join(' / ')}`)
  }

  const root = path.dirname(resolvedFile)
  const jiti = createJiti(resolvedFile, {
    tsconfigPaths: true,
    interopDefault: true,
    moduleCache: false
  })

  const command: CommandKind = opts.command ?? 'all'
  const exported = await jiti.import<UserConfigExport>(resolvedFile, { default: true })
  const env: ConfigEnv = {
    command,
    root,
    profile: opts.profile,
    allowExampleSecrets: opts.allowExampleSecrets ?? false
  }

  const userConfig: UserConfig = typeof exported === 'function' ? await exported(env) : exported
  validateUserConfigForCommand(userConfig, command, resolvedFile)

  return resolveConfig(userConfig, {
    root,
    configFile: resolvedFile,
    outDir: opts.outDir
  })
}
