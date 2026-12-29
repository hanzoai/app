import { describe, test, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  GATE,
  STEPS,
  consecutiveNights,
  extractCode,
  cleanupAccount,
  freshAccount,
  isConfigured,
  main,
  nightOf,
  percentile,
  readNights,
  storeNight,
  summarize,
  type NightResult,
} from './onboarding-measure.ts'

const SCRIPT = fileURLToPath(new URL('./onboarding-measure.ts', import.meta.url))

function night(day: number, durationMs: number | null, month = 10): NightResult {
  const d = new Date(Date.UTC(2026, month, day)).toISOString().slice(0, 10)
  const success = durationMs !== null
  return {
    night: d,
    started_at: d + 'T04:00:00.000Z',
    finished_at: d + 'T04:03:00.000Z',
    base_url: 'https://hanzo.ai/start',
    account: 'fresh@example.com',
    success,
    duration_ms: durationMs,
    elapsed_ms: durationMs ?? 60_000,
    failing_step: success ? null : 'verify',
    steps: [],
  }
}

describe('percentiles', () => {
  test('median averages the middle pair for an even count', () => {
    expect(percentile([4, 1, 3, 2], 50)).toBe(3) // (2+3)/2 = 2.5 -> 3 rounded
    expect(percentile([10, 20, 30], 50)).toBe(20)
  })
  test('p90 is nearest rank', () => {
    const xs = Array.from({ length: 30 }, (_, i) => (i + 1) * 1000)
    expect(percentile(xs, 90)).toBe(27_000)
  })
  test('no values gives null', () => {
    expect(percentile([], 50)).toBeNull()
  })
})

describe('consecutive nights', () => {
  test('detects a missing night and a month boundary', () => {
    expect(consecutiveNights(['2026-11-29', '2026-11-30', '2026-12-01'])).toBe(true)
    expect(consecutiveNights(['2026-12-01', '2026-12-03'])).toBe(false)
  })
})

describe('30-night gate', () => {
  test('fewer than 30 nights cannot meet the gate', () => {
    const s = summarize(Array.from({ length: 10 }, (_, i) => night(i + 1, 120_000)))
    expect(s.gate.enough_nights).toBe(false)
    expect(s.gate.met).toBe(false)
    expect(s.gate.reasons[0]).toBe('10 of 30 nights stored')
  })

  test('30 consecutive fast successful nights meet the gate', () => {
    const runs = Array.from({ length: 30 }, (_, i) => night(i + 1, 120_000 + i * 1000))
    const s = summarize(runs)
    expect(s.window).toEqual({ nights: 30, from: '2026-11-01', to: '2026-11-30', consecutive: true })
    expect(s.success_rate).toBe(1)
    expect(s.median_ms).toBe(134_500)
    expect(s.p90_ms).toBe(146_000)
    expect(s.gate.met).toBe(true)
    expect(s.gate.reasons).toEqual([])
  })

  test('only the last 30 stored nights count', () => {
    const old = [night(1, 900_000), night(2, 900_000)]
    const runs = [...old, ...Array.from({ length: 30 }, (_, i) => night(i + 3, 100_000))]
    const s = summarize(runs)
    expect(s.nights_stored).toBe(32)
    expect(s.window.from).toBe('2026-11-03')
    expect(s.gate.met).toBe(true)
  })

  test('a gap in the last 30 nights fails the gate', () => {
    const runs = Array.from({ length: 31 }, (_, i) => night(i + 1, 100_000)).filter((r) => r.night !== '2026-11-10')
    const s = summarize(runs)
    expect(s.window.nights).toBe(30)
    expect(s.gate.met).toBe(false)
    expect(s.gate.reasons).toContain('the last 30 stored nights are not consecutive')
  })

  test('one failure in 30 keeps 96.7% success; two drop below 95%', () => {
    const one = Array.from({ length: 30 }, (_, i) => night(i + 1, i === 5 ? null : 100_000))
    expect(summarize(one).gate.met).toBe(true)
    const two = Array.from({ length: 30 }, (_, i) => night(i + 1, i === 5 || i === 9 ? null : 100_000))
    const s = summarize(two)
    expect(s.successes).toBe(28)
    expect(s.gate.met).toBe(false)
    expect(s.gate.reasons.some((r) => r.includes('below 95%'))).toBe(true)
  })

  test('median of 5 minutes or more, or p90 of 8 minutes or more, fails the gate', () => {
    const slowMedian = Array.from({ length: 30 }, (_, i) => night(i + 1, GATE.medianMs))
    expect(summarize(slowMedian).gate.reasons.some((r) => r.startsWith('median'))).toBe(true)
    const slowTail = Array.from({ length: 30 }, (_, i) => night(i + 1, i >= 26 ? GATE.p90Ms + 1000 : 60_000))
    const s = summarize(slowTail)
    expect(s.median_ms).toBe(60_000)
    expect(s.gate.reasons.some((r) => r.startsWith('p90'))).toBe(true)
  })
})

describe('storage', () => {
  test('one file per night, a rerun replaces the night, summary reads them back', () => {
    const out = mkdtempSync(join(tmpdir(), 'onboarding-'))
    storeNight(out, night(1, null))
    storeNight(out, night(1, 90_000))
    storeNight(out, night(2, 80_000))
    const stored = readNights(out)
    expect(stored.map((r) => [r.night, r.success])).toEqual([
      ['2026-11-01', true],
      ['2026-11-02', true],
    ])
    expect(() => storeNight(out, { ...night(3, 1), night: 'yesterday' })).toThrow(/YYYY-MM-DD/)
  })

  test('--summary-only writes summary.json from the stored nights without a browser', () => {
    const out = mkdtempSync(join(tmpdir(), 'onboarding-'))
    mkdirSync(join(out, 'nights'))
    writeFileSync(join(out, 'nights', '2026-11-01.json'), JSON.stringify(night(1, 70_000)))
    const stdout = execFileSync(process.execPath, [SCRIPT, '--summary-only', '--out', out], { encoding: 'utf8' })
    expect(stdout).toContain('summary: 1 nights in window')
    const s = JSON.parse(readFileSync(join(out, 'summary.json'), 'utf8'))
    expect(s.median_ms).toBe(70_000)
    expect(s.gate.met).toBe(false)
  })
})

describe('fresh accounts and codes', () => {
  test('each run gets its own address on the configured domain', () => {
    const a = freshAccount('2026-12-24', { ONBOARDING_EMAIL_DOMAIN: 'inbox.example.org' })
    const b = freshAccount('2026-12-24', { ONBOARDING_EMAIL_DOMAIN: 'inbox.example.org' })
    expect(a).toMatch(/^onboarding-20261224-[0-9a-f]{10}@inbox\.example\.org$/)
    expect(a).not.toBe(b)
    expect(freshAccount('2026-12-24', { ONBOARDING_EMAIL_TEMPLATE: 'qa+{id}@example.net' })).toMatch(/^qa\+[0-9a-f]{10}@example\.net$/)
  })

  test('reads a 6-digit code from inbox text or JSON', () => {
    expect(extractCode('Your Hanzo verification code is 482913.')).toBe('482913')
    expect(extractCode(JSON.stringify({ messages: [{ text: 'code: 001122' }] }))).toBe('001122')
    expect(extractCode('no code here 12345')).toBeNull()
  })

  test('night labels are UTC dates and the step list is the onboarding path', () => {
    expect(nightOf(new Date('2026-12-24T07:56:53Z'))).toBe('2026-12-24')
    expect([...STEPS]).toEqual(['open', 'signup', 'verify', 'workspace', 'first_task'])
  })
})

describe('configuration guard and cleanup', () => {
  test('isConfigured requires ONBOARDING_CODE_URL or ONBOARDING_CODE', () => {
    expect(isConfigured({})).toMatchObject({ ok: false })
    expect(isConfigured({ ONBOARDING_CODE_URL: 'https://inbox.example/{email}' })).toEqual({ ok: true })
    expect(isConfigured({ ONBOARDING_CODE: '123456' })).toEqual({ ok: true })
  })

  test('main skips cleanly when unconfigured without recording a failure night', async () => {
    const out = mkdtempSync(join(tmpdir(), 'onboarding-skip-'))
    const code = await main(['--out', out, '--night', '2026-12-28'], {})
    expect(code).toBe(0)
    expect(readNights(out)).toEqual([])
  })

  test('cleanupAccount is a no-op when ONBOARDING_CLEANUP_URL is unset', async () => {
    const res = await cleanupAccount('fresh@example.com', {})
    expect(res).toEqual({ attempted: false, ok: true })
  })
})
