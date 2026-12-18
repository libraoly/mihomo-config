import { readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { armor, Decrypter, Encrypter, generateIdentity, identityToRecipient } from 'age-encryption'

const DEFAULT_IDENTITY_RELATIVE = path.join('.config', 'sops', 'age', 'keys.txt')

function expandHome(filePath: string): string {
  if (filePath === '~') return os.homedir()
  if (filePath.startsWith('~/') || filePath.startsWith('~\\')) {
    return path.join(os.homedir(), filePath.slice(2))
  }
  return filePath
}

export function resolveIdentityFile(customPath?: string): string {
  const raw = customPath ?? path.join(os.homedir(), DEFAULT_IDENTITY_RELATIVE)
  return path.resolve(expandHome(raw))
}

export function parseIdentitiesFromText(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#') && line.startsWith('AGE-SECRET-KEY-'))
}

export interface LoadAgeIdentitiesOptions {
  identity?: string
  identityFile?: string
}

export async function loadAgeIdentities(opts: LoadAgeIdentitiesOptions = {}): Promise<string[]> {
  if (opts.identity) {
    const identities = parseIdentitiesFromText(opts.identity)
    if (identities.length === 0) {
      throw new Error('提供的 age 私钥中未包含有效的 AGE-SECRET-KEY-1... 私钥')
    }
    return identities
  }

  const resolvedFile = resolveIdentityFile(opts.identityFile)
  let raw: string
  try {
    raw = await readFile(resolvedFile, 'utf8')
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    throw new Error(`无法读取 age 私钥文件 ${resolvedFile} (${msg})。可运行 "mhc secrets keygen" 生成密钥`)
  }

  const identities = parseIdentitiesFromText(raw)
  if (identities.length === 0) {
    throw new Error(`age 私钥文件 ${resolvedFile} 中未找到有效私钥（应以 AGE-SECRET-KEY- 开头）`)
  }
  return identities
}

export async function generateAgeKeyPair(): Promise<{ identity: string; recipient: string }> {
  const identity = await generateIdentity()
  const recipient = await identityToRecipient(identity)
  return { identity, recipient }
}

export async function deriveRecipient(identities: readonly string[]): Promise<string> {
  const first = identities[0]
  if (!first) {
    throw new Error('无法推导 age 公钥：缺少可用私钥')
  }
  return identityToRecipient(first)
}

export async function encryptAgeText(plaintext: string, recipient: string): Promise<string> {
  const encrypter = new Encrypter()
  encrypter.addRecipient(recipient)
  const encrypted = await encrypter.encrypt(plaintext)
  return armor.encode(encrypted)
}

export async function decryptAgeText(armored: string, identities: readonly string[]): Promise<string> {
  const decoded = armor.decode(armored)
  const decrypter = new Decrypter()
  for (const identity of identities) {
    decrypter.addIdentity(identity)
  }
  return decrypter.decrypt(decoded, 'text')
}
