import { proxy } from '@/dsl/proxy'
import type { ProxyGroup, ProxyProvider } from '@/types/mihomo'

export const GROUP_PATCH_SYMBOL = Symbol.for('mihomo-config.groupPatch')

export interface ProxyGroupPatch {
  readonly [GROUP_PATCH_SYMBOL]: true
  readonly name: string
  readonly fields: Partial<Record<Exclude<keyof ProxyGroup, 'name' | 'type'>, unknown>>
}

export type ProxyGroupEntry = ProxyGroup | ProxyGroupPatch

export function isProxyGroupPatch(entry: ProxyGroupEntry): entry is ProxyGroupPatch {
  return typeof entry === 'object' && entry !== null && GROUP_PATCH_SYMBOL in entry
}

export interface RegionPreset {
  icon?: string
  filter: string | RegExp
  exclude?: string | RegExp
  interval?: number
  tolerance?: number
}

export interface DslPresets<Regions extends Record<string, RegionPreset> = Record<string, RegionPreset>> {
  defaultTestUrl?: string
  iconBaseUrl?: string
  regions?: Regions
}

export interface CommonGroupOptions {
  proxies?: readonly string[]
  use?: readonly string[]
  includeAll?: boolean
  includeAllProxies?: boolean
  includeAllProviders?: boolean
  filter?: string | RegExp
  exclude?: string | RegExp
  excludeType?: string
  icon?: string
  hidden?: boolean
}

export interface SelectGroupOptions extends CommonGroupOptions {
  default?: string
}

export interface UrlTestGroupOptions extends CommonGroupOptions {
  url?: string
  interval?: number
  tolerance?: number
  timeout?: number
  lazy?: boolean
}

export interface FallbackGroupOptions extends CommonGroupOptions {
  url?: string
  interval?: number
  timeout?: number
  lazy?: boolean
}

export interface LoadBalanceGroupOptions extends CommonGroupOptions {
  url?: string
  interval?: number
  timeout?: number
  lazy?: boolean
  strategy?: 'consistent-hashing' | 'round-robin' | 'sticky-sessions'
}

export interface PatchGroupOptions {
  proxies?: readonly string[]
  use?: readonly string[]
  includeAll?: boolean
  includeAllProxies?: boolean
  includeAllProviders?: boolean
  filter?: string | RegExp | null
  exclude?: string | RegExp | null
  excludeType?: string | null
  icon?: string | null
  hidden?: boolean
  default?: string | null
  url?: string
  interval?: number
  tolerance?: number
  timeout?: number
  lazy?: boolean
  strategy?: 'consistent-hashing' | 'round-robin' | 'sticky-sessions'
}

export interface HttpProviderOptions {
  interval?: number
  path?: string
  proxy?: string
  header?: Record<string, string | string[]>
  filter?: string | RegExp
  exclude?: string | RegExp
  healthCheckUrl?: string
  healthCheckInterval?: number
}

function resolveIcon(icon: string | undefined, iconBaseUrl: string | undefined): string | undefined {
  if (!icon) return undefined
  if (icon.startsWith('http://') || icon.startsWith('https://')) return icon
  if (!iconBaseUrl) {
    throw new Error(
      `简写 icon "${icon}" 需要在 createDSL({ iconBaseUrl }) 中配置图标基地址，或直接传入完整 http(s) URL`
    )
  }
  const base = iconBaseUrl.replace(/\/+$/, '')
  const filename = /\.[a-z0-9]+$/i.test(icon) ? icon : `${icon}.png`
  return `${base}/${filename}`
}

function resolveRegex(pattern?: string | RegExp): string | undefined {
  if (!pattern) return undefined
  if (typeof pattern === 'string') return pattern
  const flags = pattern.flags.includes('i') ? '(?i)' : ''
  return `${flags}${pattern.source}`
}

function normalizeHeader(header?: Record<string, string | string[]>): Record<string, string[]> | undefined {
  if (!header) return undefined
  const entries = Object.entries(header)
  if (entries.length === 0) return undefined
  const normalized: Record<string, string[]> = {}
  for (const [key, value] of entries) {
    normalized[key] = typeof value === 'string' ? [value] : [...value]
  }
  return normalized
}

function resolveTestUrl(url: string | undefined, defaultTestUrl: string | undefined, context: string): string {
  const resolved = url ?? defaultTestUrl
  if (!resolved) {
    throw new Error(`${context} 缺少测速 URL：请显式传入，或在 createDSL({ defaultTestUrl }) 中配置`)
  }
  return resolved
}

function buildBaseGroup(
  name: string,
  type: ProxyGroup['type'],
  opts: CommonGroupOptions,
  iconBaseUrl: string | undefined
): ProxyGroup {
  const result: ProxyGroup = { name, type }
  const icon = resolveIcon(opts.icon, iconBaseUrl)
  if (icon) result.icon = icon
  if (opts.proxies && opts.proxies.length > 0) result.proxies = [...opts.proxies]
  if (opts.use && opts.use.length > 0) result.use = [...opts.use]
  if (opts.includeAll) result['include-all'] = true
  if (opts.includeAllProxies) result['include-all-proxies'] = true
  if (opts.includeAllProviders) result['include-all-providers'] = true
  const filter = resolveRegex(opts.filter)
  if (filter) result.filter = filter
  const exclude = resolveRegex(opts.exclude)
  if (exclude) result['exclude-filter'] = exclude
  if (opts.excludeType) result['exclude-type'] = opts.excludeType
  if (opts.hidden !== undefined) result.hidden = opts.hidden
  return result
}

function hasExplicitSource(opts: CommonGroupOptions): boolean {
  return Boolean(
    opts.includeAll ||
    opts.includeAllProxies ||
    opts.includeAllProviders ||
    (opts.use && opts.use.length > 0) ||
    (opts.proxies && opts.proxies.length > 0)
  )
}

const INCLUDE_ALL_KEYS = new Set(['include-all', 'include-all-proxies', 'include-all-providers'])

/**
 * 合并策略组列表：完整 ProxyGroup 按 name 替换或追加，ProxyGroupPatch 仅更新显式传入的字段
 */
export function mergeGroups(
  base: readonly ProxyGroup[],
  extra?: readonly ProxyGroupEntry[],
  context?: string
): ProxyGroup[] {
  const result = base.map((item) => ({ ...item }))
  if (!extra || extra.length === 0) return result

  const indexByName = new Map(result.map((item, idx) => [item.name, idx]))
  const prefix = context ? `[${context}] ` : ''

  for (const entry of extra) {
    if (isProxyGroupPatch(entry)) {
      const existingIdx = indexByName.get(entry.name)
      const existing = existingIdx !== undefined ? result[existingIdx] : undefined
      if (existingIdx === undefined || !existing) {
        throw new Error(`${prefix}策略组补丁 "${entry.name}" 找不到同名基础策略组`)
      }

      const target: Record<string, unknown> = { ...existing }
      for (const [key, value] of Object.entries(entry.fields)) {
        if (
          value === null ||
          (Array.isArray(value) && value.length === 0) ||
          (INCLUDE_ALL_KEYS.has(key) && value === false)
        ) {
          delete target[key]
        } else {
          target[key] = Array.isArray(value) ? [...value] : value
        }
      }
      result[existingIdx] = target as unknown as ProxyGroup
    } else {
      const existingIdx = indexByName.get(entry.name)
      if (existingIdx !== undefined) {
        result[existingIdx] = { ...entry }
      } else {
        indexByName.set(entry.name, result.length)
        result.push({ ...entry })
      }
    }
  }

  return result
}

/**
 * 创建绑定预设的 DSL 工具集
 */
export function createDSL<const Regions extends Record<string, RegionPreset> = Record<string, RegionPreset>>(
  presets: DslPresets<Regions> = {}
) {
  const defaultTestUrl = presets.defaultTestUrl
  const iconBaseUrl = presets.iconBaseUrl
  const regions = presets.regions

  const group = {
    select(name: string, opts: SelectGroupOptions = {}): ProxyGroup {
      const base = buildBaseGroup(name, 'select', opts, iconBaseUrl)
      if (opts.default) base.default = opts.default
      return base
    },

    urlTest(name: string, opts: UrlTestGroupOptions = {}): ProxyGroup {
      return {
        ...buildBaseGroup(name, 'url-test', opts, iconBaseUrl),
        url: resolveTestUrl(opts.url, defaultTestUrl, `urlTest("${name}")`),
        interval: opts.interval ?? 300,
        tolerance: opts.tolerance ?? 50,
        lazy: opts.lazy ?? true,
        timeout: opts.timeout ?? 5000
      }
    },

    fallback(name: string, opts: FallbackGroupOptions = {}): ProxyGroup {
      return {
        ...buildBaseGroup(name, 'fallback', opts, iconBaseUrl),
        url: resolveTestUrl(opts.url, defaultTestUrl, `fallback("${name}")`),
        interval: opts.interval ?? 300,
        lazy: opts.lazy ?? true,
        timeout: opts.timeout ?? 5000
      }
    },

    loadBalance(name: string, opts: LoadBalanceGroupOptions = {}): ProxyGroup {
      return {
        ...buildBaseGroup(name, 'load-balance', opts, iconBaseUrl),
        strategy: opts.strategy ?? 'consistent-hashing',
        url: resolveTestUrl(opts.url, defaultTestUrl, `loadBalance("${name}")`),
        interval: opts.interval ?? 300,
        lazy: opts.lazy ?? true,
        timeout: opts.timeout ?? 5000
      }
    },

    region<K extends keyof Regions & string>(name: string, code: K, opts: UrlTestGroupOptions = {}): ProxyGroup {
      const preset = regions?.[code]
      if (!preset) {
        throw new Error(`未在 createDSL({ regions }) 中找到地区预设 "${code}"`)
      }
      return group.urlTest(name, {
        ...(hasExplicitSource(opts) ? {} : { includeAll: true }),
        icon: preset.icon,
        filter: preset.filter,
        ...(preset.exclude !== undefined ? { exclude: preset.exclude } : {}),
        interval: preset.interval ?? 600,
        tolerance: preset.tolerance ?? 50,
        ...opts
      })
    },

    patch(name: string, opts: PatchGroupOptions): ProxyGroupPatch {
      const fields: ProxyGroupPatch['fields'] = {}
      if (opts.proxies !== undefined) fields.proxies = [...opts.proxies]
      if (opts.use !== undefined) fields.use = [...opts.use]
      if (opts.includeAll !== undefined) fields['include-all'] = opts.includeAll
      if (opts.includeAllProxies !== undefined) fields['include-all-proxies'] = opts.includeAllProxies
      if (opts.includeAllProviders !== undefined) fields['include-all-providers'] = opts.includeAllProviders
      if (opts.filter !== undefined) fields.filter = opts.filter === null ? null : resolveRegex(opts.filter)
      if (opts.exclude !== undefined)
        fields['exclude-filter'] = opts.exclude === null ? null : resolveRegex(opts.exclude)
      if (opts.excludeType !== undefined) fields['exclude-type'] = opts.excludeType
      if (opts.icon !== undefined) fields.icon = opts.icon === null ? null : resolveIcon(opts.icon, iconBaseUrl)
      if (opts.hidden !== undefined) fields.hidden = opts.hidden
      if (opts.default !== undefined) fields.default = opts.default
      if (opts.url !== undefined) fields.url = opts.url
      if (opts.interval !== undefined) fields.interval = opts.interval
      if (opts.tolerance !== undefined) fields.tolerance = opts.tolerance
      if (opts.timeout !== undefined) fields.timeout = opts.timeout
      if (opts.lazy !== undefined) fields.lazy = opts.lazy
      if (opts.strategy !== undefined) fields.strategy = opts.strategy
      return {
        [GROUP_PATCH_SYMBOL]: true,
        name,
        fields
      }
    }
  }

  const provider = {
    http(name: string, url: string, opts: HttpProviderOptions = {}): ProxyProvider {
      const result: ProxyProvider = {
        type: 'http',
        url,
        interval: opts.interval ?? 3600,
        path: opts.path ?? `./proxy-providers/${name.toLowerCase()}.yaml`,
        proxy: opts.proxy ?? 'DIRECT',
        'health-check': {
          enable: true,
          url: resolveTestUrl(opts.healthCheckUrl, defaultTestUrl, `provider.http("${name}")`),
          interval: opts.healthCheckInterval ?? 300
        }
      }
      const header = normalizeHeader(opts.header)
      if (header) result.header = header
      const filter = resolveRegex(opts.filter)
      if (filter) result.filter = filter
      const exclude = resolveRegex(opts.exclude)
      if (exclude) result['exclude-filter'] = exclude
      return result
    }
  }

  return { group, provider, proxy }
}
