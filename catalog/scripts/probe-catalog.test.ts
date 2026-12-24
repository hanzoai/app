/**
 * Tests for probe-catalog.ts - mock fetch only, no network calls
 */

import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  CATALOG_PATH,
  countApps,
  formatCountsModule,
  formatVerified,
  probe,
  probePassed,
  readCatalog,
  verifyApp,
  verifyCatalog,
  type CatalogApp,
} from './probe-catalog.ts'

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const app = (over: Partial<CatalogApp> = {}): CatalogApp => ({
  id: 'chat',
  name: 'Hanzo Chat',
  url: 'https://hanzo.ai/chat',
  status: 'live',
  owner: 'hanzoai',
  probe: { url: 'https://hanzo.app/chat', expected_status: 200 },
  last_verified: null,
  ...over,
})

const AT = '2026-12-24T00:00:00.000Z'

describe('probe', () => {
  test('returns ok with status when fetch succeeds', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, status: 200 } as Response)
    const result = await probe('https://example.com')
    expect(result).toEqual({ ok: true, status: 200 })
  })

  test('returns not ok when fetch fails', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error('Network error'))
    const result = await probe('https://example.com')
    expect(result).toEqual({ ok: false, error: 'Network error' })
  })

  test('returns not ok on non-2xx status', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: false, status: 404 } as Response)
    const result = await probe('https://example.com')
    expect(result).toEqual({ ok: false, status: 404 })
  })

  test('times out and reports it', async () => {
    vi.mocked(fetch).mockImplementationOnce(
      (_url, init) =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted')
            err.name = 'AbortError'
            reject(err)
          })
        }),
    )
    const result = await probe('https://slow.example.com', 20)
    expect(result).toEqual({ ok: false, error: 'timeout after 20 ms' })
  })
})

describe('verifyApp', () => {
  test('a probe passes only on the expected status', () => {
    expect(probePassed(app(), { ok: true, status: 200 })).toBe(true)
    expect(probePassed(app(), { ok: true, status: 204 })).toBe(false)
    expect(probePassed(app({ probe: { url: 'https://x', expected_status: 404 } }), { ok: false, status: 404 })).toBe(true)
    expect(probePassed(app(), { ok: false, error: 'unreachable' })).toBe(false)
  })

  test('a passing probe sets last_verified to the probe time', () => {
    const v = verifyApp(app(), { ok: true, status: 200 }, AT)
    expect(v.last_verified).toBe(AT)
    expect(v.probe_result).toBe('passing')
    expect(v.probe_error).toBeNull()
    expect(v.status).toBe('live')
    expect(v.declared_status).toBe('live')
  })

  test('a live app whose probe fails is no longer live, and keeps its previous last_verified', () => {
    const v = verifyApp(app({ last_verified: '2026-12-01T00:00:00.000Z' }), { ok: false, status: 503 }, AT)
    expect(v.status).toBe('beta')
    expect(v.declared_status).toBe('live')
    expect(v.probe_result).toBe('failing')
    expect(v.probe_error).toBe('expected 200, got 503')
    expect(v.last_verified).toBe('2026-12-01T00:00:00.000Z')
  })

  test('a beta app whose probe fails stays beta and is recorded as explicitly failing', () => {
    const v = verifyApp(app({ status: 'beta' }), { ok: false, error: 'timeout after 10000 ms' }, AT)
    expect(v.status).toBe('beta')
    expect(v.probe_result).toBe('failing')
    expect(v.probe_error).toBe('timeout after 10000 ms')
    expect(v.last_verified).toBeNull()
  })
})

describe('verifyCatalog', () => {
  test('probes every app, keeps catalog order, and survives a throwing probe', async () => {
    const apps = [app({ id: 'a' }), app({ id: 'b', status: 'beta' }), app({ id: 'c' })]
    const probeFn = vi.fn(async (url: string) => {
      if (url.includes('b')) throw new Error('boom')
      return { ok: true, status: 200 }
    })
    const appsB = apps.map((a) => ({ ...a, probe: { ...a.probe, url: a.probe.url + '/' + a.id } }))
    const v = await verifyCatalog({ version: '1.0.0', generated: AT, apps: appsB }, {
      concurrency: 2,
      now: () => new Date(AT),
      probeFn,
    })
    expect(v.apps.map((a) => a.id)).toEqual(['a', 'b', 'c'])
    expect(v.apps.map((a) => a.probe_result)).toEqual(['passing', 'failing', 'passing'])
    expect(v.apps[1].probe_error).toBe('boom')
    expect(probeFn).toHaveBeenCalledTimes(3)
    expect(v.probed_at).toBe(AT)
  })
})

describe('counts', () => {
  test('counts effective statuses and failing probes', () => {
    const rows = [
      verifyApp(app({ id: 'a' }), { ok: true, status: 200 }, AT),
      verifyApp(app({ id: 'b' }), { ok: false, status: 500 }, AT), // live, fails -> beta
      verifyApp(app({ id: 'c', status: 'beta' }), { ok: false, status: 404 }, AT),
      verifyApp(app({ id: 'd', status: 'in_development', owner: 'unassigned' }), { ok: true, status: 200 }, AT),
    ]
    const c = countApps(rows, { source: 'catalog/verified.json', probed_at: AT, now: new Date(AT) })
    expect(c).toMatchObject({
      total: 4, live: 1, beta: 2, in_development: 1, proposed: 0,
      failing_probes: 2, unverified: 2, missing_owner: 1, label: '1 live, 2 beta',
    })
  })

  test('the committed catalog lists 99 apps, each with an owner and a probe', () => {
    const catalog = readCatalog(CATALOG_PATH)
    expect(catalog.apps).toHaveLength(99)
    for (const a of catalog.apps) {
      expect(a.owner, a.id).toBeTruthy()
      expect(a.owner, a.id).not.toBe('unassigned')
      expect(a.probe.url, a.id).toMatch(/^https:\/\//)
      expect(a.probe.expected_status, a.id).toBeGreaterThanOrEqual(100)
    }
  })

  test('the committed counts match the committed verification record', () => {
    const verified = JSON.parse(readFileSync(join(CATALOG_PATH, '..', 'verified.json'), 'utf-8'))
    const counts = JSON.parse(readFileSync(join(CATALOG_PATH, '..', 'counts.json'), 'utf-8'))
    const fresh = countApps(verified.apps, { source: 'catalog/verified.json', probed_at: verified.probed_at })
    for (const k of ['total', 'live', 'beta', 'in_development', 'proposed', 'failing_probes', 'unverified', 'missing_owner', 'label'] as const) {
      expect(counts[k], k).toEqual(fresh[k])
    }
    const mod = readFileSync(join(CATALOG_PATH, '..', '..', 'pkg', 'app', 'src', 'lib', 'catalogCounts.ts'), 'utf-8')
    expect(mod).toContain(`"label": "${counts.label}"`)
    expect(mod).toContain(`"live": ${counts.live},`)
    expect(mod).toContain(`"beta": ${counts.beta},`)
  })
})

describe('formatting', () => {
  test('verified.json keeps one line per app and parses back', async () => {
    const apps = Array.from({ length: 99 }, (_, i) => verifyApp(app({ id: 'app-' + i }), { ok: true, status: 200 }, AT))
    const text = formatVerified({ version: '1.0.0', generated: AT, probed_at: AT, apps })
    expect(text.split('\n').length).toBeLessThan(1000)
    expect(JSON.parse(text).apps).toHaveLength(99)
    const mod = formatCountsModule(countApps(apps, { source: 'catalog/verified.json', probed_at: AT }))
    expect(mod).toContain('export const APP_CATALOG_COUNTS')
  })
})

describe('module import', () => {
  test('importing the module does not run the probe or exit', () => {
    const script = fileURLToPath(new URL('./probe-catalog.ts', import.meta.url))
    const dir = mkdtempSync(join(tmpdir(), 'probe-import-'))
    const entry = join(dir, 'import.mjs')
    writeFileSync(entry, `await import(${JSON.stringify(script)}); console.log('imported')\n`)
    const out = execFileSync(process.execPath, [entry], { encoding: 'utf-8', timeout: 30_000 })
    expect(out.trim()).toBe('imported')
  })
})
