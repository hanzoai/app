import { createServer, type ServerResponse } from 'node:http'
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import {
  context,
  copyOssAssets,
  createEsbuildOptions,
  renderHtml,
  writeOssRuntimeConfig,
} from './build.ts'
import {
  discoverLocalRuntime,
  handleApiRequest,
  parsePlacementPolicy,
  type RouterConfig,
} from './router.ts'
import type { OperationalPath } from './routes.ts'

const webDir = resolve(import.meta.dirname, '..')
const distDir = resolve(webDir, 'dist')
const PORT = Number(process.env.PORT || 3000)
const PLACEMENT = parsePlacementPolicy(process.env.HANZO_PLACEMENT, process.env.HANZO_MODE)
const AIR_GAPPED = process.env.HANZO_AIRGAPPED === '1' || process.env.HANZO_LOCAL_ONLY === '1'
const HYBRID_GRANT = process.env.HANZO_HYBRID_REMOTE_GRANT === '1'
const STARTED_AT = Date.now()

let requestsTotal = 0
let forbiddenTotal = 0

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
}

const clients = new Set<ServerResponse>()

function broadcastReload(): void {
  for (const res of clients) {
    res.write('data: reload\n\n')
  }
}

function handleOperational(res: ServerResponse, path: OperationalPath): void {
  if (path === '/metrics') {
    const uptimeSeconds = Math.floor((Date.now() - STARTED_AT) / 1000)
    const body = [
      '# HELP hanzo_app_web_up Whether the local proxy listener is running.',
      '# TYPE hanzo_app_web_up gauge',
      'hanzo_app_web_up 1',
      '# HELP hanzo_app_web_uptime_seconds Listener uptime in seconds.',
      '# TYPE hanzo_app_web_uptime_seconds gauge',
      `hanzo_app_web_uptime_seconds ${uptimeSeconds}`,
      '# HELP hanzo_app_web_requests_total Total HTTP requests handled.',
      '# TYPE hanzo_app_web_requests_total counter',
      `hanzo_app_web_requests_total ${requestsTotal}`,
      '# HELP hanzo_app_web_forbidden_routes_total Total rejected legacy-namespace requests.',
      '# TYPE hanzo_app_web_forbidden_routes_total counter',
      `hanzo_app_web_forbidden_routes_total ${forbiddenTotal}`,
      '',
    ].join('\n')
    res.writeHead(200, {
      'Content-Type': 'text/plain; version=0.0.4; charset=utf-8',
      'Cache-Control': 'no-store',
    })
    res.end(body)
    return
  }

  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(
    JSON.stringify(
      path === '/readyz'
        ? { ok: true, ready: true, service: 'hanzo-app-web' }
        : { ok: true, service: 'hanzo-app-web' },
    ),
  )
}

async function main(): Promise<void> {
  mkdirSync(join(distDir, 'assets'), { recursive: true })
  copyOssAssets()
  writeOssRuntimeConfig()

  const routerConfig: RouterConfig = {
    placement: PLACEMENT,
    airGapped: AIR_GAPPED,
    hybridRemoteGrant: HYBRID_GRANT,
    runtime: discoverLocalRuntime(process.env),
    onForbidden: () => {
      forbiddenTotal += 1
    },
  }

  const opts = createEsbuildOptions({ dev: true })
  opts.plugins = [
    ...(opts.plugins ?? []),
    {
      name: 'hanzo-oss-hmr-notify',
      setup(b) {
        b.onEnd((result) => {
          if (result.errors.length > 0) return
          const outputs = Object.entries(result.metafile?.outputs ?? {})
          const entryOut = outputs.find(([, meta]) =>
            meta.entryPoint?.replace(/\\/g, '/').endsWith('src/main.tsx'),
          )
          const cssEntries: string[] = []
          if (entryOut?.[1]?.cssBundle) {
            const cb = entryOut[1].cssBundle
            cssEntries.push(`/${cb.slice(cb.indexOf('assets/'))}`)
          }
          for (const [p] of outputs) {
            if (!p.endsWith('.css')) continue
            const rel = `/${p.slice(p.indexOf('assets/'))}`
            if (!rel.startsWith('/assets/chunks/') && !cssEntries.includes(rel)) {
              cssEntries.push(rel)
            }
          }
          writeFileSync(
            join(distDir, 'index.html'),
            renderHtml({ jsEntry: '/assets/main.js', cssEntries, devHmr: true }),
          )
          broadcastReload()
        })
      },
    },
  ]

  const ctx = await context(opts)
  await ctx.watch()

  const server = createServer((req, res) => {
    requestsTotal += 1
    const rawUrl = req.url || '/'
    const urlPath = rawUrl.split('?')[0] || '/'

    if (urlPath === '/__oss_hmr') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      })
      res.write(':\n\n')
      clients.add(res)
      req.on('close', () => clients.delete(res))
      return
    }

    if (urlPath === '/healthz' || urlPath === '/readyz' || urlPath === '/metrics') {
      handleOperational(res, urlPath)
      return
    }

    void handleApiRequest(req, res, routerConfig).then((handled) => {
      if (handled) return

      let filePath = join(distDir, urlPath === '/' ? 'index.html' : urlPath)
      if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
        filePath = join(distDir, 'index.html')
      }
      res.writeHead(200, {
        'Content-Type': MIME[extname(filePath)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      })
      createReadStream(filePath).pipe(res)
    })
  })

  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Hanzo App (OSS) running at http://127.0.0.1:${PORT}`)
    console.log(`  Placement: ${PLACEMENT}${AIR_GAPPED ? ' (air-gapped)' : ''}`)
    console.log('  Surface:   /v1/<svc>/* (discover via GET /v1/platform/capabilities)')
  })
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
