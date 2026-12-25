import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { loadEnvFiles } from '@/config/env'

describe('loadEnvFiles', () => {
  const tempDirs: string[] = []

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()
      if (dir) await rm(dir, { recursive: true, force: true })
    }
  })

  it('loads .env files in priority order without overwriting existing shell env vars', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'mhc-env-test-'))
    tempDirs.push(dir)

    const baseEnv = path.join(dir, '.env')
    const localEnv = path.join(dir, '.env.local')
    const missingEnv = path.join(dir, '.env.missing')

    await writeFile(
      baseEnv,
      '# comment\nPROVIDER_BASE_URL=https://base.example.com/rules\nMIHOMO_VERSION="v1.19.0"\nSHELL_ONLY=from-dotenv\n',
      'utf8'
    )
    await writeFile(localEnv, 'MIHOMO_VERSION=v1.19.36\nMIHOMO_BIN=.tmp/mihomo\n', 'utf8')

    const targetEnv: Record<string, string | undefined> = {
      SHELL_ONLY: 'from-shell'
    }

    const loaded = loadEnvFiles([baseEnv, localEnv, missingEnv, baseEnv], targetEnv)

    expect(loaded).toEqual([path.resolve(baseEnv), path.resolve(localEnv)])
    expect(targetEnv.SHELL_ONLY).toBe('from-shell')
    expect(targetEnv.PROVIDER_BASE_URL).toBe('https://base.example.com/rules')
    expect(targetEnv.MIHOMO_VERSION).toBe('v1.19.36')
    expect(targetEnv.MIHOMO_BIN).toBe('.tmp/mihomo')
  })
})
