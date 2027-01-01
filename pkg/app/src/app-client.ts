/**
 * Zero-React client contract, Hanzo Cloud `/v1/*` request helper, and browser
 * export utilities shared by all standalone Hanzo apps (`@hanzo/app/app-client`).
 *
 * Licensed under Apache-2.0 OR MIT.
 */

export interface NativeAppProps {
  readonly appId: string
  readonly appName: string
  readonly suite: string
  readonly summary: string
  readonly hip: string
  readonly apiBase: string
  readonly isAuthenticated: boolean
  readonly getToken: () => string | null
  readonly org?: string | null
  readonly onNavigate: (to: string) => void
}

export interface CloudResponse<T = unknown> {
  readonly ok: boolean
  readonly status: number
  readonly data?: T
  readonly error?: string
}

export interface CloudRequestOptions extends RequestInit {
  /** Request timeout in milliseconds when `signal` is not provided (default: 8000). */
  readonly timeoutMs?: number
}

const DEFAULT_TIMEOUT_MS = 8000

/**
 * Send an authenticated request to Hanzo Cloud (`/v1/*`) with JSON parsing,
 * bearer auth forwarding, and timeout protection.
 */
export async function cloudRequest<T = unknown>(
  apiBase: string,
  path: string,
  token: string | null,
  init: CloudRequestOptions = {},
): Promise<CloudResponse<T>> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, signal: userSignal, ...rest } = init
  const base = apiBase.replace(/\/+$/, '')
  const cleanPath = path.startsWith('/') ? path : `/${path}`
  const headers = new Headers(rest.headers)

  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json')
  }
  if (rest.body && !headers.has('Content-Type') && typeof rest.body === 'string') {
    headers.set('Content-Type', 'application/json')
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  let controller: AbortController | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let signal = userSignal

  if (!signal && timeoutMs > 0) {
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      signal = AbortSignal.timeout(timeoutMs)
    } else if (typeof AbortController !== 'undefined') {
      controller = new AbortController()
      signal = controller.signal
      timer = setTimeout(() => controller?.abort(new Error(`Request timed out after ${timeoutMs}ms`)), timeoutMs)
    }
  }

  try {
    const res = await fetch(`${base}${cleanPath}`, {
      ...rest,
      headers,
      signal,
    })
    const text = await res.text()
    let parsed: unknown = undefined
    if (text) {
      try {
        parsed = JSON.parse(text)
      } catch {
        parsed = text
      }
    }

    if (!res.ok) {
      let msg = `HTTP ${res.status}`
      if (typeof parsed === 'object' && parsed !== null) {
        const record = parsed as Record<string, unknown>
        if (typeof record.error === 'string' && record.error.trim()) {
          msg = record.error
        } else if (typeof record.error === 'object' && record.error !== null && 'message' in record.error) {
          msg = String((record.error as { message: unknown }).message)
        } else if (typeof record.message === 'string' && record.message.trim()) {
          msg = record.message
        }
      }
      return { ok: false, status: res.status, error: msg }
    }

    return { ok: true, status: res.status, data: parsed as T }
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : String(err),
    }
  } finally {
    if (timer !== null) {
      clearTimeout(timer)
    }
  }
}

/** Download a UTF-8 text or JSON/CSV/Markdown artifact in browser environments. */
export function downloadTextFile(
  filename: string,
  content: string,
  mime = 'text/plain;charset=utf-8',
): void {
  try {
    if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
      return
    }
    const blob = new Blob([content], { type: mime })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  } catch {
    // Ignore in non-DOM test or SSR environments.
  }
}

/** Download a data URL (e.g. PNG/SVG canvas snapshot) in browser environments. */
export function downloadDataUrl(filename: string, dataUrl: string): void {
  try {
    if (typeof document === 'undefined') {
      return
    }
    const a = document.createElement('a')
    a.href = dataUrl
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
  } catch {
    // Ignore in non-DOM test or SSR environments.
  }
}

/** Generate a short collision-resistant client ID. */
export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}
