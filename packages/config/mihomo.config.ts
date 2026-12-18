import { defineConfig, loadSecrets } from '@mihomo-config/cli'
import { createBase } from '@/base'
import type { PrivateBundle } from '@/overlay'
import { createProfiles } from '@/profiles'
import { createAllRulesets, PUBLIC_RULESETS } from '@/rulesets'
import exampleBundle from '@/secrets.example'

const SECRETS_CONFIG = {
  localFile: 'src/secrets.local.ts',
  encryptedFile: 'src/secrets.local.ts.age',
  exampleFile: 'src/secrets.example.ts',
  recipient: process.env.AGE_RECIPIENT,
  identity: process.env.AGE_SECRET_KEY,
  identityFile: process.env.AGE_KEY_FILE
} as const

export default defineConfig(async ({ command, root, allowExampleSecrets }) => {
  if (command === 'rules') {
    return {
      outDir: 'output',
      rulesets: PUBLIC_RULESETS
    }
  }

  if (command === 'secrets') {
    return {
      secrets: SECRETS_CONFIG
    }
  }

  const bundle = await loadSecrets<PrivateBundle>({
    root,
    example: exampleBundle,
    localFile: SECRETS_CONFIG.localFile,
    encryptedFile: SECRETS_CONFIG.encryptedFile,
    identity: SECRETS_CONFIG.identity,
    identityFile: SECRETS_CONFIG.identityFile,
    allowExample: allowExampleSecrets
  })

  return {
    providerBaseUrl: process.env.PROVIDER_BASE_URL,
    providerInterval: 86400,
    outDir: 'output',
    secrets: SECRETS_CONFIG,
    rulesets: createAllRulesets(bundle.privateRulesets),
    base: createBase(bundle.sharedProxies, bundle.base),
    profiles: createProfiles(bundle.profiles)
  }
})
