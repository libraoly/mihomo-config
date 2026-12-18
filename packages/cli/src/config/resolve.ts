import path from 'node:path'
import { resolveIdentityFile } from '@/secrets/age'
import type { ResolvedConfig, UserConfig } from '@/types/config'

const DEFAULT_PROVIDER_INTERVAL = 86400
const DEFAULT_OUT_DIR = 'output'
const DEFAULT_LOCAL_SECRETS = 'src/secrets.local.ts'
const DEFAULT_ENCRYPTED_SECRETS = 'src/secrets.local.ts.age'
const DEFAULT_EXAMPLE_SECRETS = 'src/secrets.example.ts'

export interface ResolveConfigOptions {
  /** 配置文件所在根目录 */
  root: string
  /** 配置文件绝对路径 */
  configFile?: string
  /** CLI 传入的输出目录覆盖 */
  outDir?: string
}

/** 将 UserConfig 归一化为 ResolvedConfig */
export function resolveConfig(userConfig: UserConfig, opts: ResolveConfigOptions): ResolvedConfig {
  const root = path.resolve(opts.root)
  const outDir = path.resolve(root, opts.outDir ?? userConfig.outDir ?? DEFAULT_OUT_DIR)
  const rulesDir = path.join(outDir, 'rules')
  const profilesDir = path.join(outDir, 'profiles')
  const manifestPath = path.join(rulesDir, 'manifest.json')

  const providerBaseUrl = userConfig.providerBaseUrl?.trim().replace(/\/+$/, '') || undefined

  return {
    root,
    configFile: opts.configFile,
    outDir,
    rulesDir,
    profilesDir,
    manifestPath,
    secrets: {
      localFile: path.resolve(root, userConfig.secrets?.localFile ?? DEFAULT_LOCAL_SECRETS),
      encryptedFile: path.resolve(root, userConfig.secrets?.encryptedFile ?? DEFAULT_ENCRYPTED_SECRETS),
      exampleFile: path.resolve(root, userConfig.secrets?.exampleFile ?? DEFAULT_EXAMPLE_SECRETS),
      recipient: userConfig.secrets?.recipient,
      identity: userConfig.secrets?.identity,
      identityFile: resolveIdentityFile(userConfig.secrets?.identityFile)
    },
    providerBaseUrl,
    providerInterval: userConfig.providerInterval ?? DEFAULT_PROVIDER_INTERVAL,
    rulesets: userConfig.rulesets ?? [],
    base: userConfig.base,
    profiles: userConfig.profiles ?? []
  }
}
