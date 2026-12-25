import { access, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createJiti } from 'jiti'
import { logger } from '@/core/logger'
import {
  decryptAgeText,
  deriveRecipient,
  encryptAgeText,
  generateAgeKeyPair,
  loadAgeIdentities,
  resolveIdentityFile
} from '@/secrets/age'
import type { ResolvedConfig } from '@/types/config'

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath)
    return true
  } catch {
    return false
  }
}

export interface LoadSecretsOptions<T> {
  root: string
  localFile: string
  encryptedFile: string
  example?: T
  identity?: string
  identityFile?: string
  /** 缺失密钥模块时是否允许降级使用 example */
  allowExample?: boolean
}

/** 加载纯 TypeScript 密钥模块：优先读取明文文件，其次内存解密 .age 归档 */
export async function loadSecrets<T>(opts: LoadSecretsOptions<T>): Promise<T> {
  const absLocal = path.resolve(opts.root, opts.localFile)
  const absEncrypted = path.resolve(opts.root, opts.encryptedFile)
  const allowExample = opts.allowExample ?? false

  const jiti = createJiti(absLocal, {
    tsconfigPaths: true,
    interopDefault: true,
    moduleCache: false
  })

  if (await fileExists(absLocal)) {
    const loaded = await jiti.import<T>(absLocal, { default: true })
    const rel = path.relative(opts.root, absLocal) || absLocal
    logger.info(`已加载本地密钥模块：${rel}`)
    return loaded
  }

  if (await fileExists(absEncrypted)) {
    let identities: string[]
    try {
      identities = await loadAgeIdentities({ identity: opts.identity, identityFile: opts.identityFile })
    } catch (err) {
      if (allowExample && opts.example !== undefined) {
        const reason = err instanceof Error ? err.message : String(err)
        logger.warn(`无法加载 age 私钥（${reason}），当前以示例配置试跑`)
        return opts.example
      }
      throw err
    }

    try {
      const armored = await readFile(absEncrypted, 'utf8')
      const plaintext = await decryptAgeText(armored, identities)
      const mod = await jiti.evalModule(plaintext, {
        filename: absLocal,
        ext: path.extname(absLocal) || '.ts',
        forceTranspile: true
      })
      const unwrapped =
        mod && typeof mod === 'object' && 'default' in mod ? (mod as { default: T }).default : (mod as T)
      const rel = path.relative(opts.root, absEncrypted) || absEncrypted
      logger.info(`已在内存中解密密钥模块：${rel}`)
      return unwrapped
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err)
      throw new Error(`内存解密密钥模块 ${absEncrypted} 失败：${reason}`)
    }
  }

  if (allowExample) {
    if (opts.example === undefined) {
      throw new Error('已启用 allowExample，但未提供 example 示例模块')
    }
    logger.warn(`未找到密钥模块 ${absLocal} 或 ${absEncrypted}，当前以示例配置试跑`)
    return opts.example
  }

  throw new Error(`未找到密钥模块 ${absLocal} 或 ${absEncrypted}，请运行 "mhc secrets init" 或 "mhc secrets unlock"`)
}

export interface KeygenOptions {
  identityFile?: string
  force?: boolean
}

export async function keygenSecrets(opts: KeygenOptions = {}): Promise<{ identityFile: string; recipient: string }> {
  const target = resolveIdentityFile(opts.identityFile)
  if ((await fileExists(target)) && !opts.force) {
    throw new Error(`age 私钥文件已存在：${target}（如需覆盖请追加 --force）`)
  }

  const { identity, recipient } = await generateAgeKeyPair()
  await mkdir(path.dirname(target), { recursive: true })
  const createdAt = new Date().toISOString()
  const content = `# created: ${createdAt}\n# public key: ${recipient}\n${identity}\n`
  await writeFile(target, content, { encoding: 'utf8', mode: 0o600 })

  return { identityFile: target, recipient }
}

export async function initSecrets(resolved: ResolvedConfig, opts: { force?: boolean } = {}): Promise<string> {
  const { exampleFile, localFile } = resolved.secrets
  if (!(await fileExists(exampleFile))) {
    throw new Error(`未找到示例密钥文件：${exampleFile}`)
  }
  if ((await fileExists(localFile)) && !opts.force) {
    throw new Error(`本地密钥文件已存在：${localFile}（如需覆盖请追加 --force）`)
  }

  await mkdir(path.dirname(localFile), { recursive: true })
  await copyFile(exampleFile, localFile)
  return localFile
}

export async function lockSecrets(resolved: ResolvedConfig): Promise<{ encryptedFile: string; recipient: string }> {
  const { localFile, encryptedFile, identity, identityFile, recipient: configuredRecipient } = resolved.secrets
  if (!(await fileExists(localFile))) {
    throw new Error(`未找到本地密钥文件：${localFile}（请先运行 "mhc secrets init" 创建并填写）`)
  }

  const recipient = configuredRecipient ?? (await deriveRecipient(await loadAgeIdentities({ identity, identityFile })))
  const plaintext = await readFile(localFile, 'utf8')
  const armored = await encryptAgeText(plaintext, recipient)

  await mkdir(path.dirname(encryptedFile), { recursive: true })
  await writeFile(encryptedFile, armored, 'utf8')
  return { encryptedFile, recipient }
}

export async function unlockSecrets(resolved: ResolvedConfig, opts: { force?: boolean } = {}): Promise<string> {
  const { localFile, encryptedFile, identity, identityFile } = resolved.secrets
  if (!(await fileExists(encryptedFile))) {
    throw new Error(`未找到加密密钥文件：${encryptedFile}`)
  }
  if ((await fileExists(localFile)) && !opts.force) {
    throw new Error(`本地密钥文件已存在：${localFile}（如需覆盖请追加 --force）`)
  }

  const identities = await loadAgeIdentities({ identity, identityFile })
  const armored = await readFile(encryptedFile, 'utf8')
  const plaintext = await decryptAgeText(armored, identities)

  await mkdir(path.dirname(localFile), { recursive: true })
  await writeFile(localFile, plaintext, 'utf8')
  return localFile
}

export interface SecretsStatus {
  localFile: string
  encryptedFile: string
  identityFile: string
  localExists: boolean
  encryptedExists: boolean
  identityAvailable: boolean
  recipient?: string
  inSync?: boolean
}

export async function getSecretsStatus(resolved: ResolvedConfig): Promise<SecretsStatus> {
  const { localFile, encryptedFile, identity, identityFile, recipient: configuredRecipient } = resolved.secrets
  const [localExists, encryptedExists] = await Promise.all([fileExists(localFile), fileExists(encryptedFile)])

  let identities: string[] | undefined
  try {
    identities = await loadAgeIdentities({ identity, identityFile })
  } catch {
    identities = undefined
  }

  const identityAvailable = Boolean(identities && identities.length > 0)
  let recipient = configuredRecipient
  if (!recipient && identities && identities.length > 0) {
    try {
      recipient = await deriveRecipient(identities)
    } catch {
      recipient = undefined
    }
  }

  let inSync: boolean | undefined
  if (localExists && encryptedExists && identities && identities.length > 0) {
    try {
      const [localRaw, encryptedRaw] = await Promise.all([readFile(localFile, 'utf8'), readFile(encryptedFile, 'utf8')])
      const decrypted = await decryptAgeText(encryptedRaw, identities)
      inSync = localRaw === decrypted
    } catch {
      inSync = false
    }
  }

  return {
    localFile,
    encryptedFile,
    identityFile,
    localExists,
    encryptedExists,
    identityAvailable,
    recipient,
    inSync
  }
}
