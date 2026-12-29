import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { resolveConfig } from '@/config/resolve'
import { createDSL, defineFragment } from '@/dsl'
import {
  getMihomoAssetName,
  PLACEHOLDER_CLASSICAL,
  PLACEHOLDER_DOMAIN,
  PLACEHOLDER_IP,
  resolveMihomoBin
} from '@/pipeline/mrs'
import { buildRules } from '@/pipeline/runner'

const { group } = createDSL({ defaultTestUrl: 'https://example.com/204' })

describe('buildRules placeholders & .mrs invocation', () => {
  const tempDirs: string[] = []

  afterEach(async () => {
    vi.restoreAllMocks()
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()
      if (dir) await rm(dir, { recursive: true, force: true })
    }
  })

  it('maps platform/arch to expected mihomo release asset names', () => {
    expect(getMihomoAssetName('v1.19.36', 'darwin', 'arm64')).toBe('mihomo-darwin-arm64-v1.19.36.gz')
    expect(getMihomoAssetName('v1.19.36', 'darwin', 'x64')).toBe('mihomo-darwin-amd64-compatible-v1.19.36.gz')
    expect(getMihomoAssetName('v1.19.36', 'linux', 'x64')).toBe('mihomo-linux-amd64-compatible-v1.19.36.gz')
    expect(getMihomoAssetName('v1.19.36', 'linux', 'arm64')).toBe('mihomo-linux-arm64-v1.19.36.gz')
    expect(() => getMihomoAssetName('v1.19.36', 'win32', 'x64')).toThrow(/不支持自动下载/)
  })

  it('auto-downloads mihomo into cacheDir, reuses matching cached version, and re-downloads on version change', async () => {
    const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'mhc-bin-cache-'))
    tempDirs.push(cacheDir)

    const fakeScript = Buffer.from(
      '#!/bin/sh\nif [ "$1" = "-v" ]; then echo "Mihomo Meta v1.19.36"; exit 0; fi\nexit 1\n'
    )
    const gzPayload = gzipSync(fakeScript)

    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(new Uint8Array(gzPayload), { status: 200 }))

    const first = await resolveMihomoBin({ cacheDir, version: 'v1.19.36' })
    expect(first).toBe(path.join(cacheDir, 'mihomo'))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect((await readFile(path.join(cacheDir, 'mihomo.version'), 'utf8')).trim()).toBe('v1.19.36')

    const second = await resolveMihomoBin({ cacheDir, version: 'v1.19.36' })
    expect(second).toBe(first)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const third = await resolveMihomoBin({ cacheDir, version: 'v1.19.37' })
    expect(third).toBe(first)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect((await readFile(path.join(cacheDir, 'mihomo.version'), 'utf8')).trim()).toBe('v1.19.37')
  })

  it('auto-downloads when configuredBin is inside cacheDir and not yet present', async () => {
    const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'mhc-bin-inside-'))
    tempDirs.push(cacheDir)

    const fakeScript = Buffer.from(
      '#!/bin/sh\nif [ "$1" = "-v" ]; then echo "Mihomo Meta custom"; exit 0; fi\nexit 1\n'
    )
    const gzPayload = gzipSync(fakeScript)
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(new Uint8Array(gzPayload), { status: 200 }))

    const target = path.join(cacheDir, 'custom-mihomo')
    const resolved = await resolveMihomoBin({ configuredBin: target, cacheDir, version: 'v1.19.36' })
    expect(resolved).toBe(target)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('emits fixed slots with RFC placeholders for empty buckets and valid zstd .mrs output', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'mhc-mrs-test-'))
    tempDirs.push(root)

    const fakeBin = path.join(root, 'fake-mihomo.mjs')
    await writeFile(
      fakeBin,
      `#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'

const args = process.argv.slice(2)
if (args[0] === '-v') {
  console.log('Mihomo Meta fake')
  process.exit(0)
}
if (args[0] === 'convert-ruleset') {
  const input = readFileSync(args[3])
  const header = Buffer.from([0x28, 0xb5, 0x2f, 0xfd, 0x4d, 0x52, 0x53, 0x01])
  writeFileSync(args[4], Buffer.concat([header, input]))
  process.exit(0)
}
process.exit(1)
`,
      'utf8'
    )
    await chmod(fakeBin, 0o755)

    const frag = defineFragment({
      name: 'ports-only',
      rules: ['DST-PORT,22'],
      fakeIpFilter: ['*.lan']
    })

    const resolved = resolveConfig(
      {
        mihomoBin: fakeBin,
        rulesets: [
          {
            name: 'sample',
            behaviors: ['domain', 'ip', 'classical'],
            rules: ['DOMAIN,example.com']
          }
        ],
        base: {
          general: { 'mixed-port': 7890 },
          custom: { direct: [frag] },
          groups: [group.select('Proxy', { proxies: ['DIRECT'] })],
          routes: [
            { custom: 'direct', target: 'DIRECT' },
            { custom: 'proxy', target: 'Proxy' },
            { ruleset: 'sample', target: 'Proxy' },
            { match: 'Proxy' }
          ]
        },
        profiles: [{ name: 'home' }]
      },
      { root }
    )

    const manifest = await buildRules(resolved)
    expect(manifest.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)

    const sampleIp = manifest.entries.find((e) => e.ruleset === 'sample' && e.demoteType === 'ip')
    expect(sampleIp).toMatchObject({
      formats: ['yaml', 'mrs'],
      files: ['sample-ip.yaml', 'sample-ip.mrs'],
      count: 0,
      placeholder: true
    })

    const sampleClassical = manifest.entries.find((e) => e.ruleset === 'sample' && e.demoteType === 'classical')
    expect(sampleClassical).toMatchObject({
      formats: ['yaml'],
      files: ['sample-classical.yaml'],
      count: 0,
      placeholder: true
    })
    const classicalYaml = await readFile(path.join(resolved.rulesDir, 'sample-classical.yaml'), 'utf8')
    expect(classicalYaml).toMatch(/^# UPDATED: \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/m)
    expect(classicalYaml).toContain(PLACEHOLDER_CLASSICAL)

    const ipYaml = await readFile(path.join(resolved.rulesDir, 'sample-ip.yaml'), 'utf8')
    expect(ipYaml).toMatch(/^# UPDATED: \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/m)
    expect(ipYaml).toContain(PLACEHOLDER_IP)

    const ipMrsBytes = await readFile(path.join(resolved.rulesDir, 'sample-ip.mrs'))
    expect(ipMrsBytes.subarray(0, 4)).toEqual(Buffer.from([0x28, 0xb5, 0x2f, 0xfd]))
    expect(ipMrsBytes.toString('utf8')).toContain(PLACEHOLDER_IP)

    const proxyDomainYaml = await readFile(path.join(resolved.rulesDir, 'custom-home-proxy-domain.yaml'), 'utf8')
    expect(proxyDomainYaml).toContain(PLACEHOLDER_DOMAIN)

    const proxyDomainBytes = await readFile(path.join(resolved.rulesDir, 'custom-home-proxy-domain.mrs'))
    expect(proxyDomainBytes.toString('utf8')).toContain(PLACEHOLDER_DOMAIN)

    const fakeIpEntry = manifest.entries.find((e) => e.ruleset === 'custom-home-fakeip')
    expect(fakeIpEntry).toMatchObject({
      profile: 'home',
      demoteType: 'fakeip',
      formats: ['yaml', 'mrs'],
      files: ['custom-home-fakeip.yaml', 'custom-home-fakeip.mrs'],
      count: 1,
      placeholder: false
    })
    const fakeIpYaml = await readFile(path.join(resolved.rulesDir, 'custom-home-fakeip.yaml'), 'utf8')
    expect(fakeIpYaml).toContain('*.lan')
  })

  it('supports domain/ipcidr source behaviors, exclude, and cross-ruleset subtract in buildRules', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'mhc-subtract-test-'))
    tempDirs.push(root)

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/proxy-domains.list')) {
        return new Response('+.google.com\n+.bing.com\n', { status: 200 })
      }
      if (url.endsWith('/cn-domains.list')) {
        return new Response('+.baidu.com\n+.cn.bing.com\ndl.google.com\n+.cloudflare-cn.com\n', { status: 200 })
      }
      if (url.endsWith('/cn-ips.list')) {
        return new Response('203.208.32.0/19\n223.4.0.0/14\n', { status: 200 })
      }
      return new Response('not found', { status: 404 })
    })

    const resolved = resolveConfig(
      {
        rulesets: [
          {
            name: 'proxy',
            behaviors: ['domain', 'ip'],
            sources: [
              {
                id: 'proxy-domains',
                urls: ['https://example.com/proxy-domains.list'],
                format: 'list',
                behavior: 'domain'
              }
            ],
            rules: ['IP-CIDR,203.208.32.0/19']
          },
          {
            name: 'direct',
            behaviors: ['domain', 'ip'],
            sources: [
              { id: 'cn-domains', urls: ['https://example.com/cn-domains.list'], format: 'list', behavior: 'domain' },
              { id: 'cn-ips', urls: ['https://example.com/cn-ips.list'], format: 'list', behavior: 'ipcidr' }
            ],
            subtract: ['proxy'],
            exclude: ['DOMAIN-SUFFIX,cloudflare-cn.com']
          }
        ]
      },
      { root }
    )

    await buildRules(resolved, { noMrs: true })

    const directDomains = await readFile(path.join(resolved.rulesDir, 'direct-domain.yaml'), 'utf8')
    expect(directDomains).toContain('+.baidu.com')
    expect(directDomains).not.toContain('dl.google.com')
    expect(directDomains).not.toContain('cn.bing.com')
    expect(directDomains).not.toContain('cloudflare-cn.com')

    const directIps = await readFile(path.join(resolved.rulesDir, 'direct-ip.yaml'), 'utf8')
    expect(directIps).toContain('223.4.0.0/14')
    expect(directIps).not.toContain('203.208.32.0/19')
  })
})
