import path from 'node:path'
import { defineConfig, loadEnvFiles, loadSecrets } from '@mihomo-config/cli'
import { createBase } from '@/base'
import type { PrivateBundle } from '@/overlay'
import { createProfiles } from '@/profiles'
import { createAllRulesets, PUBLIC_RULESETS } from '@/rulesets'
import exampleBundle from '@/secrets.example'

function resolveEnvPath(raw: string | undefined, projectRoot: string): string | undefined {
  const trimmed = raw?.trim()
  if (!trimmed) return undefined
  if (trimmed.startsWith('~') || path.isAbsolute(trimmed)) return trimmed
  if (!trimmed.includes('/') && !trimmed.includes('\\') && !trimmed.startsWith('.')) return trimmed
  return path.resolve(projectRoot, trimmed)
}

export default defineConfig(async ({ command, root, allowExampleSecrets }) => {
  const projectRoot = path.resolve(root, '../..')
  loadEnvFiles([
    path.join(projectRoot, '.env'),
    path.join(projectRoot, '.env.local'),
    path.join(root, '.env'),
    path.join(root, '.env.local')
  ])

  const secretsConfig = {
    localFile: 'src/secrets.local.ts',
    encryptedFile: 'src/secrets.local.ts.age',
    exampleFile: 'src/secrets.example.ts',
    recipient: process.env.AGE_RECIPIENT,
    identity: process.env.AGE_SECRET_KEY,
    identityFile: resolveEnvPath(process.env.AGE_KEY_FILE, projectRoot)
  } as const

  const mihomoCacheDir = path.join(projectRoot, '.tmp')
  const mihomoBin = resolveEnvPath(process.env.MIHOMO_BIN, projectRoot)
  const mihomoVersion = process.env.MIHOMO_VERSION

  if (command === 'rules') {
    return {
      outDir: 'output',
      mihomoBin,
      mihomoCacheDir,
      mihomoVersion,
      rulesets: PUBLIC_RULESETS,
      base: createBase(),
      profiles: createProfiles()
    }
  }

  if (command === 'secrets') {
    return {
      secrets: secretsConfig
    }
  }

  const bundle = await loadSecrets<PrivateBundle>({
    root,
    example: exampleBundle,
    localFile: secretsConfig.localFile,
    encryptedFile: secretsConfig.encryptedFile,
    identity: secretsConfig.identity,
    identityFile: secretsConfig.identityFile,
    allowExample: allowExampleSecrets
  })

  return {
    providerBaseUrl: process.env.PROVIDER_BASE_URL,
    providerInterval: 86400,
    customProviderInterval: 21600,
    providerProxy: '选择代理',
    mihomoBin,
    mihomoCacheDir,
    mihomoVersion,
    outDir: 'output',
    secrets: secretsConfig,
    rulesets: createAllRulesets(bundle.privateRulesets),
    base: createBase(bundle.sharedProxies, bundle.base, bundle.controllerSecret),
    profiles: createProfiles(bundle.profiles)
  }
})
