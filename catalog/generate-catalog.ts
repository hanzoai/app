import { CATALOG_99 } from '../pkg/app/src/lib/catalog99.ts'

function mapStatus(status: 'live' | 'beta'): 'live' | 'beta' | 'in_development' | 'proposed' {
  return status === 'live' ? 'live' : 'beta'
}

/**
 * Extract owner from source repos. Prefer hanzoai/hanzo-inc repos.
 * If none found, use first repo's owner. If no source or ownerless names, "unassigned".
 */
function extractOwner(app: typeof CATALOG_99[0]): string {
  for (const repo of app.source) {
    const m = repo.match(/^(hanzoai|hanzo-inc)\//)
    if (m) return m[1]
  }
  for (const repo of app.source) {
    if (repo.includes('/')) return repo.split('/')[0]
  }
  return 'unassigned'
}

function generateProbe(app: typeof CATALOG_99[0]): { url: string; expected_status: number } {
  const workspaceRoute = (app as any).workspaceRoute
  if (app.status === 'live' && workspaceRoute && workspaceRoute.startsWith('/')) {
    return { url: `https://hanzo.app${workspaceRoute}`, expected_status: 200 }
  }
  return { url: app.siteUrl, expected_status: 200 }
}

const catalog = {
  version: '1.0.0',
  generated: new Date().toISOString(),
  apps: CATALOG_99.map(app => ({
    id: app.id,
    name: app.name,
    url: app.siteUrl,
    status: mapStatus(app.status),
    owner: extractOwner(app),
    probe: generateProbe(app),
    last_verified: null,
    suite: app.suite,
    hip: app.hip,
    tier: app.tier,
    number: app.number
  }))
}

const fs = await import('fs')
fs.writeFileSync('/work/catalog/apps.json', JSON.stringify(catalog, null, 2) + '\n')
console.log('Wrote /work/catalog/apps.json with', catalog.apps.length, 'apps')
