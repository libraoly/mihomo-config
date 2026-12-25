import { execFile } from 'node:child_process'
import { chmod, mkdir, mkdtemp, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { gunzipSync } from 'node:zlib'
import { logger } from '@/core/logger'

const execFileAsync = promisify(execFile)

export const DEFAULT_MIHOMO_VERSION = 'v1.19.36'
export const PLACEHOLDER_DOMAIN = '+.mhc-placeholder.invalid'
export const PLACEHOLDER_IP = '192.0.2.255/32'
export const PLACEHOLDER_CLASSICAL = 'DOMAIN,mhc-placeholder.invalid'
export const MAX_MRS_BYTES = 64 * 1024 * 1024

const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
const DEFAULT_MIHOMO_RELEASE_BASE = 'https://github.com/MetaCubeX/mihomo/releases/download'
const RETRY_STATUS_CODES = new Set([408, 429, 500, 502, 503, 504, 521, 522, 524])
const MAX_DOWNLOAD_RETRIES = 3
const DOWNLOAD_TIMEOUT_MS = 120_000

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function probeMihomoBin(candidate: string): Promise<boolean> {
  try {
    await execFileAsync(candidate, ['-v'], { timeout: 5000 })
    return true
  } catch {
    return false
  }
}

function isPathInsideDir(targetPath: string, dirPath: string): boolean {
  const rel = path.relative(path.resolve(dirPath), path.resolve(targetPath))
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/**
 * 返回当前平台与架构对应的 Mihomo Release 压缩包文件名
 */
export function getMihomoAssetName(
  version: string,
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
): string {
  if (platform === 'darwin' && arch === 'arm64') {
    return `mihomo-darwin-arm64-${version}.gz`
  }
  if (platform === 'darwin' && arch === 'x64') {
    return `mihomo-darwin-amd64-compatible-${version}.gz`
  }
  if (platform === 'linux' && arch === 'x64') {
    return `mihomo-linux-amd64-compatible-${version}.gz`
  }
  if (platform === 'linux' && arch === 'arm64') {
    return `mihomo-linux-arm64-${version}.gz`
  }

  throw new Error(`不支持自动下载 mihomo 的平台：${platform}/${arch}，请手动安装并通过 MIHOMO_BIN 指定`)
}

/**
 * 拼接 Mihomo Release 下载地址
 */
export function getMihomoDownloadUrl(
  version: string,
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
  baseUrl = DEFAULT_MIHOMO_RELEASE_BASE
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '')
  const asset = getMihomoAssetName(version, platform, arch)
  return `${cleanBase}/${version}/${asset}`
}

export interface DownloadMihomoBinOptions {
  targetPath: string
  version: string
  platform?: NodeJS.Platform
  arch?: string
  baseUrl?: string
}

async function fetchBufferWithRetry(url: string): Promise<Buffer> {
  let lastError: unknown

  for (let attempt = 0; attempt <= MAX_DOWNLOAD_RETRIES; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
      if (res.ok) {
        return Buffer.from(await res.arrayBuffer())
      }

      const err = new Error(`HTTP ${res.status}`)
      if (!RETRY_STATUS_CODES.has(res.status) || attempt === MAX_DOWNLOAD_RETRIES) {
        throw err
      }
      lastError = err
    } catch (err) {
      lastError = err
      if (attempt === MAX_DOWNLOAD_RETRIES) throw err
    }

    await sleep(500 * 2 ** attempt)
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

/**
 * 从 GitHub Release 下载、解压并校验 mihomo 可执行文件，写入版本标记
 */
export async function downloadMihomoBin(opts: DownloadMihomoBinOptions): Promise<string> {
  const dir = path.dirname(opts.targetPath)
  await mkdir(dir, { recursive: true })

  const url = getMihomoDownloadUrl(opts.version, opts.platform, opts.arch, opts.baseUrl)
  logger.info(`正在下载 mihomo ${opts.version} -> ${opts.targetPath} (${url})`)

  const gzBuffer = await fetchBufferWithRetry(url)
  const binBuffer = gunzipSync(gzBuffer)

  const tempPath = `${opts.targetPath}.tmp-${process.pid}`
  try {
    await writeFile(tempPath, binBuffer)
    await chmod(tempPath, 0o755)
    await rename(tempPath, opts.targetPath)
  } catch (err) {
    await rm(tempPath, { force: true })
    throw err
  }

  if (!(await probeMihomoBin(opts.targetPath))) {
    await rm(opts.targetPath, { force: true })
    throw new Error(`下载的 mihomo 无法执行（-v 校验失败）：${opts.targetPath}`)
  }

  await writeFile(path.join(dir, 'mihomo.version'), `${opts.version}\n`, 'utf8')
  logger.success(`mihomo ${opts.version} 已缓存至 ${opts.targetPath}`)
  return opts.targetPath
}

export interface ResolveMihomoBinOptions {
  configuredBin?: string
  cacheDir?: string
  version?: string
  autoDownload?: boolean
}

/**
 * 解析可用的 mihomo 二进制路径：
 * 1. 优先使用显式指定的 configuredBin（若路径位于 cacheDir 内且缺失，允许自动下载）
 * 2. 其次复用 cacheDir 中版本一致的缓存二进制，缺失或版本变化时自动下载
 * 3. 回退探测 PATH 中的 mihomo
 */
export async function resolveMihomoBin(opts: ResolveMihomoBinOptions = {}): Promise<string> {
  const version = opts.version?.trim() || DEFAULT_MIHOMO_VERSION
  const autoDownload = opts.autoDownload ?? true

  if (opts.configuredBin) {
    if (await probeMihomoBin(opts.configuredBin)) {
      return opts.configuredBin
    }
    if (autoDownload && opts.cacheDir && isPathInsideDir(opts.configuredBin, opts.cacheDir)) {
      return downloadMihomoBin({
        targetPath: path.resolve(opts.configuredBin),
        version
      })
    }
    throw new Error(`指定的 mihomo 可执行文件不可用：${opts.configuredBin}`)
  }

  if (opts.cacheDir) {
    const cachedBin = path.join(opts.cacheDir, 'mihomo')
    const versionFile = path.join(opts.cacheDir, 'mihomo.version')

    let cachedVersion: string | undefined
    try {
      cachedVersion = (await readFile(versionFile, 'utf8')).trim()
    } catch {
      cachedVersion = undefined
    }

    if (cachedVersion === version && (await probeMihomoBin(cachedBin))) {
      return cachedBin
    }

    if (autoDownload) {
      try {
        return await downloadMihomoBin({
          targetPath: cachedBin,
          version
        })
      } catch (err) {
        if (await probeMihomoBin('mihomo')) {
          const reason = err instanceof Error ? err.message : String(err)
          logger.warn(`自动下载 mihomo 失败（${reason}），已回退使用 PATH 中的 mihomo`)
          return 'mihomo'
        }
        throw err
      }
    }
  }

  if (await probeMihomoBin('mihomo')) {
    return 'mihomo'
  }

  throw new Error(
    '未找到可用的 mihomo 可执行文件，无法生成 .mrs 规则集。请配置 mihomoCacheDir 自动下载、通过 MIHOMO_BIN / --mihomo-bin 指定路径，或传入 --no-mrs 仅输出 YAML 调试'
  )
}

export interface ConvertToMrsOptions {
  bin: string
  behavior: 'domain' | 'ipcidr'
  items: readonly string[]
  outputPath: string
}

/**
 * 调用 mihomo convert-ruleset 将规范化 text 列表转换为标准 .mrs v1（zstd）文件
 */
export async function convertToMrs(opts: ConvertToMrsOptions): Promise<number> {
  if (opts.items.length === 0) {
    throw new Error(`无法将空规则列表转换为 .mrs（${opts.outputPath}）：Concord 与 mihomo 均要求至少包含 1 条记录`)
  }

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'mhc-mrs-'))
  const inputPath = path.join(tmpDir, 'input.txt')

  try {
    await writeFile(inputPath, `${opts.items.join('\n')}\n`, 'utf8')
    await execFileAsync(opts.bin, ['convert-ruleset', opts.behavior, 'text', inputPath, opts.outputPath], {
      timeout: 60_000
    })

    const info = await stat(opts.outputPath)
    if (info.size === 0) {
      throw new Error(`生成的 .mrs 文件为空：${opts.outputPath}`)
    }
    if (info.size > MAX_MRS_BYTES) {
      throw new Error(`生成的 .mrs 文件体积 (${info.size} B) 超过 64 MiB 上限：${opts.outputPath}`)
    }

    const header = Buffer.alloc(4)
    const fh = await open(opts.outputPath, 'r')
    try {
      await fh.read(header, 0, 4, 0)
    } finally {
      await fh.close()
    }
    if (!header.equals(ZSTD_MAGIC)) {
      throw new Error(`生成的 .mrs 文件缺少有效 zstd 头：${opts.outputPath}`)
    }

    return info.size
  } finally {
    await rm(tmpDir, { recursive: true, force: true })
  }
}
