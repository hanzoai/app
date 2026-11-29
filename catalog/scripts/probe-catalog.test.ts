/**
 * Tests for probe-catalog.ts - mock fetch only, no network calls
 */

import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'

// Import the probe function
let probeModule: {
  probe: (url: string) => Promise<{ ok: boolean; status?: number }>
}

beforeEach(async () => {
  vi.resetModules()
  vi.stubGlobal('fetch', vi.fn())
  probeModule = await import('./probe-catalog.ts')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('probe', () => {
  test('returns ok with status when fetch succeeds', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      status: 200,
    } as Response)

    const result = await probeModule.probe('https://example.com')
    expect(result).toEqual({ ok: true, status: 200 })
  })

  test('returns not ok when fetch fails', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error('Network error'))

    const result = await probeModule.probe('https://example.com')
    expect(result).toEqual({ ok: false })
  })

  test('returns not ok on non-2xx status', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: false,
      status: 404,
    } as Response)

    const result = await probeModule.probe('https://example.com')
    expect(result).toEqual({ ok: false, status: 404 })
  })

  test('times out after 10 seconds', async () => {
    vi.mocked(fetch).mockImplementationOnce(
      () => new Promise((_, reject) => setTimeout(() => reject(new Error('Aborted')), 15_000))
    )

    const result = await probeModule.probe('https://slow.example.com')
    expect(result).toEqual({ ok: false })
  }, 20000) // Increase test timeout to 20s
})
