const RETRY_STATUS_CODES = new Set([408, 429, 500, 502, 503, 504, 521, 522, 524])
const MAX_RETRIES = 3
const TIMEOUT_MS = 15_000

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export interface FetchSourceResult {
  content: string
  url: string
}

/**
 * 按顺序拉取上游规则源：仅在 HTTP 404 时回退到下一个 URL，瞬时错误在当前 URL 内指数退避重试
 */
export async function fetchSource(urls: readonly string[]): Promise<FetchSourceResult> {
  if (urls.length === 0) {
    throw new Error('规则源缺少可用 URL')
  }

  let lastError: unknown

  for (let urlIndex = 0; urlIndex < urls.length; urlIndex++) {
    const url = urls[urlIndex]
    if (!url) continue
    const hasFallback = urlIndex < urls.length - 1

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
        if (res.ok) {
          return { content: await res.text(), url }
        }

        const err = new Error(`HTTP ${res.status}`)
        if (res.status === 404 && hasFallback) {
          lastError = err
          break
        }

        if (!RETRY_STATUS_CODES.has(res.status) || attempt === MAX_RETRIES) {
          throw err
        }
        lastError = err
      } catch (err) {
        lastError = err
        if (attempt === MAX_RETRIES) throw err
      }

      await sleep(300 * 2 ** attempt)
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

/**
 * 有界并发映射执行，返回与输入顺序一致的 settled 结果
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = Array.from({ length: items.length })
  if (items.length === 0) return results

  const limit = Math.max(1, Math.min(concurrency, items.length))
  let nextIndex = 0

  async function worker(): Promise<void> {
    while (nextIndex < items.length) {
      const current = nextIndex++
      const item = items[current]
      if (item === undefined) continue
      try {
        const value = await fn(item, current)
        results[current] = { status: 'fulfilled', value }
      } catch (reason) {
        results[current] = { status: 'rejected', reason }
      }
    }
  }

  await Promise.all(Array.from({ length: limit }, () => worker()))
  return results
}
