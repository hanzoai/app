/**
 * OAuth connector return handling shared across Hanzo OSS & hosted surfaces.
 *
 * Completes parked user-scoped grants (`?complete=<provider>&grant=<id>`),
 * publishes results across `window.opener.postMessage`, `BroadcastChannel`,
 * and `localStorage`, fires `hanzo:github` for live UI refresh, strips callback
 * query params, and closes popup windows cleanly.
 */

export const OAUTH_RETURN_CHANNEL = 'hanzo-oauth-return'
export const GITHUB_CHANGED_EVENT = 'hanzo:github'

const GRANT_RE = /^[A-Za-z0-9_-]{8,128}$/
const PROVIDER_RE = /^[a-z0-9_-]{1,32}$/
const OAUTH_QUERY_KEYS = ['connected', 'account', 'complete', 'grant', 'error', 'reason'] as const
const REGISTERED_RETURN_HOSTS = new Set([
  'hanzo.app',
  'www.hanzo.app',
  'hanzo.ai',
  'www.hanzo.ai',
  'localhost',
  '127.0.0.1',
])

export type ParsedOAuthReturn =
  | { kind: 'connected'; provider: string; account: string }
  | { kind: 'complete'; provider: string; grant: string }
  | { kind: 'error'; provider: string; reason: string }

export type OAuthReturnMessage =
  | { type: typeof OAUTH_RETURN_CHANNEL; provider: string; ok: true; account: string }
  | { type: typeof OAUTH_RETURN_CHANNEL; provider: string; ok: false; reason: string }

export function parseOAuthReturn(search: string): ParsedOAuthReturn | null {
  if (!search) return null
  const q = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)

  const complete = (q.get('complete') ?? '').trim().toLowerCase()
  const grant = (q.get('grant') ?? '').trim()
  if (complete && PROVIDER_RE.test(complete) && GRANT_RE.test(grant)) {
    return { kind: 'complete', provider: complete, grant }
  }

  const connected = (q.get('connected') ?? '').trim().toLowerCase()
  if (connected && PROVIDER_RE.test(connected)) {
    return { kind: 'connected', provider: connected, account: (q.get('account') ?? '').trim() }
  }

  const failed = (q.get('error') ?? '').trim().toLowerCase()
  if (failed && PROVIDER_RE.test(failed) && q.has('reason')) {
    return { kind: 'error', provider: failed, reason: (q.get('reason') ?? '').trim() }
  }

  return null
}

export function stripOAuthReturnParams(pathname: string, search: string): string {
  if (!search) return pathname || '/'
  const q = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
  let removed = false
  for (const key of OAUTH_QUERY_KEYS) {
    if (q.has(key)) {
      q.delete(key)
      removed = true
    }
  }
  if (!removed) return `${pathname || '/'}${search.startsWith('?') ? search : `?${search}`}`
  const rest = q.toString()
  return `${pathname || '/'}${rest ? `?${rest}` : ''}`
}

export function oauthReturnUrlForHost(origin: string): string {
  try {
    const u = new URL(origin)
    if (REGISTERED_RETURN_HOSTS.has(u.hostname.toLowerCase())) {
      return `${u.origin}/?at=-/settings/integrations`
    }
  } catch {
    // fall through
  }
  return 'https://hanzo.app/?at=-/settings/integrations'
}

export function isOAuthPopupWindow(win: { opener?: unknown; name?: string } | null | undefined): boolean {
  if (!win) return false
  return Boolean(win.opener) || Boolean(typeof win.name === 'string' && win.name.startsWith('hanzo-oauth-'))
}

export function publishOAuthReturn(
  msg: OAuthReturnMessage,
  opts?: {
    win?: {
      opener?: { postMessage?: (data: unknown, origin: string) => void } | null
      location?: { origin: string }
      localStorage?: Pick<Storage, 'setItem' | 'removeItem'>
      dispatchEvent?: (ev: Event) => boolean
      name?: string
      close?: () => void
    }
    BroadcastChannelCtor?: typeof BroadcastChannel
    closePopup?: boolean
  },
): void {
  const win = opts?.win ?? (typeof window !== 'undefined' ? window : undefined)
  const origin = win?.location?.origin ?? ''

  try {
    if (win?.opener && typeof win.opener.postMessage === 'function' && origin) {
      win.opener.postMessage(msg, origin)
    }
  } catch {
    // opener closed or cross-origin
  }

  const BC = opts?.BroadcastChannelCtor ?? (typeof BroadcastChannel !== 'undefined' ? BroadcastChannel : undefined)
  if (BC) {
    try {
      const ch = new BC(OAUTH_RETURN_CHANNEL)
      ch.postMessage(msg)
      ch.close()
    } catch {
      // BroadcastChannel unavailable
    }
  }

  try {
    if (win?.localStorage) {
      win.localStorage.setItem(OAUTH_RETURN_CHANNEL, JSON.stringify({ ...msg, ts: Date.now() }))
    }
  } catch {
    // storage disabled
  }

  if (msg.provider === 'github' && typeof Event !== 'undefined') {
    try {
      win?.dispatchEvent?.(new Event(GITHUB_CHANGED_EVENT))
    } catch {
      // ignore
    }
  }

  if (opts?.closePopup !== false && isOAuthPopupWindow(win)) {
    try {
      win?.close?.()
    } catch {
      // browser prevented programmatic close
    }
  }
}

const completedGrants = new Map<string, Promise<OAuthReturnMessage>>()

export function resetCompletedGrantsForTest(): void {
  completedGrants.clear()
}

export interface GitHubUserSummaryInput {
  configured?: boolean
  connected?: boolean
  login?: string
}

export interface GitHubInstallationSummaryInput {
  login?: string
  type?: string
  connected?: boolean
  grant?: string
  htmlUrl?: string
}

export interface GitHubConnectionSummary {
  userConnected: boolean
  appConnected: boolean
  connected: boolean
  badgeLabel: string
  installationsLabel: string
}

/**
 * Combines personal GitHub OAuth (`/v1/provider/github/user`) and org GitHub App
 * installations (`/v1/provider/github/installations`) into one accurate status summary.
 */
export function summarizeGitHubConnection(
  user: GitHubUserSummaryInput | null | undefined,
  installations: readonly GitHubInstallationSummaryInput[] | null | undefined,
): GitHubConnectionSummary {
  const activeInstalls = (installations ?? []).filter(
    (i): i is GitHubInstallationSummaryInput & { login: string } => Boolean(i?.connected && i?.login),
  )
  const userConnected = Boolean(user?.connected)
  const appConnected = activeInstalls.length > 0
  const connected = userConnected || appConnected
  const userLogin = (user?.login ?? '').trim()
  const badgeLabel = userConnected
    ? userLogin
      ? `Connected (@${userLogin})`
      : 'Connected'
    : appConnected
      ? `Connected (${activeInstalls.map((i) => `@${i.login}`).join(', ')})`
      : ''
  const installationsLabel = activeInstalls
    .map((i) => `@${i.login}${i.grant === 'all' ? ' (all repos)' : i.grant === 'selected' ? ' (selected repos)' : ''}`)
    .join(', ')
  return { userConnected, appConnected, connected, badgeLabel, installationsLabel }
}

export function completeParkedOAuthGrant(opts: {
  apiBase: string
  provider: string
  grant: string
  token: string
  org?: string | null
  fetchImpl?: typeof fetch
}): Promise<OAuthReturnMessage> {
  const key = `${opts.provider}:${opts.grant}`
  const inflight = completedGrants.get(key)
  if (inflight) return inflight

  const fetchImpl = opts.fetchImpl ?? fetch
  const base = opts.apiBase.replace(/\/+$/, '')
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${opts.token}`,
  }
  if (opts.org) headers['X-Org-Id'] = opts.org

  const task = (async (): Promise<OAuthReturnMessage> => {
    try {
      const res = await fetchImpl(`${base}/v1/provider/${encodeURIComponent(opts.provider)}/user/complete`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ grant: opts.grant }),
      })
      const body = (await res.json().catch(() => ({}))) as {
        login?: string
        account?: string
        email?: string
        error?: string | { message?: string }
        message?: string
        detail?: string
      }
      if (!res.ok) {
        const reason =
          (typeof body.error === 'string' ? body.error : body.error?.message) ||
          body.message ||
          body.detail ||
          `HTTP ${res.status}`
        return { type: OAUTH_RETURN_CHANNEL, provider: opts.provider, ok: false, reason }
      }
      const account = (body.login || body.account || body.email || '').trim()
      return { type: OAUTH_RETURN_CHANNEL, provider: opts.provider, ok: true, account }
    } catch (err) {
      return {
        type: OAUTH_RETURN_CHANNEL,
        provider: opts.provider,
        ok: false,
        reason: err instanceof Error ? err.message : 'Network error completing authorization',
      }
    }
  })()

  completedGrants.set(key, task)
  return task
}
