import { describe, expect, it } from 'vitest'
import {
  formatResetCountdown,
  isWeeklyRollingWindow,
  reportAppException,
  reportAppFeedback,
  resetAiLimits,
} from './feedback'

describe('feedback', () => {
  it('posts feedback payload to /v1/help/feedback', async () => {
    let sentUrl = ''
    let sentBody: Record<string, unknown> = {}
    const res = await reportAppFeedback(
      'https://api.hanzo.ai/',
      { kind: 'bug', subject: 'test', message: 'repro' },
      {
        token: 'tok',
        fetch: async (input, init) => {
          sentUrl = String(input)
          sentBody = JSON.parse(String(init?.body ?? '{}'))
          return new Response(JSON.stringify({ id: 'fb_1', status: 'received', kind: 'bug' }), { status: 200 })
        },
      },
    )
    expect(sentUrl).toBe('https://api.hanzo.ai/v1/help/feedback')
    expect(sentBody.kind).toBe('bug')
    expect(res).toEqual({ id: 'fb_1', status: 'received', kind: 'bug' })
  })

  it('ignores AbortError and benign ResizeObserver errors in reportAppException', async () => {
    let called = false
    const mockFetch: typeof fetch = async () => {
      called = true
      return new Response('{}', { status: 200 })
    }
    const abortErr = Object.assign(new Error('aborted'), { name: 'AbortError' })
    expect(await reportAppException('https://api.hanzo.ai', abortErr, { fetch: mockFetch })).toBeNull()
    expect(
      await reportAppException('https://api.hanzo.ai', new Error('ResizeObserver loop completed'), { fetch: mockFetch }),
    ).toBeNull()
    expect(called).toBe(false)
  })

  it('resets AI limits and formats countdown strings', async () => {
    const next = await resetAiLimits('https://api.hanzo.ai', 'tok', {
      fetch: async () => new Response(JSON.stringify({ plan: 'pro', reset: { available: false, last_at: null, next_at: null } }), { status: 200 }),
    })
    expect(next.plan).toBe('pro')

    const now = Date.parse('2026-12-03T12:00:00Z')
    expect(isWeeklyRollingWindow({ resets_at: '2026-12-08T12:00:00Z' }, false, now)).toBe(true)
    expect(formatResetCountdown('2026-12-03T14:00:00Z', now)).toBe('in 2 hours')
    expect(formatResetCountdown('2026-12-06T12:00:00Z', now)).toBe('in 3 days')
  })
})
