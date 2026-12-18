import type { ProxyGroupEntry } from '@/dsl/create'
import type {
  DemoteType,
  DnsConfig,
  MihomoConfig,
  ProxyGroup,
  ProxyNode,
  ProxyProvider,
  SnifferConfig,
  TunConfig
} from '@/types/mihomo'

export type CommandKind = 'rules' | 'config' | 'all' | 'secrets'

export interface ConfigEnv {
  command: CommandKind
  root: string
  profile?: string
  allowExampleSecrets: boolean
}

export interface UpstreamSource {
  id: string
  url: string
  format?: 'yaml' | 'list'
}

export interface RulesetDef<Name extends string = string> {
  name: Name
  description?: string
  /** 是否为私有规则集 */
  private?: boolean
  sources?: readonly UpstreamSource[]
  rules?: readonly string[]
  behaviors?: readonly DemoteType[]
  fakeIpFilter?: readonly string[]
  skipSniff?: readonly string[]
  tunExclude?: readonly string[]
  keepProcessRules?: boolean
}

export interface ProxiesDef {
  proxies?: readonly ProxyNode[]
  providers?: Record<string, ProxyProvider>
}

export type RouteEntry<RulesetName extends string = string, Target extends string = string> =
  | {
      ruleset: RulesetName | (string & {})
      target: Target | (string & {})
      mode?: 'inline' | 'file'
    }
  | {
      rule: string
      target: Target | (string & {})
    }
  | {
      match: Target | (string & {})
    }

export interface BaseConfigDef {
  general: Omit<
    MihomoConfig,
    'dns' | 'sniffer' | 'tun' | 'proxies' | 'proxy-providers' | 'proxy-groups' | 'rule-providers' | 'rules'
  >
  tun?: TunConfig
  dns?: DnsConfig
  sniffer?: SnifferConfig
  proxies?: ProxiesDef
  groups: readonly ProxyGroup[]
  routes: readonly RouteEntry[]
}

export interface ProfileDef<Name extends string = string> {
  name: Name
  description?: string
  general?: Partial<BaseConfigDef['general']>
  tun?: Partial<TunConfig>
  dns?: Partial<DnsConfig>
  sniffer?: Partial<SnifferConfig>
  proxies?: ProxiesDef
  groups?: readonly ProxyGroupEntry[]
  prependRoutes?: readonly RouteEntry[]
  appendRoutes?: readonly RouteEntry[]
  excludeRulesets?: readonly string[]
}

export interface SecretsConfig {
  /** 明文密钥模块路径 */
  localFile?: string
  /** age 加密归档路径 */
  encryptedFile?: string
  /** 示例密钥模块路径 */
  exampleFile?: string
  /** age 公钥 */
  recipient?: string
  /** age 私钥内容 */
  identity?: string
  /** age 私钥文件路径 */
  identityFile?: string
}

export interface ResolvedSecretsConfig {
  localFile: string
  encryptedFile: string
  exampleFile: string
  recipient?: string
  identity?: string
  identityFile: string
}

/** mihomo.config.ts 配置结构 */
export interface UserConfig {
  /** 输出目录 */
  outDir?: string
  /** 公开 rule-provider 远程基地址 */
  providerBaseUrl?: string
  /** rule-provider 更新间隔 */
  providerInterval?: number
  /** 纯 TypeScript 密钥管理配置 */
  secrets?: SecretsConfig
  rulesets?: readonly RulesetDef[]
  base?: BaseConfigDef
  profiles?: readonly ProfileDef[]
}

export type UserConfigFn = (env: ConfigEnv) => UserConfig | Promise<UserConfig>
export type UserConfigExport = UserConfig | Promise<UserConfig> | UserConfigFn

/** 归一化后的完整配置 */
export interface ResolvedConfig {
  root: string
  configFile?: string
  outDir: string
  rulesDir: string
  profilesDir: string
  manifestPath: string
  secrets: ResolvedSecretsConfig
  providerBaseUrl?: string
  providerInterval: number
  rulesets: readonly RulesetDef[]
  base?: BaseConfigDef
  profiles: readonly ProfileDef[]
}

export interface RulesetManifestEntry {
  ruleset: string
  demoteType: DemoteType
  filename: string
  count: number
}

export interface RulesetManifest {
  updatedAt: string
  entries: RulesetManifestEntry[]
}
