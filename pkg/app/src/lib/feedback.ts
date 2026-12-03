/**
 * Help feedback, exception reporting, and AI plan limits / weekly reset client
 * (`POST /v1/help/feedback`, `GET /v1/ai/limits`, `POST /v1/ai/limits/reset`).
 *
 * Pure module (no React, no DOM required at load time).
 */

export type FeedbackKind = 'bug' | 'billing' | 'feature' | 'exception' | 'feedback'

export interface FeedbackPayload {
  kind: FeedbackKind
  subject?: string
  message?: string
  email?: string
  user?: string
  app?: string
  page?: string
  version?: string
  error?: string
  stack?: string
  context?: Record<string, string>
}

export interface FeedbackResult {
  id: string
  status: string
  kind: string
}

export interface LimitWindow {
  percent: number
  state?: 'ok' | 'near' | 'limited'
  resets_at: string | null
}

export interface ClassLimit extends LimitWindow {
  paying: 'plan' | 'prepaid' | 'credits' | 'free' | 'none'
  window?: LimitWindow
  unbounded?: boolean
}

export interface LimitReset {
  available: boolean
  last_at: string | null
  next_at: string | null
}

export interface AiLimits {
  plan: string
  period_start?: string
  period_end?: string
  state?: 'ok' | 'near' | 'limited'
  classes?: Partial<Record<'ours' | 'premium' | 'free', ClassLimit>>
  session?: LimitWindow
  day?: LimitWindow
  reset?: LimitReset
}

const DEFAULT_API = 'https://api.hanzo.ai'
const BENIGN_RE = /resizeobserver loop|signal is aborted|the user aborted a request/i
const SELF_FEEDBACK_RE = /\/v1\/help\/feedback(?:\/|\?|$|\b)/i

function normalizeBase(apiBase?: string): string {
  const raw = (apiBase ?? DEFAULT_API).trim()
  return (raw || DEFAULT_API).replace(/\/+$/, '')
}

function pageHref(): string | undefined {
  try {
    if (typeof window !== 'undefined' && typeof window.location?.href === 'string') {
      return window.location.href
    }
  } catch {
    // ignore restricted location
  }
  return undefined
}

function extractError(err: unknown): { name: string; message: string; stack?: string } {
  if (err instanceof Error) {
    return {
      name: err.name || 'Error',
      message: err.message || String(err),
      stack: err.stack ? String(err.stack).slice(0, 4000) : undefined,
    }
  }
  if (err && typeof err === 'object') {
    const r = err as { name?: unknown; message?: unknown; stack?: unknown }
    return {
      name: typeof r.name === 'string' && r.name ? r.name : 'Error',
      message: typeof r.message === 'string' && r.message ? r.message : String(err),
      stack: typeof r.stack === 'string' && r.stack ? r.stack.slice(0, 4000) : undefined,
    }
  }
  return { name: 'Error', message: String(err ?? 'Unknown error') }
}

function extractServerError(body: unknown, status: number, fallback: string): string {
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const rec = body as Record<string, unknown>
    const err = rec.error
    if (err && typeof err === 'object' && !Array.isArray(err)) {
      const msg = (err as Record<string, unknown>).message
      if (typeof msg === 'string' && msg.trim()) return msg.trim()
    }
    for (const k of ['error', 'message', 'detail'] as const) {
      const v = rec[k]
      if (typeof v === 'string' && v.trim()) return v.trim()
    }
  }
  if (typeof body === 'string' && body.trim()) return body.trim()
  return `${fallback} (${status}).`
}

export async function reportAppFeedback(
  apiBase: string,
  payload: FeedbackPayload,
  opts: {
    token?: string | null
    headers?: Record<string, string>
    signal?: AbortSignal
    fetch?: typeof fetch
  } = {},
): Promise<FeedbackResult> {
  const doFetch = opts.fetch ?? fetch
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(opts.headers ?? {}),
  }
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`

  const page = payload.page ?? pageHref()
  const res = await doFetch(`${normalizeBase(apiBase)}/v1/help/feedback`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      app: 'app',
      ...payload,
      ...(page ? { page } : {}),
    }),
    signal: opts.signal,
    keepalive: payload.kind === 'exception' ? true : undefined,
  })

  const raw = await res.text().catch(() => '')
  let parsed: unknown = null
  try {
    parsed = raw ? JSON.parse(raw) : null
  } catch {
    parsed = raw
  }
  if (!res.ok) {
    throw new Error(extractServerError(parsed, res.status, 'Could not send feedback'))
  }
  const rec = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  return {
    id: typeof rec?.id === 'string' ? rec.id : '',
    status: typeof rec?.status === 'string' ? rec.status : 'received',
    kind: typeof rec?.kind === 'string' ? rec.kind : payload.kind,
  }
}

export async function reportAppException(
  apiBase: string,
  error: unknown,
  opts: {
    token?: string | null
    user?: string
    email?: string
    version?: string
    app?: string
    context?: Record<string, string>
    fetch?: typeof fetch
  } = {},
): Promise<FeedbackResult | null> {
  const { name, message, stack } = extractError(error)
  const combined = `${name}: ${message}`
  if (
    !message.trim() ||
    name === 'AbortError' ||
    BENIGN_RE.test(combined) ||
    SELF_FEEDBACK_RE.test(combined) ||
    (stack && SELF_FEEDBACK_RE.test(stack))
  ) {
    return null
  }
  try {
    return await reportAppFeedback(
      apiBase,
      {
        kind: 'exception',
        app: opts.app ?? 'app',
        subject: combined.slice(0, 140),
        message: message.slice(0, 1000),
        error: combined.slice(0, 500),
        ...(stack ? { stack } : {}),
        ...(opts.user ? { user: opts.user } : {}),
        ...(opts.email ? { email: opts.email } : {}),
        ...(opts.version ? { version: opts.version } : {}),
        ...(opts.context ? { context: opts.context } : {}),
      },
      { token: opts.token, fetch: opts.fetch },
    )
  } catch {
    return null
  }
}

export interface AppExceptionReporterTarget {
  addEventListener: (type: string, listener: (e: Event) => void) => void
  removeEventListener: (type: string, listener: (e: Event) => void) => void
}

export function installAppExceptionReporter(opts: {
  apiBase: string
  app?: string
  version?: string
  getUser?: () => string | { user?: string; email?: string } | null | undefined
  getToken?: () => string | null | undefined
  dedupeWindowMs?: number
  maxReports?: number
  now?: () => number
  fetch?: typeof fetch
  target?: AppExceptionReporterTarget
}): () => void {
  const target: AppExceptionReporterTarget | null =
    opts.target ?? (typeof window !== 'undefined' ? (window as unknown as AppExceptionReporterTarget) : null)
  if (!target) return () => {}

  const dedupeWindowMs = opts.dedupeWindowMs ?? 60_000
  const maxReports = opts.maxReports ?? 10
  const getNow = opts.now ?? (() => Date.now())
  const seen = new Map<string, number>()
  let sent = 0

  const capture = (err: unknown, source: string, extra?: Record<string, string>) => {
    if (sent >= maxReports) return
    const { name, message, stack } = extractError(err)
    const msg = message.trim()
    if (!msg || name === 'AbortError' || BENIGN_RE.test(msg) || BENIGN_RE.test(name)) return
    if (SELF_FEEDBACK_RE.test(msg) || (stack && SELF_FEEDBACK_RE.test(stack))) return

    const sig = `${name}:${msg.slice(0, 120)}`
    const now = getNow()
    const prev = seen.get(sig)
    if (prev !== undefined && now - prev < dedupeWindowMs) return
    seen.set(sig, now)
    sent += 1

    let user: string | undefined
    let email: string | undefined
    try {
      const u = opts.getUser?.()
      if (typeof u === 'string') user = u
      else if (u) {
        user = u.user
        email = u.email
      }
    } catch {
      // ignore identity read failure
    }
    let token: string | null = null
    try {
      token = opts.getToken?.() ?? null
    } catch {
      token = null
    }

    void reportAppException(opts.apiBase, err, {
      app: opts.app ?? 'app',
      version: opts.version,
      user,
      email,
      token,
      fetch: opts.fetch,
      context: { source, ...(extra ?? {}) },
    })
  }

  const onError = (event: Event) => {
    const e = event as ErrorEvent
    const err = e.error ?? (e.message ? new Error(e.message) : null)
    if (!err) return
    const extra: Record<string, string> = {}
    if (e.filename) extra.filename = e.filename
    if (typeof e.lineno === 'number' && e.lineno > 0) extra.lineno = String(e.lineno)
    capture(err, 'window.onerror', extra)
  }

  const onRejection = (event: Event) => {
    const e = event as PromiseRejectionEvent
    if (e.reason === undefined || e.reason === null) return
    capture(e.reason, 'unhandledrejection')
  }

  target.addEventListener('error', onError)
  target.addEventListener('unhandledrejection', onRejection)
  return () => {
    target.removeEventListener('error', onError)
    target.removeEventListener('unhandledrejection', onRejection)
  }
}

export interface ResetError extends Error {
  status: number
}

export async function fetchAiLimits(
  apiBase: string,
  token: string,
  opts: { headers?: Record<string, string>; signal?: AbortSignal; fetch?: typeof fetch } = {},
): Promise<AiLimits | null> {
  const doFetch = opts.fetch ?? fetch
  const res = await doFetch(`${normalizeBase(apiBase)}/v1/ai/limits`, {
    method: 'GET',
    headers: {
      ...(opts.headers ?? {}),
      Authorization: `Bearer ${token}`,
    },
    signal: opts.signal,
  })
  if (!res.ok) return null
  const data = (await res.json().catch(() => null)) as AiLimits | null
  return data && typeof data.plan === 'string' ? data : null
}

export async function resetAiLimits(
  apiBase: string,
  token: string,
  opts: { headers?: Record<string, string>; signal?: AbortSignal; fetch?: typeof fetch } = {},
): Promise<AiLimits> {
  const doFetch = opts.fetch ?? fetch
  const res = await doFetch(`${normalizeBase(apiBase)}/v1/ai/limits/reset`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.headers ?? {}),
      Authorization: `Bearer ${token}`,
    },
    body: '{}',
    signal: opts.signal,
  })
  const raw = await res.text().catch(() => '')
  let body: unknown = null
  try {
    body = raw ? JSON.parse(raw) : null
  } catch {
    body = raw
  }
  if (!res.ok) {
    const err = new Error(extractServerError(body, res.status, 'Could not reset usage')) as ResetError
    err.status = res.status
    throw err
  }
  const data = body as AiLimits | null
  if (!data || typeof data.plan !== 'string') {
    const err = new Error('Unexpected response from usage reset.') as ResetError
    err.status = res.status
    throw err
  }
  return data
}

export function isWeeklyRollingWindow(
  w: Pick<LimitWindow, 'resets_at'>,
  hasSession = false,
  now: number = Date.now(),
): boolean {
  const ts = w.resets_at ? Date.parse(w.resets_at) : NaN
  if (Number.isFinite(ts) && ts - now > 86_400_000) return true
  return hasSession || !Number.isFinite(ts)
}

export function formatResetCountdown(iso: string | null | undefined, now: number = Date.now()): string {
  const ts = iso ? Date.parse(iso) : NaN
  if (!Number.isFinite(ts)) return ''
  const diff = ts - now
  if (diff <= 60_000) return 'soon'
  const mins = Math.round(diff / 60_000)
  if (mins < 60) return mins === 1 ? 'in 1 minute' : `in ${mins} minutes`
  const hours = Math.round(diff / 3_600_000)
  if (hours < 24) return hours === 1 ? 'in 1 hour' : `in ${hours} hours`
  const days = Math.round(diff / 86_400_000)
  if (days <= 14) return days === 1 ? 'in 1 day' : `in ${days} days`
  const formatted = new Date(ts).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
  })
  return `on ${formatted}`
}
