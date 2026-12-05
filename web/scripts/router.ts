import { existsSync, readFileSync } from 'node:fs'
import { request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { matchForbiddenRoute, rewriteAiPathForEngine } from './routes.ts'

/**
 * Placement policy vocabulary aligned with HIP-0510 / HIP-0119.
 *
 * - `private`   : Owner/org-controlled local/private infrastructure only (default).
 * - `sovereign` : Every processing hop constrained to authorized sovereign infrastructure.
 * - `hybrid`    : Private infrastructure plus explicitly granted remote execution.
 * - `cloud`     : Authorized managed/remote cloud providers.
 */
export type PlacementPolicy = 'private' | 'sovereign' | 'hybrid' | 'cloud'

export interface CapabilityEntry {
  readonly available: boolean
  readonly streaming?: boolean
  readonly reason?: string
}

export interface CapabilitiesResponse {
  readonly api_version: '1'
  readonly placement: PlacementPolicy
  readonly capabilities: {
    readonly chat: CapabilityEntry
    readonly embeddings: CapabilityEntry
    readonly storage: CapabilityEntry
    readonly agents: CapabilityEntry
    readonly browser: CapabilityEntry
    readonly meet: CapabilityEntry
    readonly billing: CapabilityEntry
  }
}

export interface DiscoveredRuntime {
  readonly hanzodUrl: URL | null
  readonly engineUrl: URL | null
  readonly cloudApiUrl: URL | null
}

export interface RegisteredOperation {
  readonly id: string
  readonly service: string
  readonly samplePath: string
  readonly methods: readonly string[]
  readonly match: (pathname: string) => boolean
  readonly kind: 'ai' | 'node' | 'runtime' | 'eval' | 'storage' | 'service'
  readonly mutating: boolean
  readonly streaming: boolean
}

export interface RouterConfig {
  readonly placement: PlacementPolicy
  readonly airGapped?: boolean
  readonly hybridRemoteGrant?: boolean
  readonly maxBodyBytes?: number
  readonly runtime: DiscoveredRuntime
  readonly probeFn?: (url: string, timeoutMs?: number) => Promise<{ ok: boolean; data: unknown }>
  readonly onForbidden?: () => void
}

const DEFAULT_MAX_BODY_BYTES = 16 * 1024 * 1024

/**
 * Authoritative registered operation table for the local OSS runner `/v1/<svc>` surface.
 * Every operation uses the canonical `/v1/<svc>/<op>` namespace (HIP-0119 / HIP-0128).
 * No arbitrary path proxying is permitted outside registered operations.
 */
export const REGISTERED_OPERATIONS: readonly RegisteredOperation[] = [
  {
    id: 'ai.models.list',
    service: 'ai',
    samplePath: '/v1/ai/models',
    methods: ['GET'],
    match: (p) => p === '/v1/ai/models',
    kind: 'ai',
    mutating: false,
    streaming: false,
  },
  {
    id: 'ai.chat.completions',
    service: 'ai',
    samplePath: '/v1/ai/chat/completions',
    methods: ['POST'],
    match: (p) => p === '/v1/ai/chat/completions',
    kind: 'ai',
    mutating: true,
    streaming: true,
  },
  {
    id: 'ai.embeddings.create',
    service: 'ai',
    samplePath: '/v1/ai/embeddings',
    methods: ['POST'],
    match: (p) => p === '/v1/ai/embeddings',
    kind: 'ai',
    mutating: false,
    streaming: false,
  },
  {
    id: 'ai.decisions.create',
    service: 'ai',
    samplePath: '/v1/ai/decisions',
    methods: ['POST'],
    match: (p) => p === '/v1/ai/decisions',
    kind: 'ai',
    mutating: false,
    streaming: false,
  },
  {
    id: 'ai.catalog',
    service: 'ai',
    samplePath: '/v1/ai/catalog',
    methods: ['GET', 'POST'],
    match: (p) => p === '/v1/ai/catalog' || p.startsWith('/v1/ai/catalog/'),
    kind: 'ai',
    mutating: true,
    streaming: false,
  },
  {
    id: 'node.surface',
    service: 'node',
    samplePath: '/v1/node/health',
    methods: ['GET', 'POST', 'PUT', 'PATCH'],
    match: (p) =>
      p === '/v1/node' ||
      p === '/v1/node/health' ||
      p === '/v1/node/worker' ||
      p === '/v1/node/upstream' ||
      p === '/v1/node/tee',
    kind: 'node',
    mutating: true,
    streaming: false,
  },
  {
    id: 'agents.sessions',
    service: 'agents',
    samplePath: '/v1/agents/sessions',
    methods: ['GET', 'POST'],
    match: (p) => p === '/v1/agents/sessions' || /^\/v1\/agents\/sessions\/[A-Za-z0-9._-]+$/.test(p),
    kind: 'runtime',
    mutating: true,
    streaming: false,
  },
  {
    id: 'storage.objects',
    service: 'storage',
    samplePath: '/v1/storage/objects',
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    match: (p) => p === '/v1/storage' || p.startsWith('/v1/storage/'),
    kind: 'storage',
    mutating: true,
    streaming: false,
  },
  {
    id: 'eval.surface',
    service: 'eval',
    samplePath: '/v1/eval/datasets',
    methods: ['GET', 'POST'],
    match: (p) =>
      p === '/v1/eval/datasets' ||
      /^\/v1\/eval\/datasets\/[A-Za-z0-9._-]+(\/items)?$/.test(p) ||
      p === '/v1/eval/runs' ||
      p === '/v1/eval/scores',
    kind: 'eval',
    mutating: true,
    streaming: false,
  },
  {
    id: 'research.surface',
    service: 'research',
    samplePath: '/v1/research/health',
    methods: ['GET', 'POST'],
    match: (p) =>
      p === '/v1/research/health' ||
      p === '/v1/research/runs' ||
      /^\/v1\/research\/runs\/[A-Za-z0-9._-]+$/.test(p),
    kind: 'runtime',
    mutating: true,
    streaming: false,
  },
  {
    id: 'iam.surface',
    service: 'iam',
    samplePath: '/v1/iam/me',
    methods: ['GET', 'POST'],
    match: (p) =>
      p === '/v1/iam' ||
      p === '/v1/iam/me' ||
      p === '/v1/iam/list' ||
      p === '/v1/iam/token' ||
      p === '/v1/iam/preferences',
    kind: 'service',
    mutating: true,
    streaming: false,
  },
  {
    id: 'kms.surface',
    service: 'kms',
    samplePath: '/v1/kms/keys',
    methods: ['GET', 'POST'],
    match: (p) => p === '/v1/kms/keys' || /^\/v1\/kms\/keys\/[A-Za-z0-9._-]+$/.test(p),
    kind: 'service',
    mutating: true,
    streaming: false,
  },
  {
    id: 'billing.surface',
    service: 'billing',
    samplePath: '/v1/billing/usage',
    methods: ['GET'],
    match: (p) => p === '/v1/billing/usage' || p === '/v1/billing/status',
    kind: 'service',
    mutating: false,
    streaming: false,
  },
]

export function parsePlacementPolicy(raw?: string, legacyMode?: string): PlacementPolicy {
  const explicit = (raw ?? '').trim().toLowerCase()
  if (explicit === 'private' || explicit === 'sovereign' || explicit === 'hybrid' || explicit === 'cloud') {
    return explicit
  }
  const mode = (legacyMode ?? '').trim().toLowerCase()
  if (mode === 'cloud') return 'cloud'
  // Legacy `local` and `auto` both default fail-closed to `private` — never implicit cloud.
  return 'private'
}

/**
 * Centralized native runtime discovery (env overrides + `~/.hanzo/runtime.json`).
 * Returned URLs remain strictly server-side and MUST NOT be sent to browsers.
 */
export function discoverLocalRuntime(env: NodeJS.ProcessEnv = process.env): DiscoveredRuntime {
  let fileCfg: { hanzodUrl?: string; engineUrl?: string; cloudApiUrl?: string } = {}
  try {
    const runtimeFile = join(homedir(), '.hanzo', 'runtime.json')
    if (existsSync(runtimeFile)) {
      fileCfg = JSON.parse(readFileSync(runtimeFile, 'utf8')) as typeof fileCfg
    }
  } catch {
    // ignore unreadable local descriptor
  }

  const parseUrl = (val?: string): URL | null => {
    const trimmed = (val ?? '').trim()
    if (!trimmed) return null
    try {
      return new URL(trimmed)
    } catch {
      return null
    }
  }

  return {
    hanzodUrl: parseUrl(env.HANZOD_URL || fileCfg.hanzodUrl || 'http://127.0.0.1:3690'),
    engineUrl: parseUrl(env.HANZO_ENGINE_URL || fileCfg.engineUrl || 'http://127.0.0.1:1234'),
    cloudApiUrl: parseUrl(env.HANZO_API_URL || fileCfg.cloudApiUrl || 'https://api.hanzo.ai'),
  }
}

export function writeProblemJson(
  res: ServerResponse,
  status: number,
  code: string,
  title: string,
  detail: string,
): void {
  if (res.headersSent) return
  res.writeHead(status, {
    'Content-Type': 'application/problem+json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(
    JSON.stringify({
      type: `https://hanzo.ai/errors/${code}`,
      title,
      status,
      code,
      detail,
    }),
  )
}

export async function defaultProbe(url: string, timeoutMs = 800): Promise<{ ok: boolean; data: unknown }> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const r = await fetch(url, { signal: ctrl.signal })
    if (!r.ok) return { ok: false, data: null }
    const data = await r.json().catch(() => ({}))
    return { ok: true, data }
  } catch {
    return { ok: false, data: null }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Compute `GET /v1/platform/capabilities` without leaking internal ports, URLs, hostnames, or credentials.
 */
export async function buildCapabilities(cfg: RouterConfig): Promise<CapabilitiesResponse> {
  const probe = cfg.probeFn ?? defaultProbe
  const canUseRemote =
    !cfg.airGapped &&
    (cfg.placement === 'cloud' || (cfg.placement === 'hybrid' && Boolean(cfg.hybridRemoteGrant)))

  const [hanzod, engine] = await Promise.all([
    cfg.runtime.hanzodUrl
      ? probe(`${cfg.runtime.hanzodUrl.origin}/v1/platform/health`)
      : Promise.resolve({ ok: false, data: null }),
    cfg.runtime.engineUrl
      ? probe(`${cfg.runtime.engineUrl.origin}/v1/models`)
      : Promise.resolve({ ok: false, data: null }),
  ])

  const localChatAvailable = engine.ok || hanzod.ok
  const chatAvailable =
    cfg.placement === 'cloud'
      ? canUseRemote && Boolean(cfg.runtime.cloudApiUrl)
      : localChatAvailable || canUseRemote

  return {
    api_version: '1',
    placement: cfg.placement,
    capabilities: {
      chat: chatAvailable
        ? { available: true, streaming: true }
        : { available: false, streaming: false, reason: 'runtime_offline' },
      embeddings: chatAvailable
        ? { available: true }
        : { available: false, reason: 'runtime_offline' },
      storage:
        hanzod.ok || canUseRemote
          ? { available: true }
          : { available: false, reason: 'runtime_offline' },
      agents:
        hanzod.ok || canUseRemote
          ? { available: true }
          : { available: false, reason: 'runtime_offline' },
      browser: hanzod.ok ? { available: true } : { available: false, reason: 'not_configured' },
      meet: { available: false, reason: 'not_configured' },
      billing: canUseRemote
        ? { available: true }
        : { available: false, reason: cfg.airGapped ? 'air_gapped' : 'offline' },
    },
  }
}

export interface AuthorizedTarget {
  readonly url: URL
  readonly isStandaloneEngine: boolean
  readonly isRemote: boolean
}

/**
 * Resolve the ordered list of authorized upstream targets for a registered operation.
 *
 * Security invariants:
 * - Bearer token presence NEVER upgrades `private`/`sovereign` to cloud.
 * - Air-gapped mode NEVER emits a cloud target.
 * - `hybrid` emits cloud ONLY when explicitly granted (config or `X-Hanzo-Placement-Grant: remote`).
 */
export function resolveAuthorizedTargets(
  op: RegisteredOperation,
  cfg: RouterConfig,
  reqHeaders: IncomingMessage['headers'],
): AuthorizedTarget[] {
  const explicitGrant =
    Boolean(cfg.hybridRemoteGrant) ||
    String(reqHeaders['x-hanzo-placement-grant'] ?? '').trim().toLowerCase() === 'remote'

  const allowRemote =
    !cfg.airGapped &&
    Boolean(cfg.runtime.cloudApiUrl) &&
    (cfg.placement === 'cloud' || (cfg.placement === 'hybrid' && explicitGrant))

  if (cfg.placement === 'cloud') {
    return allowRemote && cfg.runtime.cloudApiUrl
      ? [{ url: cfg.runtime.cloudApiUrl, isStandaloneEngine: false, isRemote: true }]
      : []
  }

  const targets: AuthorizedTarget[] = []
  if (op.kind === 'ai') {
    if (cfg.runtime.engineUrl) {
      targets.push({ url: cfg.runtime.engineUrl, isStandaloneEngine: true, isRemote: false })
    }
    if (cfg.runtime.hanzodUrl) {
      targets.push({ url: cfg.runtime.hanzodUrl, isStandaloneEngine: false, isRemote: false })
    }
  } else {
    if (cfg.runtime.hanzodUrl) {
      targets.push({ url: cfg.runtime.hanzodUrl, isStandaloneEngine: false, isRemote: false })
    }
  }

  if (allowRemote && cfg.runtime.cloudApiUrl) {
    targets.push({ url: cfg.runtime.cloudApiUrl, isStandaloneEngine: false, isRemote: true })
  }
  return targets
}

async function readBoundedBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buf.length
    if (total > maxBytes) {
      throw new Error('PAYLOAD_TOO_LARGE')
    }
    chunks.push(buf)
  }
  return Buffer.concat(chunks)
}

interface ForwardAttemptResult {
  readonly connected: boolean
}

function forwardBufferedOnce(
  req: IncomingMessage,
  res: ServerResponse,
  target: URL,
  upstreamPath: string,
  body: Buffer,
  isRemote: boolean,
): Promise<ForwardAttemptResult> {
  return new Promise((resolveAttempt) => {
    const upstream = target.protocol === 'https:' ? httpsRequest : httpRequest
    const headers: Record<string, string | string[] | undefined> = {
      ...req.headers,
      host: target.host,
    }
    delete headers.origin
    delete headers.referer
    delete headers['transfer-encoding']
    // Never leak internal placement grant header to remote origins.
    delete headers['x-hanzo-placement-grant']
    if (body.length > 0) {
      headers['content-length'] = String(body.length)
    } else {
      delete headers['content-length']
    }
    void isRemote

    let settled = false
    const finish = (connected: boolean) => {
      if (!settled) {
        settled = true
        resolveAttempt({ connected })
      }
    }

    const proxyReq = upstream(
      {
        hostname: target.hostname,
        port: target.port || (target.protocol === 'https:' ? 443 : 80),
        path: upstreamPath,
        method: req.method,
        headers,
      },
      (proxyRes) => {
        const outHeaders: Record<string, string | string[] | undefined> = { ...proxyRes.headers }
        const contentType = String(proxyRes.headers['content-type'] ?? '')
        if (contentType.includes('text/event-stream')) {
          outHeaders['cache-control'] = 'no-cache'
          outHeaders['x-accel-buffering'] = 'no'
        }
        res.writeHead(proxyRes.statusCode ?? 502, outHeaders)
        if (contentType.includes('text/event-stream') && typeof res.flushHeaders === 'function') {
          res.flushHeaders()
        }
        proxyRes.pipe(res)
        proxyRes.on('end', () => finish(true))
        proxyRes.on('error', () => {
          if (!res.writableEnded) res.end()
          finish(true)
        })
      },
    )

    const onClientClose = () => {
      if (!proxyReq.destroyed) proxyReq.destroy()
      finish(true)
    }
    req.once('close', onClientClose)

    proxyReq.on('error', () => {
      req.off('close', onClientClose)
      // Connection refused / unreachable before any response headers were sent.
      finish(false)
    })

    if (body.length > 0) {
      proxyReq.write(body)
    }
    proxyReq.end()
  })
}

/**
 * Handle all `/v1/<svc>/*` and forbidden legacy routes (`/__local/*`, `/__cloud/*`,
 * `/api/*`, `/v2/*`, `/v1/identity/*`, `/v1/secrets/*`, flat `/v1/*`).
 * Returns `true` if handled (including structured problem+json errors); `false` for non-API SPA routes.
 */
export async function handleApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
  cfg: RouterConfig,
): Promise<boolean> {
  const rawUrl = req.url || '/'
  const urlPath = rawUrl.split('?')[0] || '/'
  const method = (req.method || 'GET').toUpperCase()

  // Explicitly reject legacy topology-leaking proxy namespaces (HIP-0119 §9).
  if (
    urlPath === '/__local' ||
    urlPath.startsWith('/__local/') ||
    urlPath === '/__cloud' ||
    urlPath.startsWith('/__cloud/')
  ) {
    cfg.onForbidden?.()
    writeProblemJson(
      res,
      410,
      'topology_route_removed',
      'Gone',
      'Topology-specific routes (/__local/*, /__cloud/*) are removed. Use canonical /v1/<svc>/* and discover capabilities via GET /v1/platform/capabilities.',
    )
    return true
  }

  // Reject all other forbidden legacy namespaces and flat non-namespaced routes (HIP-0119 / HIP-0128).
  const forbidden = matchForbiddenRoute(urlPath)
  if (forbidden) {
    cfg.onForbidden?.()
    writeProblemJson(
      res,
      404,
      'unsupported_api_prefix',
      'Not Found',
      `Forbidden legacy route "${forbidden.prefix}". Use canonical ${forbidden.replacement} instead.`,
    )
    return true
  }

  if (urlPath !== '/v1' && !urlPath.startsWith('/v1/')) {
    return false
  }

  // Canonical application-visible capabilities endpoint (HIP-0119 / HIP-0128).
  if (urlPath === '/v1/platform/capabilities') {
    if (method !== 'GET') {
      writeProblemJson(
        res,
        405,
        'method_not_allowed',
        'Method Not Allowed',
        'GET /v1/platform/capabilities only.',
      )
      return true
    }
    const caps = await buildCapabilities(cfg)
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    })
    res.end(JSON.stringify(caps))
    return true
  }

  // Canonical application-visible platform health endpoint (HIP-0119 / HIP-0128 — zero internal URLs/ports).
  if (urlPath === '/v1/platform/health') {
    if (method !== 'GET') {
      writeProblemJson(
        res,
        405,
        'method_not_allowed',
        'Method Not Allowed',
        'GET /v1/platform/health only.',
      )
      return true
    }
    const caps = await buildCapabilities(cfg)
    const ok = caps.capabilities.chat.available || caps.capabilities.agents.available
    res.writeHead(ok ? 200 : 503, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    })
    res.end(
      JSON.stringify({
        ok,
        status: ok ? 'ok' : 'degraded',
        api_version: '1',
        placement: caps.placement,
      }),
    )
    return true
  }

  // Match strictly against registered `/v1/<svc>/<op>` operations (no arbitrary upstream proxying).
  const matchedOp = REGISTERED_OPERATIONS.find((op) => op.match(urlPath))
  if (!matchedOp) {
    writeProblemJson(
      res,
      404,
      'operation_not_found',
      'Not Found',
      `No registered /v1/<svc> operation matches ${urlPath}.`,
    )
    return true
  }
  if (!matchedOp.methods.includes(method)) {
    writeProblemJson(
      res,
      405,
      'method_not_allowed',
      'Method Not Allowed',
      `${method} is not permitted for operation ${matchedOp.id}.`,
    )
    return true
  }

  const targets = resolveAuthorizedTargets(matchedOp, cfg, req.headers)
  if (targets.length === 0) {
    writeProblemJson(
      res,
      503,
      'placement_denied_or_offline',
      'Service Unavailable',
      `No authorized backend is available under placement policy '${cfg.placement}'${cfg.airGapped ? ' (air-gapped)' : ''}.`,
    )
    return true
  }

  // Buffer request body ONCE before dispatch so a failed connection never loses
  // the request stream or pipes a partially consumed body into another attempt.
  let body: Buffer
  try {
    body = await readBoundedBody(req, cfg.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES)
  } catch (err) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      writeProblemJson(res, 413, 'payload_too_large', 'Payload Too Large', 'Request body exceeds runner limit.')
      return true
    }
    writeProblemJson(res, 400, 'invalid_request_body', 'Bad Request', 'Failed to read request body.')
    return true
  }

  for (const target of targets) {
    const upstreamPath =
      matchedOp.kind === 'ai' && target.isStandaloneEngine
        ? rewriteAiPathForEngine(rawUrl)
        : rawUrl
    const attempt = await forwardBufferedOnce(req, res, target.url, upstreamPath, body, target.isRemote)
    if (attempt.connected || res.headersSent) {
      return true
    }
  }

  writeProblemJson(
    res,
    503,
    'runtime_unavailable',
    'Service Unavailable',
    `Operation ${matchedOp.id} failed closed: no authorized runtime target accepted the connection under placement '${cfg.placement}'.`,
  )
  return true
}
