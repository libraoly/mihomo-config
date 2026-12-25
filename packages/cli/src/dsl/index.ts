export {
  type CommonGroupOptions,
  createDSL,
  type DslPresets,
  type FallbackGroupOptions,
  GROUP_PATCH_SYMBOL,
  type HttpProviderOptions,
  isProxyGroupPatch,
  type LoadBalanceGroupOptions,
  mergeGroups,
  type PatchGroupOptions,
  type ProxyGroupEntry,
  type ProxyGroupPatch,
  type RegionPreset,
  type SelectGroupOptions,
  type UrlTestGroupOptions
} from '@/dsl/create'
export { defineBase, defineConfig, defineFragment, defineProfile, defineProxies, defineRuleset } from '@/dsl/define'
export { proxy } from '@/dsl/proxy'
