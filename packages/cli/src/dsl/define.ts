import type {
  BaseConfigDef,
  CustomFragmentDef,
  ProfileDef,
  ProxiesDef,
  RulesetDef,
  UserConfig,
  UserConfigExport,
  UserConfigFn
} from '@/types/config'

/**
 * 声明独立规则集
 */
export function defineRuleset<const Name extends string>(def: RulesetDef<Name>): RulesetDef<Name> {
  return def
}

/**
 * 声明可复用的自定义规则片段
 */
export function defineFragment<const Name extends string>(def: CustomFragmentDef<Name>): CustomFragmentDef<Name> {
  return def
}

/**
 * 声明代理节点与代理集
 */
export function defineProxies<const T extends ProxiesDef>(def: T): T {
  return def
}

/**
 * 声明公共配置底座
 */
export function defineBase(def: BaseConfigDef): BaseConfigDef {
  return def
}

/**
 * 声明单个环境 Profile
 */
export function defineProfile<const Name extends string>(def: ProfileDef<Name>): ProfileDef<Name> {
  return def
}

/**
 * 声明顶层 mihomo-config 配置
 */
export function defineConfig(config: UserConfig): UserConfig
export function defineConfig(config: Promise<UserConfig>): Promise<UserConfig>
export function defineConfig(config: UserConfigFn): UserConfigFn
export function defineConfig(config: UserConfigExport): UserConfigExport
export function defineConfig(config: UserConfigExport): UserConfigExport {
  return config
}
