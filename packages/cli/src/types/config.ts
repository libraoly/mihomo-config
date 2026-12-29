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
  urls: readonly string[]
  format?: 'yaml' | 'list'
  /** 上游文件格式语义：classical（默认 Clash 规则）、domain（纯 DomainSet）或 ipcidr（纯 CIDR） */
  behavior?: 'classical' | 'domain' | 'ipcidr'
}

export interface CustomFragmentDef<Name extends string = string> {
  name: Name
  description?: string
  rules: readonly string[]
  fakeIpFilter?: readonly string[]
  skipSniff?: readonly string[]
  tunExclude?: readonly string[]
}

export type CustomRuleItem = CustomFragmentDef | string

export interface CustomConfigDef {
  direct?: readonly CustomRuleItem[]
  proxy?: readonly CustomRuleItem[]
  directTarget?: string
  proxyTarget?: string
}

export interface RulesetDef<Name extends string = string> {
  name: Name
  description?: string
  /** 是否为私有规则集 */
  private?: boolean
  sources?: readonly UpstreamSource[]
  rules?: readonly string[]
  /** 从该规则集编译结果中显式排除的规则、DomainSet 条目或 CIDR */
  exclude?: readonly string[]
  /** 从该规则集中扣除的更高优先级公开规则集名称（消除域名与 IP CIDR 重叠） */
  subtract?: readonly string[]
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
      behaviors?: readonly DemoteType[]
      mode?: 'inline' | 'file'
    }
  | {
      custom: 'direct' | 'proxy'
      target?: Target | (string & {})
      behaviors?: readonly DemoteType[]
    }
  | {
      rule: string
      target: Target | (string & {})
      noResolve?: boolean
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
  custom?: CustomConfigDef
  blockQuic?: boolean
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
  custom?: CustomConfigDef
  blockQuic?: boolean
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
  /** 自定义 rule-provider 更新间隔 */
  customProviderInterval?: number
  /** HTTP rule-provider 拉取代理组 */
  providerProxy?: string
  /** mihomo 可执行文件路径 */
  mihomoBin?: string
  /** mihomo 自动下载与缓存目录 */
  mihomoCacheDir?: string
  /** 自动下载的 mihomo 版本号 */
  mihomoVersion?: string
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
  customProviderInterval: number
  providerProxy?: string
  mihomoBin?: string
  mihomoCacheDir?: string
  mihomoVersion: string
  rulesets: readonly RulesetDef[]
  base?: BaseConfigDef
  profiles: readonly ProfileDef[]
}

export type ManifestDemoteType = DemoteType | 'fakeip'

export interface RulesetManifestEntry {
  ruleset: string
  profile?: string
  demoteType: ManifestDemoteType
  formats: ('yaml' | 'mrs')[]
  files: string[]
  count: number
  placeholder: boolean
}

export interface RulesetManifest {
  updatedAt: string
  entries: RulesetManifestEntry[]
}
