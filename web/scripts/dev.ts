import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import {
  context,
  copyOssAssets,
  createEsbuildOptions,
  renderHtml,
  writeOssRuntimeConfig,
} from './build.ts'

const webDir = resolve(import.meta.dirname, '..')
const distDir = resolve(webDir, 'dist')
const PORT = Number(process.env.PORT || 3000)
const MODE = (process.env.HANZO_MODE || 'auto').toLowerCase()
const HANZOD_URL = new URL(process.env.HANZOD_URL || 'http://127.0.0.1:3690')
const ENGINE_URL = new URL(process.env.HANZO_ENGINE_URL || 'http://127.0.0.1:1234')
const CLOUD_API_URL = new URL(process.env.HANZO_API_URL || 'https://api.hanzo.ai')
const IAM_URL = process.env.HANZO_IAM_URL || 'https://hanzo.ai'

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

async function probeJson(url: string, timeoutMs = 800): Promise<{ online: boolean; data: unknown }> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const r = await fetch(url, { signal: ctrl.signal })
    if (!r.ok) return { online: false, data: null }
    const data = await r.json().catch(() => ({}))
    return { online: true, data }
  } catch {
    return { online: false, data: null }
  } finally {
    clearTimeout(timer)
  }
}

function proxyRequest(
  req: IncomingMessage,
  res: ServerResponse,
  target: URL,
  upstreamPath: string,
  onUpstreamError?: () => void,
): void {
  const upstream = target.protocol === 'https:' ? httpsRequest : httpRequest
  const headers = { ...req.headers, host: target.host }
  delete headers.origin
  delete headers.referer

  const proxyReq = upstream(
    {
      hostname: target.hostname,
      port: target.port || (target.protocol === 'https:' ? 443 : 80),
      path: upstreamPath,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers)
      proxyRes.pipe(res)
    },
  )
  proxyReq.on('error', (err) => {
    if (onUpstreamError) {
      onUpstreamError()
      return
    }
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(
        JSON.stringify({
          error: `Upstream unreachable at ${target.origin}`,
          detail: err.message,
          hint: 'Start local `hanzod` (port 3690), `hanzo engine` (port 1234), or sign in via https://hanzo.ai.',
        }),
      )
    }
  })
  req.pipe(proxyReq)
}

async function handleHealthProbe(res: ServerResponse): Promise<void> {
  const [hanzod, engine] = await Promise.all([
    probeJson(`${HANZOD_URL.origin}/v1/health`),
    probeJson(`${ENGINE_URL.origin}/v1/models`),
  ])
  const engineData = engine.data as { data?: Array<{ id?: string }> } | null
  const models = Array.isArray(engineData?.data)
    ? engineData.data.map((m) => String(m?.id ?? '')).filter(Boolean)
    : []
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(
    JSON.stringify({
      mode: MODE,
      hanzod: { url: HANZOD_URL.origin, online: hanzod.online, info: hanzod.data },
      engine: { url: ENGINE_URL.origin, online: engine.online, models },
      cloud: { apiUrl: CLOUD_API_URL.origin, iamUrl: IAM_URL },
    }),
  )
}

async function main(): Promise<void> {
  mkdirSync(join(distDir, 'assets'), { recursive: true })
  copyOssAssets()
  writeOssRuntimeConfig()

  const opts = createEsbuildOptions({ dev: true })
  opts.plugins = [
    ...(opts.plugins ?? []),
    {
      name: 'hanzo-oss-hmr-notify',
      setup(b) {
        b.onEnd((result) => {
          if (result.errors.length > 0) return
          const outputs = Object.entries(result.metafile?.outputs ?? {})
          const entryOut = outputs.find(([, meta]) => meta.entryPoint?.replace(/\\/g, '/').endsWith('src/main.tsx'))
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

    if (urlPath === '/__local/health') {
      void handleHealthProbe(res)
      return
    }

    if (urlPath.startsWith('/__local/engine/')) {
      proxyRequest(req, res, ENGINE_URL, rawUrl.slice('/__local/engine'.length) || '/')
      return
    }

    if (urlPath.startsWith('/__local/hanzod/')) {
      proxyRequest(req, res, HANZOD_URL, rawUrl.slice('/__local/hanzod'.length) || '/')
      return
    }

    if (urlPath.startsWith('/__cloud/')) {
      proxyRequest(req, res, CLOUD_API_URL, rawUrl.slice('/__cloud'.length) || '/')
      return
    }

    if (urlPath.startsWith('/v1/') || urlPath === '/v1' || urlPath.startsWith('/zap/')) {
      const hasBearer = Boolean(req.headers.authorization?.startsWith('Bearer '))
      if (MODE === 'cloud' || (MODE !== 'local' && hasBearer)) {
        proxyRequest(req, res, CLOUD_API_URL, rawUrl)
        return
      }
      // Sovereign local mode: prefer local hanzod, then local hanzo engine for /v1/models & chat.
      const isInferencePath = urlPath === '/v1/models' || urlPath === '/v1/chat/completions'
      proxyRequest(req, res, HANZOD_URL, rawUrl, () => {
        if (isInferencePath) {
          proxyRequest(req, res, ENGINE_URL, rawUrl, () => {
            if (MODE === 'auto') {
              proxyRequest(req, res, CLOUD_API_URL, rawUrl)
            } else if (!res.headersSent) {
              res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(
                JSON.stringify({
                  error: 'No local backend running in HANZO_MODE=local',
                  hanzod: HANZOD_URL.origin,
                  engine: ENGINE_URL.origin,
                }),
              )
            }
          })
          return
        }
        if (MODE === 'auto') {
          proxyRequest(req, res, CLOUD_API_URL, rawUrl)
        } else if (!res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify({ error: `hanzod unreachable at ${HANZOD_URL.origin}` }))
        }
      })
      return
    }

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

  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Hanzo App (OSS) running at http://127.0.0.1:${PORT}`)
    console.log(`  Mode:   ${MODE} (switchable in UI or via HANZO_MODE=local|cloud|auto)`)
    console.log(`  Local:  hanzod=${HANZOD_URL.origin} · engine=${ENGINE_URL.origin}`)
    console.log(`  Cloud:  api=${CLOUD_API_URL.origin} · login=${IAM_URL}`)
  })
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
