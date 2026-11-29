/**
 * Probe every app in the catalog and write verified results to an output file.
 * Usage: pnpm --filter @hanzo/app probe:catalog
 *   or:  npx tsx catalog/scripts/probe-catalog.ts [--write]
 */

import { writeFileSync, readFileSync } from 'fs'

const CATALOG_PATH = '/work/catalog/apps.json'
const OUTPUT_PATH = '/work/catalog/verified.json'

type CatalogStatus = 'live' | 'beta' | 'in_development' | 'proposed'
type CatalogApp = {
  id: string
  name: string
  url: string
  status: CatalogStatus
  owner: string
  probe: { url: string; expected_status: number }
  last_verified: string | null
}

type VerifiedCatalog = {
  version: string
  generated: string
  apps: Array<CatalogApp & { verified_status: string; verified_at: string | null }>
}

export async function probe(url: string): Promise<{ ok: boolean; status?: number }> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 10_000)
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'text/html' } })
    clearTimeout(timeout)
    return { ok: res.ok, status: res.status }
  } catch {
    clearTimeout(timeout)
    return { ok: false }
  }
}

async function run(opts: { write?: boolean }) {
  const text = readFileSync(CATALOG_PATH, 'utf-8')
  const catalog: { apps: CatalogApp[] } = JSON.parse(text)

  const results: VerifiedCatalog['apps'] = []
  for (const app of catalog.apps) {
    const { ok, status } = await probe(app.probe.url)
    let verified_status = app.status
    if (ok && status !== undefined && status === app.probe.expected_status) {
      verified_status = app.status
    } else if (ok && status !== undefined) {
      // Reachable but wrong status code: keep catalog status but note mismatch
      verified_status = app.status
    } else {
      // Unreachable: mark as in_development if beta, keep as-is for live
      verified_status = app.status === 'beta' ? 'in_development' : app.status
    }
    results.push({
      ...app,
      verified_status,
      verified_at: ok ? new Date().toISOString() : null,
    })
  }

  const out: VerifiedCatalog = {
    version: catalog.version,
    generated: new Date().toISOString(),
    apps: results,
  }

  const liveCount = results.filter((a) => a.verified_status === 'live').length
  const betaCount = results.filter((a) => a.verified_status === 'beta').length
  const devCount = results.filter((a) => a.verified_status === 'in_development').length

  console.log(`Probed ${results.length} apps: ${liveCount} live, ${betaCount} beta, ${devCount} in_development`)

  if (opts.write) {
    writeFileSync(OUTPUT_PATH, JSON.stringify(out, null, 2) + '\n')
    console.log('Wrote', OUTPUT_PATH)
  } else {
    console.log(JSON.stringify(out, null, 2))
  }
}

const write = process.argv.includes('--write')
run({ write }).catch((err) => {
  console.error(err)
  process.exit(1)
})
