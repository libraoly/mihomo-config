export { type CompiledProfile, type CompileProfileInput, compileProfile, splitRuleArgs } from '@/builder/compile'
export { type BuildConfigOptions, buildConfigs } from '@/builder/runner'
export { type ValidationIssue, validateMihomoConfig } from '@/builder/validator'
export { loadEnvFiles } from '@/config/env'
export { type LoadConfigOptions, loadConfig } from '@/config/load'
export { type ResolveConfigOptions, resolveConfig } from '@/config/resolve'
export {
  type CommonGroupOptions,
  createDSL,
  defineBase,
  defineConfig,
  defineFragment,
  defineProfile,
  defineProxies,
  defineRuleset,
  type DslPresets,
  type FallbackGroupOptions,
  GROUP_PATCH_SYMBOL,
  type HttpProviderOptions,
  isProxyGroupPatch,
  type LoadBalanceGroupOptions,
  mergeGroups,
  type PatchGroupOptions,
  proxy,
  type ProxyGroupEntry,
  type ProxyGroupPatch,
  type RegionPreset,
  type SelectGroupOptions,
  type UrlTestGroupOptions
} from '@/dsl'
export {
  applyRulesetExclusions,
  type IpRange,
  parseCidrRange,
  rangeToCidrs,
  type SubtractStats,
  subtractCidrs,
  subtractCompiledRuleset,
  subtractDomains
} from '@/pipeline/filter'
export {
  DEFAULT_MIHOMO_VERSION,
  type DownloadMihomoBinOptions,
  downloadMihomoBin,
  getMihomoAssetName,
  getMihomoDownloadUrl,
  type ResolveMihomoBinOptions,
  resolveMihomoBin
} from '@/pipeline/mrs'
export { type BuildRulesOptions, buildRules } from '@/pipeline/runner'
export {
  decryptAgeText,
  deriveRecipient,
  encryptAgeText,
  generateAgeKeyPair,
  loadAgeIdentities,
  type LoadAgeIdentitiesOptions,
  parseIdentitiesFromText,
  resolveIdentityFile
} from '@/secrets/age'
export {
  getSecretsStatus,
  initSecrets,
  type KeygenOptions,
  keygenSecrets,
  type LoadSecretsOptions,
  loadSecrets,
  lockSecrets,
  type SecretsStatus,
  unlockSecrets
} from '@/secrets/loader'
export type {
  BaseConfigDef,
  CommandKind,
  ConfigEnv,
  CustomConfigDef,
  CustomFragmentDef,
  CustomRuleItem,
  ManifestDemoteType,
  ProfileDef,
  ProxiesDef,
  ResolvedConfig,
  ResolvedSecretsConfig,
  RouteEntry,
  RulesetDef,
  RulesetManifest,
  RulesetManifestEntry,
  SecretsConfig,
  UpstreamSource,
  UserConfig,
  UserConfigExport,
  UserConfigFn
} from '@/types/config'
export type {
  Alpn,
  DemoteType,
  DnsConfig,
  HttpProxy,
  Hysteria2Proxy,
  MihomoConfig,
  ProxyGroup,
  ProxyNode,
  ProxyProvider,
  RuleProvider,
  RuleType,
  ShadowsocksProxy,
  SnifferConfig,
  Socks5Proxy,
  TrojanProxy,
  TuicProxy,
  TunConfig,
  VlessProxy,
  VmessProxy,
  WireguardProxy
} from '@/types/mihomo'
