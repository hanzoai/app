/**
 * Probe every app in the catalog and record what the probes found.
 *
 * Usage: pnpm --filter @hanzo/app probe:catalog
 *   or:  node catalog/scripts/probe-catalog.ts [--write] [--catalog <path>] [--out <path>]
 *
 * Reads catalog/apps.json (never rewrites it) and, with --write, records:
 *   catalog/verified.json  one row per app: declared status, probe result,
 *                          effective status, last_verified
 *   catalog/counts.json    live/beta counts generated from those rows, for
 *                          hanzo.ai and hanzo.ai/pricing to render
 *
 * Rules:
 *   - a probe passes only when it answers the catalog's expected_status
 *   - a passing probe sets last_verified to the probe time
 *   - a failing probe keeps the previous last_verified and is recorded as failed
 *   - a live app whose probe fails is no longer live (effective status beta)
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export type CatalogStatus = 'live' | 'beta' | 'in_development' | 'proposed'

export type CatalogApp = {
  id: string
  name: string
  url: string
  status: CatalogStatus
  owner: string
  probe: { url: string; expected_status: number }
  last_verified: string | null
  [key: string]: unknown
}

export type Catalog = {
  version: string
  generated: string
  apps: CatalogApp[]
}

export type ProbeResult = { ok: boolean; status?: number; error?: string }

export type VerifiedApp = CatalogApp & {
  declared_status: CatalogStatus
  probe_result: 'passing' | 'failing'
  probe_http_status: number | null
  probe_error: string | null
  probed_at: string
}

export type VerifiedCatalog = {
  version: string
  generated: string
  probed_at: string
  apps: VerifiedApp[]
}

export type CatalogCounts = {
  generated: string
  source: 'catalog/verified.json' | 'catalog/apps.json'
  probed_at: string | null
  total: number
  live: number
  beta: number
  in_development: number
  proposed: number
  failing_probes: number | null
  unverified: number
  missing_owner: number
  label: string
}

export const CATALOG_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const CATALOG_PATH = join(CATALOG_DIR, 'apps.json')
export const VERIFIED_PATH = join(CATALOG_DIR, 'verified.json')
export const COUNTS_PATH = join(CATALOG_DIR, 'counts.json')
export const COUNTS_MODULE_PATH = join(CATALOG_DIR, '..', 'pkg', 'app', 'src', 'lib', 'catalogCounts.ts')

export const PROBE_TIMEOUT_MS = 10_000

export async function probe(url: string, timeoutMs = PROBE_TIMEOUT_MS): Promise<ProbeResult> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { Accept: 'text/html', 'User-Agent': 'hanzo-catalog-probe' },
    })
    return { ok: res.ok, status: res.status }
  } catch (err) {
    const aborted = err instanceof Error && err.name === 'AbortError'
    return { ok: false, error: aborted ? `timeout after ${timeoutMs} ms` : String(err instanceof Error ? err.message : err) }
  } finally {
    clearTimeout(timeout)
  }
}

/** A probe passes only when it answers the status the catalog expects. */
export function probePassed(app: CatalogApp, result: ProbeResult): boolean {
  return result.status !== undefined && result.status === app.probe.expected_status
}

export function verifyApp(app: CatalogApp, result: ProbeResult, probedAt: string): VerifiedApp {
  const passed = probePassed(app, result)
  let status = app.status
  if (!passed && app.status === 'live') status = 'beta'
  let error: string | null = null
  if (!passed) {
    error = result.status !== undefined
      ? `expected ${app.probe.expected_status}, got ${result.status}`
      : result.error ?? 'unreachable'
  }
  return {
    ...app,
    declared_status: app.status,
    status,
    probe_result: passed ? 'passing' : 'failing',
    probe_http_status: result.status ?? null,
    probe_error: error,
    probed_at: probedAt,
    last_verified: passed ? probedAt : app.last_verified ?? null,
  }
}

export async function verifyCatalog(
  catalog: Catalog,
  opts: { concurrency?: number; now?: () => Date; probeFn?: (url: string) => Promise<ProbeResult> } = {},
): Promise<VerifiedCatalog> {
  const concurrency = Math.max(1, opts.concurrency ?? 8)
  const probeFn = opts.probeFn ?? ((url: string) => probe(url))
  const probedAt = (opts.now ?? (() => new Date()))().toISOString()
  const apps: VerifiedApp[] = new Array(catalog.apps.length)
  let next = 0
  async function worker() {
    while (next < catalog.apps.length) {
      const i = next++
      const app = catalog.apps[i]
      let result: ProbeResult
      try {
        result = await probeFn(app.probe.url)
      } catch (err) {
        result = { ok: false, error: String(err instanceof Error ? err.message : err) }
      }
      apps[i] = verifyApp(app, result, probedAt)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, catalog.apps.length) }, worker))
  return { version: catalog.version, generated: probedAt, probed_at: probedAt, apps }
}

type CountableApp = { status: CatalogStatus; owner?: string; last_verified?: string | null; probe_result?: string }

/** Live/beta counts from catalog rows (verified rows when available). */
export function countApps(
  apps: CountableApp[],
  meta: { source: CatalogCounts['source']; probed_at: string | null; now?: Date },
): CatalogCounts {
  const count = (s: CatalogStatus) => apps.filter((a) => a.status === s).length
  const live = count('live')
  const beta = count('beta')
  return {
    generated: (meta.now ?? new Date()).toISOString(),
    source: meta.source,
    probed_at: meta.probed_at,
    total: apps.length,
    live,
    beta,
    in_development: count('in_development'),
    proposed: count('proposed'),
    failing_probes: meta.source === 'catalog/verified.json'
      ? apps.filter((a) => a.probe_result === 'failing').length
      : null,
    unverified: apps.filter((a) => !a.last_verified).length,
    missing_owner: apps.filter((a) => !a.owner || a.owner === 'unassigned').length,
    label: `${live} live, ${beta} beta`,
  }
}

/**
 * verified.json, pretty-printed except each app row on one line, so the record
 * stays well under 1,000 lines for all 99 apps and diffs read one app per line.
 */
export function formatVerified(verified: VerifiedCatalog): string {
  const { apps, ...head } = verified
  const lines = JSON.stringify(head, null, 2).slice(0, -2).split('\n')
  lines[lines.length - 1] += ','
  lines.push('  "apps": [')
  apps.forEach((a, i) => lines.push('    ' + JSON.stringify(a) + (i < apps.length - 1 ? ',' : '')))
  lines.push('  ]', '}', '')
  return lines.join('\n')
}

/**
 * The @hanzo/app module hanzo.ai and hanzo.ai/pricing import for the live/beta
 * counts, so the numbers on the site are generated from the catalog.
 */
export function formatCountsModule(counts: CatalogCounts): string {
  return [
    '/**',
    ' * GENERATED by catalog/scripts/probe-catalog.ts from catalog/apps.json and the',
    ' * scheduled probe (catalog/verified.json). Do not edit by hand.',
    ' *',
    ' * The live/beta counts hanzo.ai and hanzo.ai/pricing show come from here.',
    ' */',
    '',
    'export type AppCatalogCounts = {',
    '  generated: string',
    "  source: 'catalog/verified.json' | 'catalog/apps.json'",
    '  probed_at: string | null',
    '  total: number',
    '  live: number',
    '  beta: number',
    '  in_development: number',
    '  proposed: number',
    '  failing_probes: number | null',
    '  unverified: number',
    '  missing_owner: number',
    '  /** "<live> live, <beta> beta", ready to render. */',
    '  label: string',
    '}',
    '',
    'export const APP_CATALOG_COUNTS: AppCatalogCounts = ' + JSON.stringify(counts, null, 2),
    '',
    '/** The live/beta counts generated from the verified app catalog. */',
    'export function appCatalogCounts(): AppCatalogCounts {',
    '  return APP_CATALOG_COUNTS',
    '}',
    '',
  ].join('\n')
}

export function readCatalog(path = CATALOG_PATH): Catalog {
  return JSON.parse(readFileSync(path, 'utf-8')) as Catalog
}

function argValue(argv: string[], flag: string): string | undefined {
  const i = argv.indexOf(flag)
  return i >= 0 ? argv[i + 1] : undefined
}

async function main(argv: string[]) {
  const catalogPath = argValue(argv, '--catalog') ?? CATALOG_PATH
  const outPath = argValue(argv, '--out') ?? VERIFIED_PATH
  const countsPath = argValue(argv, '--counts') ?? COUNTS_PATH
  const catalog = readCatalog(catalogPath)

  // Carry forward last_verified from the previous verification, if there is one.
  if (existsSync(outPath)) {
    try {
      const prev = JSON.parse(readFileSync(outPath, 'utf-8')) as VerifiedCatalog
      const seen = new Map(prev.apps.map((a) => [a.id, a.last_verified]))
      for (const app of catalog.apps) {
        const last = seen.get(app.id)
        if (!app.last_verified && last) app.last_verified = last
      }
    } catch {
      // an unreadable previous record is ignored; this run records afresh
    }
  }

  const verified = await verifyCatalog(catalog)
  const counts = countApps(verified.apps, {
    source: 'catalog/verified.json',
    probed_at: verified.probed_at,
    now: new Date(verified.probed_at),
  })

  const failing = verified.apps.filter((a) => a.probe_result === 'failing')
  console.log(`Probed ${verified.apps.length} apps: ${counts.label}, ${failing.length} failing probe(s)`)
  for (const a of failing) console.log(`  failing: ${a.id} (${a.probe.url}): ${a.probe_error}`)

  if (argv.includes('--write')) {
    writeFileSync(outPath, formatVerified(verified))
    writeFileSync(countsPath, JSON.stringify(counts, null, 2) + '\n')
    const modulePath = argValue(argv, '--module') ?? COUNTS_MODULE_PATH
    if (existsSync(dirname(modulePath))) {
      writeFileSync(modulePath, formatCountsModule(counts))
      console.log('Wrote', modulePath)
    }
    console.log('Wrote', outPath)
    console.log('Wrote', countsPath)
  } else {
    console.log(JSON.stringify(counts, null, 2))
  }
}

function isEntryPoint(): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  try {
    return resolve(entry) === fileURLToPath(import.meta.url)
  } catch {
    return false
  }
}

// Importing this module (tests) must not probe anything or exit the process.
if (isEntryPoint()) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
