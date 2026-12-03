/**
 * Web runtime resilience guards shared across Hanzo OSS and hosted hosts:
 *  1. DOM mutation guard: prevents React NotFoundError (`removeChild` / `insertBefore`)
 *     when browser extensions or auto-translate mutate text nodes inside React trees.
 *  2. Stale chunk preload recovery with cooldown-guarded reload.
 *  3. Benign browser lifecycle error filter (`ResizeObserver loop`, `AbortError`).
 *  4. Leaked raw tool-call markup sanitizer for streaming and JSON assistant responses.
 *  5. Bounded transient 502/503/504 retry and graceful IAM userinfo fallback.
 */

const CHUNK_RELOAD_KEY = 'hanzo.web.chunk_reload_at'
const CHUNK_RELOAD_COOLDOWN_MS = 60_000

const CHUNK_ERROR_RE =
  /error loading dynamically imported module|failed to fetch dynamically imported module|importing a module script failed|unable to preload css|loading chunk [\w-]+ failed|chunkloaderror/i

export function isChunkLoadError(err: unknown): boolean {
  if (!err) return false
  if (typeof err === 'string') return CHUNK_ERROR_RE.test(err)
  if (typeof err === 'object') {
    const rec = err as { name?: unknown; message?: unknown; reason?: unknown }
    const name = typeof rec.name === 'string' ? rec.name : ''
    const msg = typeof rec.message === 'string' ? rec.message : ''
    if (CHUNK_ERROR_RE.test(name) || CHUNK_ERROR_RE.test(msg)) return true
    if (rec.reason && rec.reason !== err) return isChunkLoadError(rec.reason)
  }
  return false
}

export function installDomMutationGuard(nodeProto: {
  removeChild?: (child: Node) => Node
  insertBefore?: (newNode: Node, referenceNode: Node | null) => Node
} = typeof Node !== 'undefined' ? Node.prototype : {}): void {
  const proto = nodeProto as Record<string, unknown>
  if (proto.__hanzoDomGuardInstalled) return
  if (typeof nodeProto.removeChild !== 'function' || typeof nodeProto.insertBefore !== 'function') return

  proto.__hanzoDomGuardInstalled = true
  const origRemoveChild = nodeProto.removeChild
  const origInsertBefore = nodeProto.insertBefore

  nodeProto.removeChild = function guardedRemoveChild<T extends Node>(this: Node, child: T): T {
    if (child && child.parentNode !== this) {
      return child
    }
    return origRemoveChild.call(this, child) as T
  }

  nodeProto.insertBefore = function guardedInsertBefore<T extends Node>(
    this: Node,
    newNode: T,
    referenceNode: Node | null,
  ): T {
    if (referenceNode && referenceNode.parentNode !== this) {
      return newNode
    }
    return origInsertBefore.call(this, newNode, referenceNode) as T
  }
}

export interface ChunkRecoveryTarget {
  addEventListener: (type: string, listener: (e: Event) => void, options?: boolean) => void
  sessionStorage?: Pick<Storage, 'getItem' | 'setItem'>
  location?: { reload: () => void }
  now?: () => number
  __hanzoChunkRecoveryInstalled?: boolean
}

export function installChunkErrorRecovery(target?: ChunkRecoveryTarget): void {
  const win = target ?? (typeof window !== 'undefined' ? (window as unknown as ChunkRecoveryTarget) : null)
  if (!win || win.__hanzoChunkRecoveryInstalled) return
  win.__hanzoChunkRecoveryInstalled = true

  const getNow = win.now ?? (() => Date.now())

  const tryReloadOnce = () => {
    const now = getNow()
    try {
      const prev = Number(win.sessionStorage?.getItem(CHUNK_RELOAD_KEY) || '0')
      if (Number.isFinite(prev) && prev > 0 && now - prev < CHUNK_RELOAD_COOLDOWN_MS) {
        return false
      }
      win.sessionStorage?.setItem(CHUNK_RELOAD_KEY, String(now))
    } catch {
      return false
    }
    win.location?.reload()
    return true
  }

  win.addEventListener(
    'vite:preloadError',
    (event: Event) => {
      event.preventDefault?.()
      event.stopImmediatePropagation?.()
      tryReloadOnce()
    },
    true,
  )

  win.addEventListener(
    'error',
    (event: Event) => {
      const errEvent = event as ErrorEvent
      if (!isChunkLoadError(errEvent.error) && !isChunkLoadError(errEvent.message)) return
      errEvent.preventDefault?.()
      errEvent.stopImmediatePropagation?.()
      tryReloadOnce()
    },
    true,
  )

  win.addEventListener(
    'unhandledrejection',
    (event: Event) => {
      const rej = event as PromiseRejectionEvent
      if (!isChunkLoadError(rej.reason)) return
      rej.preventDefault?.()
      rej.stopImmediatePropagation?.()
      tryReloadOnce()
    },
    true,
  )
}

export const TRANSIENT_RETRY_STATUSES = new Set([502, 503, 504])

const NON_RETRYABLE_GET_RE = /\/(stream|events|feed|watch|ws)(?:\/|$)/i
const RESIZE_OBSERVER_NOISE_RE = /resizeobserver loop/i
const ABORT_NOISE_RE = /signal is aborted|the user aborted a request/i
const HANZO_API_AND_IAM_HOSTS = new Set([
  'api.hanzo.ai',
  'api-dev.hanzo.ai',
  'hanzo.ai',
  'iam.hanzo.ai',
  'iam-dev.hanzo.ai',
])
const USERINFO_CACHE_KEY = 'hanzo.iam.userinfo.v1'

export function isIamUserinfoPath(path: string): boolean {
  return path === '/v1/iam/oauth/userinfo' || path === '/oauth/userinfo'
}

export function isHanzoServiceOrigin(
  parsed: URL,
  opts: { apiBase: string; iamBase?: string; hanzodBase?: string },
  locationOrigin?: string,
): boolean {
  if (HANZO_API_AND_IAM_HOSTS.has(parsed.hostname.toLowerCase())) return true
  for (const base of [opts.apiBase, opts.iamBase, opts.hanzodBase]) {
    if (!base) continue
    try {
      if (parsed.origin === new URL(base).origin) return true
    } catch {
      if (parsed.origin === base) return true
    }
  }
  if (locationOrigin && parsed.origin === locationOrigin && parsed.pathname.startsWith('/v1/')) {
    return true
  }
  return false
}

export function isRetryableGetPath(path: string): boolean {
  if (isIamUserinfoPath(path)) return true
  if (!path.startsWith('/v1/')) return false
  if (path.startsWith('/v1/event/')) return false
  if (NON_RETRYABLE_GET_RE.test(path)) return false
  return true
}

export function isBenignRuntimeNoise(err: unknown): boolean {
  if (!err) return false
  if (typeof err === 'string') {
    return RESIZE_OBSERVER_NOISE_RE.test(err) || ABORT_NOISE_RE.test(err)
  }
  if (typeof err === 'object') {
    const rec = err as { name?: unknown; message?: unknown }
    const name = typeof rec.name === 'string' ? rec.name : ''
    const msg = typeof rec.message === 'string' ? rec.message : ''
    if (name === 'AbortError') return true
    if (RESIZE_OBSERVER_NOISE_RE.test(msg) || ABORT_NOISE_RE.test(msg)) return true
  }
  return false
}

export interface BenignFilterTarget {
  addEventListener: (type: string, listener: (e: Event) => void, options?: boolean) => void
  __hanzoBenignFilterInstalled?: boolean
}

export function installBenignErrorFilter(target?: BenignFilterTarget): void {
  const win = target ?? (typeof window !== 'undefined' ? (window as unknown as BenignFilterTarget) : null)
  if (!win || win.__hanzoBenignFilterInstalled) return
  win.__hanzoBenignFilterInstalled = true

  win.addEventListener(
    'error',
    (event: Event) => {
      const errEvent = event as ErrorEvent
      if (isBenignRuntimeNoise(errEvent.error) || isBenignRuntimeNoise(errEvent.message)) {
        errEvent.stopImmediatePropagation?.()
      }
    },
    true,
  )

  win.addEventListener(
    'unhandledrejection',
    (event: Event) => {
      const rej = event as PromiseRejectionEvent
      if (isBenignRuntimeNoise(rej.reason)) {
        rej.preventDefault?.()
        rej.stopImmediatePropagation?.()
      }
    },
    true,
  )
}

export interface TransientRetryOptions {
  delaysMs?: readonly number[]
  sleep?: (ms: number, signal?: AbortSignal | null) => Promise<void>
}

function defaultSleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

const LEAKED_TOOL_MARKERS = [
  '<｜DSML｜tool_calls>',
  '<｜tool▁call▁begin｜>',
  '<｜tool▁calls▁begin｜>',
  '<tool_call>',
  '</tool_call>',
  '<|python_tag|>',
  '<|tool_call>',
  '<ernie:tool_call',
  '</ernie:tool_call',
  '<minimax:tool_call',
  '</minimax:tool_call',
  '<function_calls>',
  '</function_calls>',
  '<parameter ',
  '</parameter>',
  '<invoke ',
  '</invoke>',
] as const

const LEAKED_JSON_TAG_RE =
  /(?:\r?\n|^)[ \t]*\{[\s\S]*?\}\s*(?:<\/parameter>|<parameter\b|<\/invoke>|<\/ernie:tool_call|<\/minimax:tool_call|<\/tool_call>)[\s\S]*$/i
const LEAKED_XML_BLOCK_RE =
  /<(?:ernie:tool_call|minimax:tool_call|tool_call|function_calls|｜DSML｜tool_calls|｜tool▁calls?▁begin｜|\|tool_call|\|python_tag\|)[\s\S]*$/i
const LEAKED_CLOSING_TAG_RE =
  /(?:<\/parameter>|<parameter\s+name=|<\/invoke>|<\/ernie:tool_call>|<\/minimax:tool_call>|<\/tool_call>|<\/function_calls>)[\s\S]*$/i
const LEAKED_BARE_JSON_TOOL_HEAD_RE =
  /^\{\s*"tool"\s*:\s*"[a-zA-Z0-9_.:/-]+"\s*,\s*"(?:args|arguments|params|input)"\s*:/

function findBalancedJsonObjectEnd(src: string, start: number): number {
  if (src[start] !== '{') return -1
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < src.length; i++) {
    const ch = src[i]
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inString = false
      }
      continue
    }
    if (ch === '"') {
      inString = true
    } else if (ch === '{') {
      depth++
    } else if (ch === '}') {
      depth--
      if (depth === 0) return i + 1
    }
  }
  return -1
}

function stripLeakedJsonToolEnvelopes(src: string): string {
  let out = src
  let cursor = 0
  while (cursor < out.length) {
    const lineStart = cursor
    let pos = lineStart
    while (pos < out.length && (out[pos] === ' ' || out[pos] === '\t')) pos++

    let fenced = false
    let jsonStart = pos
    if (out.startsWith('```', pos)) {
      const nl = out.indexOf('\n', pos)
      if (nl >= 0) {
        const fenceLang = out.slice(pos + 3, nl).trim().toLowerCase()
        if (fenceLang === '' || fenceLang === 'json' || fenceLang === 'tool_call') {
          let afterFence = nl + 1
          while (afterFence < out.length && (out[afterFence] === ' ' || out[afterFence] === '\t')) afterFence++
          if (out[afterFence] === '{') {
            fenced = true
            jsonStart = afterFence
          }
        }
      }
    }

    if (out[jsonStart] === '{' && LEAKED_BARE_JSON_TOOL_HEAD_RE.test(out.slice(jsonStart, jsonStart + 160))) {
      const jsonEnd = findBalancedJsonObjectEnd(out, jsonStart)
      if (jsonEnd > jsonStart) {
        let blockEnd = jsonEnd
        while (blockEnd < out.length && (out[blockEnd] === ' ' || out[blockEnd] === '\t' || out[blockEnd] === '\r')) {
          blockEnd++
        }
        let validBlock = false
        if (fenced) {
          if (out[blockEnd] === '\n') blockEnd++
          let closePos = blockEnd
          while (closePos < out.length && (out[closePos] === ' ' || out[closePos] === '\t')) closePos++
          if (out.startsWith('```', closePos)) {
            blockEnd = closePos + 3
            while (blockEnd < out.length && (out[blockEnd] === ' ' || out[blockEnd] === '\t' || out[blockEnd] === '\r')) {
              blockEnd++
            }
            if (blockEnd === out.length || out[blockEnd] === '\n') {
              if (out[blockEnd] === '\n') blockEnd++
              validBlock = true
            }
          }
        } else if (blockEnd === out.length || out[blockEnd] === '\n') {
          if (out[blockEnd] === '\n') blockEnd++
          validBlock = true
        }

        if (validBlock) {
          let cutStart = lineStart
          while (cutStart > 0 && out[cutStart - 1] === '\n' && cutStart > 1 && out[cutStart - 2] === '\n') {
            cutStart--
          }
          out = out.slice(0, cutStart) + out.slice(blockEnd)
          cursor = cutStart
          continue
        }
      }
    }

    const nextNl = out.indexOf('\n', lineStart)
    if (nextNl < 0) break
    cursor = nextNl + 1
  }
  return out
}

export function stripLeakedToolMarkup(content: string): string {
  let out = content.replace(LEAKED_JSON_TAG_RE, '')
  out = out.replace(LEAKED_XML_BLOCK_RE, '')
  out = out.replace(LEAKED_CLOSING_TAG_RE, '')
  out = stripLeakedJsonToolEnvelopes(out)
  return out.trimEnd()
}

export function safeVisibleToolPrefix(content: string): string {
  const cleaned = stripLeakedToolMarkup(content)
  let end = cleaned.length
  for (const marker of LEAKED_TOOL_MARKERS) {
    const idx = cleaned.indexOf(marker)
    if (idx >= 0) {
      end = Math.min(end, idx)
      continue
    }
    for (let n = Math.min(cleaned.length, marker.length - 1); n > 0; n--) {
      if (cleaned.endsWith(marker.slice(0, n))) {
        end = Math.min(end, cleaned.length - n)
        break
      }
    }
  }
  const envelopes = ['{"tool":', '{"name":', '{"op":', '{"action":']
  let offset = 0
  for (const line of cleaned.split('\n')) {
    const trimmed = line.replace(/^[ \t]+/, '')
    const compact = trimmed.replace(/^\{\s+/, '{')
    if (compact && envelopes.some((env) => compact.startsWith(env) || env.startsWith(compact))) {
      end = Math.min(end, offset + (line.length - trimmed.length))
      break
    }
    offset += line.length + 1
  }
  return cleaned.slice(0, end)
}

export async function fetchWithTransientRetry(
  baseFetch: typeof fetch,
  input: RequestInfo | URL,
  init?: RequestInit,
  opts?: TransientRetryOptions,
): Promise<Response> {
  const delays = opts?.delaysMs ?? [350, 800]
  const sleep = opts?.sleep ?? defaultSleep
  const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined)

  for (let i = 0; ; i++) {
    let resp: Response | null = null
    let networkErr: unknown = null
    try {
      resp = await baseFetch(input, init)
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
        throw err
      }
      networkErr = err
    }
    if (resp && !TRANSIENT_RETRY_STATUSES.has(resp.status)) return resp
    if (i >= delays.length || signal?.aborted) {
      if (resp) return resp
      throw networkErr
    }
    if (resp) {
      try {
        await resp.body?.cancel()
      } catch {
        // ignore body cancel error
      }
    }
    try {
      await sleep(delays[i]!, signal)
    } catch {
      if (resp) return resp
      throw networkErr
    }
    if (signal?.aborted) {
      if (resp) return resp
      throw networkErr
    }
  }
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/')
    const padLen = (4 - (padded.length % 4)) % 4
    const base64 = padded + '='.repeat(padLen)
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
    const json = new TextDecoder().decode(bytes)
    const parsed = JSON.parse(json) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

export function decodeJwtUserinfoClaims(
  token: string | null | undefined,
  nowMs: number = Date.now(),
): Record<string, unknown> | null {
  if (!token || typeof token !== 'string') return null
  const parts = token.trim().split('.')
  if (parts.length < 2 || !parts[1]) return null
  const payload = decodeBase64UrlJson(parts[1])
  if (!payload) return null
  const sub = typeof payload.sub === 'string' && payload.sub.trim() ? payload.sub.trim() : ''
  if (!sub) return null
  if (typeof payload.exp === 'number' && Number.isFinite(payload.exp) && payload.exp * 1000 <= nowMs) {
    return null
  }
  const claims: Record<string, unknown> = { sub }
  for (const key of [
    'email',
    'name',
    'given_name',
    'family_name',
    'phone_number',
    'email_verified',
    'picture',
    'owner',
  ] as const) {
    if (payload[key] !== undefined) claims[key] = payload[key]
  }
  return claims
}

function extractBearerFromRequest(input: RequestInfo | URL, init?: RequestInit): string | null {
  try {
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    const auth = headers.get('authorization') || ''
    const m = auth.match(/^Bearer\s+(.+)$/i)
    return m?.[1]?.trim() || null
  } catch {
    return null
  }
}

function readStoredIdOrAccessToken(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return (
      window.localStorage?.getItem('hanzo_iam_id_token') ||
      window.localStorage?.getItem('hanzo_iam_access_token') ||
      null
    )
  } catch {
    return null
  }
}

let inMemoryCachedUserinfo: { sub: string; claims: Record<string, unknown> } | null = null

function rememberUserinfoClaims(claims: Record<string, unknown>): void {
  const sub = typeof claims.sub === 'string' && claims.sub.trim() ? claims.sub.trim() : ''
  if (!sub) return
  const safe: Record<string, unknown> = { sub }
  for (const key of [
    'email',
    'name',
    'given_name',
    'family_name',
    'phone_number',
    'email_verified',
    'picture',
    'owner',
  ] as const) {
    if (claims[key] !== undefined) safe[key] = claims[key]
  }
  inMemoryCachedUserinfo = { sub, claims: safe }
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage?.setItem(USERINFO_CACHE_KEY, JSON.stringify(inMemoryCachedUserinfo))
    }
  } catch {
    // ignore storage restrictions
  }
}

function readCachedUserinfoClaims(expectedSub: string): Record<string, unknown> | null {
  if (inMemoryCachedUserinfo?.sub === expectedSub) return inMemoryCachedUserinfo.claims
  try {
    if (typeof window !== 'undefined') {
      const raw = window.sessionStorage?.getItem(USERINFO_CACHE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as { sub?: unknown; claims?: unknown }
        if (parsed?.sub === expectedSub && parsed.claims && typeof parsed.claims === 'object') {
          return parsed.claims as Record<string, unknown>
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return null
}

export interface UserinfoResilienceOptions extends TransientRetryOptions {
  nowMs?: number
}

export async function fetchUserinfoWithGracefulFallback(
  baseFetch: typeof fetch,
  input: RequestInfo | URL,
  init?: RequestInit,
  opts?: UserinfoResilienceOptions,
): Promise<Response> {
  let resp: Response | null = null
  try {
    resp = await fetchWithTransientRetry(baseFetch, input, init, opts)
  } catch (err) {
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
    if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw err
    }
    resp = null
  }

  if (resp && resp.ok) {
    try {
      const data = (await resp.clone().json()) as unknown
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        rememberUserinfoClaims(data as Record<string, unknown>)
      }
    } catch {
      // keep original ok response
    }
    return resp
  }

  if (resp && !TRANSIENT_RETRY_STATUSES.has(resp.status)) {
    return resp
  }

  const nowMs = opts?.nowMs ?? Date.now()
  const reqBearer = extractBearerFromRequest(input, init)
  const jwtClaims =
    decodeJwtUserinfoClaims(reqBearer, nowMs) ??
    decodeJwtUserinfoClaims(readStoredIdOrAccessToken(), nowMs)

  if (jwtClaims && typeof jwtClaims.sub === 'string') {
    const cached = readCachedUserinfoClaims(jwtClaims.sub)
    const merged = cached ? { ...jwtClaims, ...cached, sub: jwtClaims.sub } : jwtClaims
    return new Response(JSON.stringify(merged), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Hanzo-Userinfo-Fallback': 'cached-session',
      },
    })
  }

  return new Response(JSON.stringify({ error: 'temporarily_unavailable', degraded: true }), {
    status: 401,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Hanzo-Userinfo-Fallback': 'unauthenticated',
    },
  })
}
