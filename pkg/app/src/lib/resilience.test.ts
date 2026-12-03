import { describe, expect, it } from 'vitest'
import {
  fetchWithTransientRetry,
  isBenignRuntimeNoise,
  isChunkLoadError,
  isRetryableGetPath,
  safeVisibleToolPrefix,
  stripLeakedToolMarkup,
} from './resilience'

describe('resilience', () => {
  it('classifies chunk errors, benign noise, and retryable paths', () => {
    expect(isChunkLoadError(new Error('Failed to fetch dynamically imported module'))).toBe(true)
    expect(isBenignRuntimeNoise(new Error('ResizeObserver loop limit exceeded'))).toBe(true)
    expect(isBenignRuntimeNoise(Object.assign(new Error('aborted'), { name: 'AbortError' }))).toBe(true)
    expect(isRetryableGetPath('/v1/models')).toBe(true)
    expect(isRetryableGetPath('/v1/chat/stream')).toBe(false)
    expect(isRetryableGetPath('/v1/event/ingest')).toBe(false)
  })

  it('strips leaked XML and JSON tool-call envelopes cleanly', () => {
    expect(stripLeakedToolMarkup('Hello world\n<tool_call>{"name":"fs"}</tool_call>')).toBe('Hello world')
    expect(stripLeakedToolMarkup('Done.\n{"tool":"fs","args":{"path":"."}}\n')).toBe('Done.')
    expect(safeVisibleToolPrefix('Answer text <tool_c')).toBe('Answer text ')
  })

  it('retries transient 503 responses and succeeds', async () => {
    let attempts = 0
    const res = await fetchWithTransientRetry(
      async () => {
        attempts++
        return new Response(attempts === 1 ? 'unavailable' : 'ok', { status: attempts === 1 ? 503 : 200 })
      },
      'https://api.hanzo.ai/v1/models',
      undefined,
      { delaysMs: [1], sleep: async () => {} },
    )
    expect(attempts).toBe(2)
    expect(res.status).toBe(200)
  })
})
