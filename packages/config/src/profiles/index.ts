import type { ProfileDef } from '@mihomo-config/cli'
import { mergeProxies, type PrivateProfileOverlay } from '@/overlay'
import { home } from '@/profiles/home'
import { work } from '@/profiles/work'

export { home, work }

function applyOverlay(profile: ProfileDef, overlay?: PrivateProfileOverlay): ProfileDef {
  if (!overlay) return profile

  const proxies = mergeProxies(profile.proxies, overlay.proxies)
  const groups = [...(profile.groups ?? []), ...(overlay.groups ?? [])]
  const prependRoutes = [...(profile.prependRoutes ?? []), ...(overlay.prependRoutes ?? [])]
  const appendRoutes = [...(profile.appendRoutes ?? []), ...(overlay.appendRoutes ?? [])]

  return {
    ...profile,
    ...(proxies ? { proxies } : {}),
    ...(groups.length > 0 ? { groups } : {}),
    ...(prependRoutes.length > 0 ? { prependRoutes } : {}),
    ...(appendRoutes.length > 0 ? { appendRoutes } : {})
  }
}

export function createProfiles(overlays?: Record<string, PrivateProfileOverlay>) {
  return [applyOverlay(home, overlays?.home), applyOverlay(work, overlays?.work)] as const
}
