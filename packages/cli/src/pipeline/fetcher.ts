const RETRY_STATUS_CODES = new Set([408, 429, 500, 502, 503, 504, 521, 522, 524])
const MAX_RETRIES = 3
const TIMEOUT_MS = 15_000

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function fetchSource(url: string): Promise<string> {
  let lastError: unknown

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
      if (res.ok) return await res.text()

      const err = new Error(`HTTP ${res.status}`)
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

  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}
