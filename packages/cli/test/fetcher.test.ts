import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { fetchSource, mapWithConcurrency } from '@/pipeline/fetcher'

describe('fetchSource & mapWithConcurrency', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('falls back to the next URL only when encountering HTTP 404', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('not found', { status: 404 }))
      .mockResolvedValueOnce(new Response('payload:\n  - DOMAIN,a.com\n', { status: 200 }))

    const result = await fetchSource(['https://example.com/Foo_Classical.yaml', 'https://example.com/Foo.yaml'])

    expect(result.url).toBe('https://example.com/Foo.yaml')
    expect(result.content).toContain('DOMAIN,a.com')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('retries 503 on the primary URL without silently falling back to secondary URL', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
      .mockResolvedValueOnce(new Response('payload:\n  - DOMAIN,b.com\n', { status: 200 }))

    const result = await fetchSource(['https://example.com/Foo_Classical.yaml', 'https://example.com/Foo.yaml'])

    expect(result.url).toBe('https://example.com/Foo_Classical.yaml')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('limits concurrent executions while preserving order', async () => {
    let active = 0
    let maxActive = 0
    const items = [1, 2, 3, 4, 5, 6, 7]

    const results = await mapWithConcurrency(items, 3, async (n) => {
      active++
      maxActive = Math.max(maxActive, active)
      await new Promise((r) => setTimeout(r, 10))
      active--
      return n * 2
    })

    expect(maxActive).toBeLessThanOrEqual(3)
    expect(results.map((r) => (r.status === 'fulfilled' ? r.value : -1))).toEqual([2, 4, 6, 8, 10, 12, 14])
  })
})
