import { api } from '../../lib/api'
import { bearer, org as sessionOrg } from '../../lib/session'
import type { ClusterNode, ClusterService, ClusterSnapshot, DiagnosticResult, NodeHealth } from './types'

export interface ClusterFetchOptions {
  /** Override resolved gateway base URL (defaults to host `api()`). */
  apiBase?: string
  /** IAM bearer token (defaults to active session `bearer()`). */
  accessToken?: string | null
  /** Active organization id (defaults to active session `org()`). */
  orgId?: string | null
  /** Optional custom fetch implementation for tests. */
  fetchFn?: typeof fetch
  /** Optional abort signal. */
  signal?: AbortSignal
}

interface EndpointOutcome<T> {
  ok: boolean
  statusCode: number | null
  unauthenticated: boolean
  data: T | null
  error: string | null
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : []
}

function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined
}

function asNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function normalizeNodeHealth(raw: unknown): NodeHealth {
  const s = (asString(raw) ?? '').toLowerCase()
  if (s === 'online' || s === 'healthy' || s === 'ready' || s === 'active' || s === 'ok' || s === 'up') return 'online'
  if (s === 'degraded' || s === 'busy' || s === 'warning' || s === 'draining') return 'degraded'
  if (s === 'offline' || s === 'unhealthy' || s === 'down' || s === 'error' || s === 'dead') return 'offline'
  return 'unknown'
}

function normalizeServiceHealth(raw: unknown): ClusterService['health'] {
  if (raw === true) return 'healthy'
  if (raw === false) return 'unhealthy'
  const s = (asString(raw) ?? '').toLowerCase()
  if (s === 'healthy' || s === 'ok' || s === 'up' || s === 'ready' || s === 'pass') return 'healthy'
  if (s === 'degraded' || s === 'warn' || s === 'warning') return 'degraded'
  if (s === 'unhealthy' || s === 'down' || s === 'error' || s === 'fail' || s === 'failed') return 'unhealthy'
  return 'unknown'
}

/** Resolves the gateway base URL from host configuration with no trailing slash. */
export function resolveClusterApiBase(override?: string): string {
  const base = (override?.trim() || api()).replace(/\/+$/, '')
  return base
}

async function fetchJsonEndpoint(
  url: string,
  headers: Record<string, string>,
  fetchFn: typeof fetch,
  signal?: AbortSignal,
): Promise<EndpointOutcome<unknown>> {
  try {
    const res = await fetchFn(url, {
      method: 'GET',
      headers,
      credentials: 'include',
      signal,
    })
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        statusCode: res.status,
        unauthenticated: true,
        data: null,
        error: `HTTP ${res.status} (authentication required)`,
      }
    }
    if (!res.ok) {
      return {
        ok: false,
        statusCode: res.status,
        unauthenticated: false,
        data: null,
        error: `HTTP ${res.status} ${res.statusText || 'request failed'}`.trim(),
      }
    }
    const text = await res.text()
    if (!text.trim()) {
      return { ok: true, statusCode: res.status, unauthenticated: false, data: {}, error: null }
    }
    try {
      return { ok: true, statusCode: res.status, unauthenticated: false, data: JSON.parse(text), error: null }
    } catch {
      return {
        ok: false,
        statusCode: res.status,
        unauthenticated: false,
        data: null,
        error: 'Invalid JSON response from server',
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return {
      ok: false,
      statusCode: null,
      unauthenticated: false,
      data: null,
      error: msg || 'Network request failed',
    }
  }
}

function parseWorkers(payload: unknown): ClusterNode[] {
  const obj = asRecord(payload)
  const rows = Array.isArray(payload)
    ? payload
    : asArray(obj.workers ?? obj.nodes ?? obj.data ?? obj.items)

  return rows.map((item, idx) => {
    const row = asRecord(item)
    const id = asString(row.id) ?? asString(row.workerId) ?? asString(row.hostname) ?? `worker-${idx + 1}`
    const name = asString(row.name) ?? asString(row.hostname) ?? id
    const health = normalizeNodeHealth(row.status ?? row.health ?? row.state)
    return {
      id,
      name,
      health,
      backend: asString(row.backend) ?? asString(row.arch) ?? asString(row.accelerator),
      role: asString(row.role) ?? asString(row.queue) ?? asString(row.taskQueue),
      region: asString(row.region) ?? asString(row.zone),
      latencyMs: asNumber(row.latencyMs ?? row.latency_ms),
      lastSeen: asString(row.lastSeen) ?? asString(row.last_seen) ?? asString(row.updatedAt),
    }
  })
}

function parsePlatformHealth(payload: unknown): ClusterService[] {
  const obj = asRecord(payload)
  const services: ClusterService[] = []

  const rawServices = obj.services ?? obj.components ?? obj.checks
  if (Array.isArray(rawServices)) {
    for (let i = 0; i < rawServices.length; i++) {
      const s = asRecord(rawServices[i])
      const id = asString(s.id) ?? asString(s.name) ?? `service-${i + 1}`
      services.push({
        id,
        name: asString(s.name) ?? id,
        health: normalizeServiceHealth(s.status ?? s.health ?? s.ok),
        detail: asString(s.detail) ?? asString(s.message) ?? asString(s.error),
      })
    }
  } else if (rawServices && typeof rawServices === 'object') {
    for (const [k, v] of Object.entries(asRecord(rawServices))) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const sv = asRecord(v)
        services.push({
          id: k,
          name: asString(sv.name) ?? k,
          health: normalizeServiceHealth(sv.status ?? sv.health ?? sv.ok),
          detail: asString(sv.detail) ?? asString(sv.message) ?? asString(sv.error),
        })
      } else {
        services.push({
          id: k,
          name: k,
          health: normalizeServiceHealth(v),
        })
      }
    }
  } else if (obj.status !== undefined || obj.ok !== undefined) {
    services.push({
      id: 'platform',
      name: 'Platform Gateway',
      health: normalizeServiceHealth(obj.status ?? obj.ok),
      detail: asString(obj.version) ? `v${asString(obj.version)}` : asString(obj.message),
    })
  }

  return services
}

/**
 * Fetches live cluster & runtime telemetry from authenticated `/v1` endpoints:
 * - `GET /v1/platform/health`
 * - `GET /v1/fleet/workers`
 *
 * Never fabricates healthy nodes or mock metrics on failure; surfaces explicit
 * `unauthenticated`, `error`, or `degraded` states with real failure details.
 */
export async function fetchClusterSnapshot(options: ClusterFetchOptions = {}): Promise<ClusterSnapshot> {
  const apiBase = resolveClusterApiBase(options.apiBase)
  const token = options.accessToken !== undefined ? options.accessToken : bearer()
  const activeOrg = options.orgId !== undefined ? options.orgId : sessionOrg()
  const fetchFn = options.fetchFn ?? globalThis.fetch
  const fetchedAt = new Date().toISOString()

  if (!token) {
    return {
      status: 'unauthenticated',
      apiBase,
      fetchedAt,
      latencyMs: null,
      nodes: [],
      services: [],
      error: 'Sign in with Hanzo IAM to inspect live cluster and runtime status.',
      partialError: null,
    }
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
  }
  if (activeOrg) headers['X-Organization-Id'] = activeOrg

  const startedAt = Date.now()
  const [healthRes, workersRes] = await Promise.all([
    fetchJsonEndpoint(`${apiBase}/v1/platform/health`, headers, fetchFn, options.signal),
    fetchJsonEndpoint(`${apiBase}/v1/fleet/workers`, headers, fetchFn, options.signal),
  ])
  const latencyMs = Math.max(0, Date.now() - startedAt)

  if (healthRes.unauthenticated && workersRes.unauthenticated) {
    return {
      status: 'unauthenticated',
      apiBase,
      fetchedAt,
      latencyMs,
      nodes: [],
      services: [],
      error: 'Session expired or unauthorized for /v1/platform/health and /v1/fleet/workers.',
      partialError: null,
    }
  }

  if (!healthRes.ok && !workersRes.ok) {
    return {
      status: 'error',
      apiBase,
      fetchedAt,
      latencyMs,
      nodes: [],
      services: [],
      error: `Unable to reach cluster telemetry — health: ${healthRes.error}; workers: ${workersRes.error}`,
      partialError: null,
    }
  }

  const services = healthRes.ok ? parsePlatformHealth(healthRes.data) : []
  const nodes = workersRes.ok ? parseWorkers(workersRes.data) : []

  const partialErrors: string[] = []
  if (!healthRes.ok) partialErrors.push(`/v1/platform/health: ${healthRes.error}`)
  if (!workersRes.ok) partialErrors.push(`/v1/fleet/workers: ${workersRes.error}`)

  const hasUnhealthyService = services.some((s) => s.health === 'unhealthy' || s.health === 'degraded')
  const hasOfflineNode = nodes.some((n) => n.health === 'offline' || n.health === 'degraded')

  const status =
    partialErrors.length > 0 || hasUnhealthyService || hasOfflineNode
      ? 'degraded'
      : 'connected'

  return {
    status,
    apiBase,
    fetchedAt,
    latencyMs,
    nodes,
    services,
    error: null,
    partialError: partialErrors.length > 0 ? partialErrors.join(' · ') : null,
  }
}

export interface DiagnosticOptions {
  apiBase?: string
  accessToken?: string | null
  orgId?: string | null
  model?: string
  fetchFn?: typeof fetch
  signal?: AbortSignal
}

/**
 * Runs an authenticated AI diagnostic against live cluster telemetry via
 * `POST /v1/chat/completions`. Surfaces real errors explicitly and never
 * fabricates a healthy diagnostic summary on failure.
 */
export async function runClusterDiagnostic(
  snapshot: ClusterSnapshot,
  options: DiagnosticOptions = {},
): Promise<DiagnosticResult> {
  const checkedAt = new Date().toISOString()
  const apiBase = resolveClusterApiBase(options.apiBase ?? snapshot.apiBase)
  const token = options.accessToken !== undefined ? options.accessToken : bearer()
  const activeOrg = options.orgId !== undefined ? options.orgId : sessionOrg()
  const fetchFn = options.fetchFn ?? globalThis.fetch

  if (!token) {
    return {
      ok: false,
      summary: null,
      error: 'Authentication required to run AI cluster diagnostics.',
      checkedAt,
    }
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
  }
  if (activeOrg) headers['X-Organization-Id'] = activeOrg

  const prompt = [
    'Summarize this live Hanzo cluster snapshot in 2-3 concise sentences. Highlight any offline nodes, degraded services, or endpoint errors.',
    JSON.stringify({
      status: snapshot.status,
      apiBase: snapshot.apiBase,
      latencyMs: snapshot.latencyMs,
      error: snapshot.error,
      partialError: snapshot.partialError,
      nodes: snapshot.nodes,
      services: snapshot.services,
    }),
  ].join('\n')

  try {
    const res = await fetchFn(`${apiBase}/v1/chat/completions`, {
      method: 'POST',
      headers,
      credentials: 'include',
      signal: options.signal,
      body: JSON.stringify({
        model: options.model ?? 'enso-auto',
        messages: [
          { role: 'system', content: 'You are a concise site reliability assistant.' },
          { role: 'user', content: prompt },
        ],
        max_tokens: 180,
      }),
    })
    if (!res.ok) {
      return {
        ok: false,
        summary: null,
        error: `AI diagnostic request failed: HTTP ${res.status} ${res.statusText || ''}`.trim(),
        checkedAt,
      }
    }
    const body = asRecord(await res.json())
    const choices = asArray(body.choices)
    const first = asRecord(choices[0])
    const message = asRecord(first.message)
    const content = asString(message.content)
    if (!content) {
      return {
        ok: false,
        summary: null,
        error: 'AI diagnostic returned an empty response.',
        checkedAt,
      }
    }
    return {
      ok: true,
      summary: content,
      error: null,
      checkedAt,
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return {
      ok: false,
      summary: null,
      error: `AI diagnostic error: ${msg || 'request failed'}`,
      checkedAt,
    }
  }
}
