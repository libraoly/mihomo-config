import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { decryptAgeText, encryptAgeText, generateAgeKeyPair } from '@/secrets/age'
import { loadSecrets } from '@/secrets/loader'

const tempDirs: string[] = []

async function createTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mhc-secrets-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) await rm(dir, { recursive: true, force: true })
  }
})

describe('age encryption & loadSecrets', () => {
  it('roundtrips UTF-8 plaintext through ASCII-armored age encryption', async () => {
    const { identity, recipient } = await generateAgeKeyPair()
    const plaintext = 'export default { token: "super-secret-值" }\n'
    const armored = await encryptAgeText(plaintext, recipient)

    expect(armored).toContain('-----BEGIN AGE ENCRYPTED FILE-----')
    const decrypted = await decryptAgeText(armored, [identity])
    expect(decrypted).toBe(plaintext)
  })

  it('loads local TypeScript secrets file when present', async () => {
    const dir = await createTempDir()
    const example = { url: 'https://example.com/demo', port: 443 }
    const localPath = path.join(dir, 'secrets.local.ts')
    await writeFile(
      localPath,
      `type Demo = { url: string; port: number }\nexport default ({ url: 'https://real.example.com', port: 8443 } satisfies Demo)\n`,
      'utf8'
    )

    const loaded = await loadSecrets({
      root: dir,
      example,
      localFile: 'secrets.local.ts',
      encryptedFile: 'secrets.local.ts.age'
    })

    expect(loaded).toEqual({ url: 'https://real.example.com', port: 8443 })
  })

  it('decrypts secrets.local.ts.age in memory when local file is absent', async () => {
    const dir = await createTempDir()
    const { identity, recipient } = await generateAgeKeyPair()
    const keyFile = path.join(dir, 'keys.txt')
    await writeFile(keyFile, `${identity}\n`, 'utf8')

    const tsSource = `interface Shape { host: string; port: number }\nconst data = { host: '10.0.0.1', port: 9000 } satisfies Shape\nexport default data\n`
    const armored = await encryptAgeText(tsSource, recipient)
    await writeFile(path.join(dir, 'secrets.local.ts.age'), armored, 'utf8')

    const loaded = await loadSecrets({
      root: dir,
      example: { host: '1.2.3.4', port: 443 },
      localFile: 'secrets.local.ts',
      encryptedFile: 'secrets.local.ts.age',
      identityFile: keyFile
    })

    expect(loaded).toEqual({ host: '10.0.0.1', port: 9000 })
  })

  it('decrypts secrets.local.ts.age in memory with runtime @/ alias imports', async () => {
    const dir = await createTempDir()
    const { identity, recipient } = await generateAgeKeyPair()
    const keyFile = path.join(dir, 'keys.txt')
    await writeFile(keyFile, `${identity}\n`, 'utf8')

    await writeFile(
      path.join(dir, 'tsconfig.json'),
      `{\n  // tsconfig comment\n  "compilerOptions": {\n    "paths": {\n      "@/*": ["./src/*"]\n    }\n  }\n}\n`,
      'utf8'
    )
    await mkdir(path.join(dir, 'src'), { recursive: true })
    await writeFile(
      path.join(dir, 'src', 'helper.ts'),
      `export const buildEndpoint = (host: string, port: number) => \`\${host}:\${port}\`\n`,
      'utf8'
    )

    const tsSource = [
      `import { buildEndpoint } from '@/helper'`,
      `export default { endpoint: buildEndpoint('10.20.30.40', 8443) }`
    ].join('\n')
    const armored = await encryptAgeText(tsSource, recipient)
    await writeFile(path.join(dir, 'src', 'secrets.local.ts.age'), armored, 'utf8')

    const loaded = await loadSecrets({
      root: dir,
      example: { endpoint: '1.2.3.4:443' },
      localFile: 'src/secrets.local.ts',
      encryptedFile: 'src/secrets.local.ts.age',
      identityFile: keyFile
    })

    expect(loaded).toEqual({ endpoint: '10.20.30.40:8443' })
  })

  it('throws by default when secrets are missing and falls back only when allowExample is true', async () => {
    const dir = await createTempDir()
    const example = { url: 'https://example.com/fallback' }

    await expect(
      loadSecrets({
        root: dir,
        example,
        localFile: 'missing.local.ts',
        encryptedFile: 'missing.local.ts.age'
      })
    ).rejects.toThrow()

    const fallback = await loadSecrets({
      root: dir,
      example,
      localFile: 'missing.local.ts',
      encryptedFile: 'missing.local.ts.age',
      allowExample: true
    })
    expect(fallback).toEqual(example)
  })

  it('falls back to example when encrypted file exists without any age identity and allowExample is true', async () => {
    const dir = await createTempDir()
    const { recipient } = await generateAgeKeyPair()
    const armored = await encryptAgeText('export default { ok: false }\n', recipient)
    await writeFile(path.join(dir, 'secrets.local.ts.age'), armored, 'utf8')

    const missingKeyFile = path.join(dir, 'nonexistent-keys.txt')
    await expect(
      loadSecrets({
        root: dir,
        example: { ok: true },
        localFile: 'secrets.local.ts',
        encryptedFile: 'secrets.local.ts.age',
        identityFile: missingKeyFile
      })
    ).rejects.toThrow(/无法读取 age 私钥文件/)

    const fallback = await loadSecrets({
      root: dir,
      example: { ok: true },
      localFile: 'secrets.local.ts',
      encryptedFile: 'secrets.local.ts.age',
      identityFile: missingKeyFile,
      allowExample: true
    })
    expect(fallback).toEqual({ ok: true })
  })

  it('always throws when an encrypted file exists but fails to decrypt even with allowExample', async () => {
    const dir = await createTempDir()
    const { identity } = await generateAgeKeyPair()
    const keyFile = path.join(dir, 'keys.txt')
    await writeFile(keyFile, `${identity}\n`, 'utf8')
    await writeFile(path.join(dir, 'secrets.local.ts.age'), 'not-valid-age-armor', 'utf8')

    await expect(
      loadSecrets({
        root: dir,
        example: { ok: true },
        localFile: 'secrets.local.ts',
        encryptedFile: 'secrets.local.ts.age',
        identityFile: keyFile,
        allowExample: true
      })
    ).rejects.toThrow()
  })
})
