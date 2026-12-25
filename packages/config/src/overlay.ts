import type { ProxiesDef, ProxyGroupEntry, RouteEntry, RulesetDef } from '@mihomo-config/cli'

export interface PrivateProfileOverlay {
  proxies?: ProxiesDef
  groups?: readonly ProxyGroupEntry[]
  prependRoutes?: readonly RouteEntry[]
  appendRoutes?: readonly RouteEntry[]
}

export interface PrivateBundle {
  /** 全局共享节点与订阅 */
  sharedProxies: ProxiesDef
  /** External Controller API 鉴权密钥 */
  controllerSecret?: string
  /** 叠加至公共底座的私有策略组或路由 */
  base?: PrivateProfileOverlay
  /** 按 profile 名称叠加的专属节点、策略组与路由 */
  profiles?: Record<string, PrivateProfileOverlay>
  /** 私有规则集 */
  privateRulesets?: readonly RulesetDef[]
}

export function mergeProxies(base?: ProxiesDef, extra?: ProxiesDef): ProxiesDef | undefined {
  if (!base && !extra) return undefined
  const proxies = [...(base?.proxies ?? []), ...(extra?.proxies ?? [])]
  const providers = { ...base?.providers, ...extra?.providers }
  return {
    ...(proxies.length > 0 ? { proxies } : {}),
    ...(Object.keys(providers).length > 0 ? { providers } : {})
  }
}

export function mergeBaseRoutes(
  base: readonly RouteEntry[],
  overlay?: Pick<PrivateProfileOverlay, 'prependRoutes' | 'appendRoutes'>
): RouteEntry[] {
  if (!overlay?.prependRoutes?.length && !overlay?.appendRoutes?.length) return [...base]
  const nonMatch = base.filter((entry) => !('match' in entry))
  const match = base.filter((entry) => 'match' in entry)
  return [...(overlay.prependRoutes ?? []), ...nonMatch, ...(overlay.appendRoutes ?? []), ...match]
}
