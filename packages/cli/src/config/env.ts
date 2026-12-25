import { readFileSync } from 'node:fs'
import path from 'node:path'
import { parseEnv } from 'node:util'

/**
 * 按顺序加载 .env 文件到 targetEnv（默认 process.env）。
 * - 后传入的文件优先级高于先传入的文件
 * - 不会覆盖调用前 targetEnv 中已存在的环境变量（Shell 环境变量优先级最高）
 */
export function loadEnvFiles(
  files: readonly string[],
  targetEnv: Record<string, string | undefined> = process.env
): string[] {
  const initialKeys = new Set(Object.keys(targetEnv).filter((key) => targetEnv[key] !== undefined))
  const seen = new Set<string>()
  const loaded: string[] = []

  for (const file of files) {
    const resolved = path.resolve(file)
    if (seen.has(resolved)) continue
    seen.add(resolved)

    let raw: string
    try {
      raw = readFileSync(resolved, 'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException | null)?.code === 'ENOENT') {
        continue
      }
      throw err
    }

    const parsed = parseEnv(raw)
    for (const [key, value] of Object.entries(parsed)) {
      if (value !== undefined && !initialKeys.has(key)) {
        targetEnv[key] = value
      }
    }
    loaded.push(resolved)
  }

  return loaded
}
