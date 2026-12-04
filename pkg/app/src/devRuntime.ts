// The runtime behind Dev for this person: one interface, `DevRuntime` (@hanzo/dev),
// resolved in order.
//
//   local    the host's own Dev (where().runtime): Hanzo Desktop's computer.
//   machine  a computer they linked with `hanzo link` (Hanzo Link): the first of
//            GET /v1/machines that is online and publishes a ZAP endpoint.
//   cell     their cloud sandbox: POST /v1/dev/sessions leases it and answers
//            { id, label, zap, sandbox } (HIP-1330); DELETE /v1/dev/sessions/:id
//            releases it. A lease creates state, so it is asked for only when no
//            machine is linked. Refused or unavailable is no cell, never an error.
//   null     neither: Dev's own start state.
//
// Both are reached over ZAP (WebTransport) with the person's Hanzo IAM bearer.

import { useEffect, useState } from 'react'
import type { DevRuntime } from '@hanzo/dev'
import { api } from './lib/api'
import { bearer } from './lib/session'
import { where } from './where'

/** A linked computer, as `GET /v1/machines` lists it (Hanzo Link). */
interface MachineRow {
  id: string
  kind?: string
  name?: string
  state?: string
  zap?: string
}

export interface RuntimeHost {
  api?: string
  org?: string | null
  token?: () => string | null
}

interface Lease {
  id: string
  label?: string
  zap: string
  sandbox?: string
}

const origin = (host: string): string => (/^https?:\/\//.test(host) ? host : `https://${host}`)

const headers = (host?: RuntimeHost | null): HeadersInit | null => {
  const tok = host?.token?.() ?? bearer()
  if (!tok) return null
  return host?.org ? { Authorization: `Bearer ${tok}`, 'X-Org-Id': host.org } : { Authorization: `Bearer ${tok}` }
}

async function call<T>(method: string, path: string, signal?: AbortSignal, host?: RuntimeHost | null): Promise<T | null> {
  const auth = headers(host)
  if (!auth) return null
  const base = (host?.api ?? api()).replace(/\/+$/, '')
  try {
    const init: RequestInit =
      method === 'POST'
        ? { method, headers: { ...(auth as Record<string, string>), 'Content-Type': 'application/json' }, body: '{}', cache: 'no-store', signal }
        : { method, headers: auth, cache: 'no-store', signal }
    const res = await fetch(`${base}${path}`, init)
    return res.ok ? ((await res.json()) as T) : null
  } catch {
    return null
  }
}

export interface CloudDevTurnOptions {
  readonly input: string
  readonly model?: string | undefined
  readonly effort?: string | null | undefined
  readonly mode?: 'auto' | 'manual' | 'plan' | undefined
}

/**
 * Start a Cloud Dev Builder conversation via `POST /v1/agent/turns` (standard HTTPS + SSE).
 * Returns the created `sessionId` (`sess_...`) or throws a descriptive error so the composer
 * preserves the user's prompt instead of silently resetting.
 */
export async function startCloudDevTurn(
  host: RuntimeHost | null | undefined,
  opts: CloudDevTurnOptions,
): Promise<string> {
  const input = opts.input.trim()
  if (!input) throw new Error('Enter a prompt to start a Dev run.')
  const auth = headers(host)
  if (!auth) throw new Error('Sign in to start a Cloud Dev run.')
  const base = (host?.api ?? api()).replace(/\/+$/, '')
  const body: Record<string, string> = { input, mode: opts.mode ?? 'auto' }
  if (opts.model?.trim()) body.model = opts.model.trim()
  if (opts.effort?.trim()) body.effort = opts.effort.trim()
  const res = await fetch(`${base}/v1/agent/turns`, {
    method: 'POST',
    headers: { ...(auth as Record<string, string>), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  })
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null
  if (!res.ok) {
    const detail =
      (typeof data?.detail === 'string' && data.detail.trim()) ||
      (typeof data?.error === 'string' && data.error.trim()) ||
      (typeof data?.message === 'string' && data.message.trim()) ||
      `Cloud Dev request failed (${res.status}).`
    throw new Error(detail)
  }
  const sessionId = typeof data?.sessionId === 'string' ? data.sessionId.trim() : ''
  if (!sessionId) throw new Error('Cloud Dev did not return a session ID. Please try again.')
  return sessionId
}

const tokenFor = (host?: RuntimeHost | null) => async (): Promise<string> => host?.token?.() ?? bearer() ?? ''

/** The linked machines, online, that a browser can reach over ZAP (https; WebTransport has no plain http). Reads only; nothing is leased. */
export async function machines(signal?: AbortSignal, host?: RuntimeHost | null): Promise<readonly DevRuntime[]> {
  const found = await call<{ machines?: MachineRow[]; sources?: MachineRow[] }>('GET', '/v1/machines', signal, host)
  return (found?.machines ?? found?.sources ?? [])
    .filter((m) => m.zap && m.state === 'online' && origin(m.zap).startsWith('https:'))
    .map((m) => ({ kind: 'machine', id: m.id, label: m.name ?? m.id, zap: origin(m.zap as string), token: tokenFor(host) }))
}

/** The host's own Dev first, then a linked machine, else a leased cloud cell, else null. `skip` names runtimes that would not pair this session. */
export async function resolveRuntime(signal: AbortSignal, skip: ReadonlySet<string> = new Set(), host?: RuntimeHost | null): Promise<DevRuntime | null> {
  const local = await where().runtime?.().catch(() => null)
  if (local && !skip.has(local.id)) return local
  const linked = (await machines(signal, host)).find((m) => !skip.has(m.id))
  if (linked) return linked
  return cell(signal, host)
}

/** A cloud cell, leased: null when `/v1/dev/sessions` is not there or refuses. Accepts `(signal?, host?)` or `(host)`. */
export async function cell(signalOrHost?: AbortSignal | RuntimeHost | null, maybeHost?: RuntimeHost | null): Promise<DevRuntime | null> {
  const isSig = signalOrHost instanceof AbortSignal
  const signal = isSig ? signalOrHost : undefined
  const host = isSig ? maybeHost : signalOrHost
  const lease = await call<Lease>('POST', '/v1/dev/sessions', signal, host)
  return lease?.zap
    ? { kind: 'cell', id: lease.id, label: lease.label ?? 'Hanzo cloud', zap: origin(lease.zap), token: tokenFor(host), sandbox: lease.sandbox }
    : null
}

/** Gives a cell back; a machine is never ours to release. */
export const release = (runtime: DevRuntime, host?: RuntimeHost | null): Promise<unknown> =>
  runtime.kind === 'cell' ? call('DELETE', `/v1/dev/sessions/${encodeURIComponent(runtime.id)}`, undefined, host) : Promise.resolve()

/**
 * `runtime` is undefined while it is being found, null when there is none. `fail` is for a runtime
 * that would not pair: it is not tried again this session, and the next (a machine, else a cloud
 * cell, else none: Dev's start state) takes its place.
 */
export function useDevRuntime(on: boolean): { runtime: DevRuntime | null | undefined; fail: (r: DevRuntime) => void } {
  const [runtime, setRuntime] = useState<DevRuntime | null | undefined>(undefined)
  const [skip, setSkip] = useState<ReadonlySet<string>>(() => new Set())
  useEffect(() => {
    if (!on) return
    const ctl = new AbortController()
    let found: DevRuntime | null = null
    void resolveRuntime(ctl.signal, skip).then((r) => {
      found = r
      if (!ctl.signal.aborted) setRuntime(r)
      else if (r) void release(r)
    })
    return () => {
      ctl.abort()
      if (found) void release(found)
    }
  }, [on, skip])
  const fail = (r: DevRuntime) => setSkip((prev) => new Set(prev).add(r.id))
  return { runtime, fail }
}
