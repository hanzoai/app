import { createServer, type RequestListener, type Server } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildCapabilities,
  handleApiRequest,
  parsePlacementPolicy,
  type RouterConfig,
} from './router.ts'

const servers: Server[] = []

function listenServer(handler: RequestListener): Promise<{ url: URL; server: Server }> {
  return new Promise((resolvePromise) => {
    const srv = createServer(handler)
    servers.push(srv)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      resolvePromise({ url: new URL(`http://127.0.0.1:${port}`), server: srv })
    })
  })
}

afterEach(async () => {
  while (servers.length > 0) {
    const s = servers.pop()!
    await new Promise<void>((r) => s.close(() => r()))
  }
})

describe('P0/P1 canonical /v1/<svc> router & placement enforcement', () => {
  it('defaults legacy auto/local modes fail-closed to private placement', () => {
    expect(parsePlacementPolicy(undefined, 'auto')).toBe('private')
    expect(parsePlacementPolicy(undefined, 'local')).toBe('private')
    expect(parsePlacementPolicy('sovereign', 'cloud')).toBe('sovereign')
    expect(parsePlacementPolicy('hybrid')).toBe('hybrid')
    expect(parsePlacementPolicy('cloud')).toBe('cloud')
  })

  it('rejects legacy /__local/* and /__cloud/* topology routes with 410 problem+json', async () => {
    const cfg: RouterConfig = {
      placement: 'private',
      runtime: { hanzodUrl: null, engineUrl: null, cloudApiUrl: null },
    }
    const { url } = await listenServer((req, res) => {
      void handleApiRequest(req, res, cfg)
    })

    for (const badPath of ['/__local/health', '/__local/engine/v1/models', '/__cloud/v1/models']) {
      const r = await fetch(`${url.origin}${badPath}`)
      expect(r.status).toBe(410)
      expect(r.headers.get('content-type')).toContain('application/problem+json')
      const body = (await r.json()) as { code: string }
      expect(body.code).toBe('topology_route_removed')
    }
  })

  it('rejects flat legacy /v1/* routes and returns structured 404 JSON on unknown /v1/* without proxying', async () => {
    let upstreamHits = 0
    const upstream = await listenServer((_req, res) => {
      upstreamHits += 1
      res.writeHead(200)
      res.end('should-not-be-called')
    })
    const cfg: RouterConfig = {
      placement: 'private',
      runtime: { hanzodUrl: upstream.url, engineUrl: upstream.url, cloudApiUrl: upstream.url },
    }
    const { url } = await listenServer((req, res) => {
      void handleApiRequest(req, res, cfg)
    })

    for (const flatPath of ['/v1/health', '/v1/capabilities', '/v1/models', '/v1/chat/completions']) {
      const r = await fetch(`${url.origin}${flatPath}`)
      expect(r.status).toBe(404)
      expect(r.headers.get('content-type')).toContain('application/problem+json')
      const body = (await r.json()) as { code: string }
      expect(body.code).toBe('unsupported_api_prefix')
    }

    const r = await fetch(`${url.origin}/v1/internal/admin/secret`)
    expect(r.status).toBe(404)
    expect(r.headers.get('content-type')).toContain('application/problem+json')
    const body = (await r.json()) as { code: string }
    expect(body.code).toBe('operation_not_found')
    expect(upstreamHits).toBe(0)
  })

  it('P0: Bearer token presence NEVER authorizes cloud execution in private placement', async () => {
    let cloudHits = 0
    const enginePaths: string[] = []
    const cloud = await listenServer((_req, res) => {
      cloudHits += 1
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ source: 'cloud' }))
    })
    const localEngine = await listenServer((req, res) => {
      enginePaths.push(req.url || '')
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: 'local-private' } }] }))
    })

    const cfg: RouterConfig = {
      placement: 'private',
      runtime: { hanzodUrl: null, engineUrl: localEngine.url, cloudApiUrl: cloud.url },
    }
    const { url } = await listenServer((req, res) => {
      void handleApiRequest(req, res, cfg)
    })

    const r = await fetch(`${url.origin}/v1/ai/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer hk-live-user-token-must-not-trigger-cloud',
      },
      body: JSON.stringify({ model: 'zen', messages: [{ role: 'user', content: 'hi' }] }),
    })

    expect(r.status).toBe(200)
    // Direct standalone engine target receives rewritten OpenAI-compatible path
    expect(enginePaths).toEqual(['/v1/chat/completions'])
    expect(cloudHits).toBe(0)
  })

  it('P0: fails closed on local failure without silent cloud fallback even with Bearer token', async () => {
    let cloudHits = 0
    const cloud = await listenServer((_req, res) => {
      cloudHits += 1
      res.writeHead(200)
      res.end('{}')
    })

    // Unreachable local port (closed immediately)
    const closedLocal = new URL('http://127.0.0.1:1')
    const cfg: RouterConfig = {
      placement: 'private',
      runtime: { hanzodUrl: closedLocal, engineUrl: closedLocal, cloudApiUrl: cloud.url },
    }
    const { url } = await listenServer((req, res) => {
      void handleApiRequest(req, res, cfg)
    })

    const r = await fetch(`${url.origin}/v1/ai/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer some-token',
      },
      body: JSON.stringify({ model: 'zen', messages: [{ role: 'user', content: 'hi' }] }),
    })

    expect(r.status).toBe(503)
    expect(cloudHits).toBe(0)
    const err = (await r.json()) as { code: string }
    expect(err.code).toBe('runtime_unavailable')
  })

  it('P0: buffers request body once so fallback between local engine -> local hanzod preserves canonical /v1/ai/* path, exact payload, and SSE stream', async () => {
    const receivedBodies: string[] = []
    const receivedPaths: string[] = []
    const hanzod = await listenServer((req, res) => {
      receivedPaths.push(req.url || '')
      const chunks: Buffer[] = []
      req.on('data', (c) => chunks.push(Buffer.from(c)))
      req.on('end', () => {
        receivedBodies.push(Buffer.concat(chunks).toString('utf8'))
        res.writeHead(200, { 'Content-Type': 'text/event-stream' })
        res.write('data: {"choices":[{"delta":{"content":"streamed-ok"}}]}\n\n')
        res.end('data: [DONE]\n\n')
      })
    })

    const cfg: RouterConfig = {
      placement: 'private',
      runtime: {
        engineUrl: new URL('http://127.0.0.1:1'), // refuses connection before reading body
        hanzodUrl: hanzod.url,
        cloudApiUrl: null,
      },
    }
    const { url } = await listenServer((req, res) => {
      void handleApiRequest(req, res, cfg)
    })

    const payload = JSON.stringify({
      model: 'zen4-nano',
      messages: [{ role: 'user', content: 'preserve-my-body' }],
      stream: true,
    })
    const r = await fetch(`${url.origin}/v1/ai/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    })

    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toContain('text/event-stream')
    const sse = await r.text()
    expect(sse).toContain('streamed-ok')
    expect(receivedPaths).toEqual(['/v1/ai/chat/completions'])
    expect(receivedBodies).toEqual([payload])
  })

  it('P1: GET /v1/platform/capabilities and /v1/platform/health return state with zero internal ports or URLs', async () => {
    const cfg: RouterConfig = {
      placement: 'private',
      runtime: {
        hanzodUrl: new URL('http://127.0.0.1:3690'),
        engineUrl: new URL('http://127.0.0.1:1234'),
        cloudApiUrl: new URL('https://api.hanzo.ai'),
      },
      probeFn: async (target) => ({ ok: target.includes('1234'), data: {} }),
    }
    const caps = await buildCapabilities(cfg)
    const serialized = JSON.stringify(caps)
    expect(serialized).not.toContain('3690')
    expect(serialized).not.toContain('1234')
    expect(serialized).not.toContain('127.0.0.1')
    expect(serialized).not.toContain('api.hanzo.ai')
    expect(caps.api_version).toBe('1')
    expect(caps.placement).toBe('private')
    expect(caps.capabilities.chat).toEqual({ available: true, streaming: true })
    expect(caps.capabilities.billing).toEqual({ available: false, reason: 'offline' })

    const { url } = await listenServer((req, res) => {
      void handleApiRequest(req, res, cfg)
    })

    const capRes = await fetch(`${url.origin}/v1/platform/capabilities`)
    expect(capRes.status).toBe(200)
    const capText = await capRes.text()
    expect(capText).not.toContain('3690')
    expect(capText).not.toContain('1234')
    expect(capText).not.toContain('127.0.0.1')

    const healthRes = await fetch(`${url.origin}/v1/platform/health`)
    expect(healthRes.status).toBe(200)
    const healthText = await healthRes.text()
    expect(healthText).not.toContain('3690')
    expect(healthText).not.toContain('1234')
    expect(healthText).not.toContain('127.0.0.1')
    const healthJson = JSON.parse(healthText) as { ok: boolean; status: string; api_version: string; placement: string }
    expect(healthJson).toEqual({ ok: true, status: 'ok', api_version: '1', placement: 'private' })
  })
})
