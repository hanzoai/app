import type { Turn } from '@hanzo/app/lib/local'
import type { HanzoOssRuntimeConfig } from './env.d.ts'

export type OssBackendMode = 'local' | 'cloud'

export const OSS_MODE_STORAGE_KEY = 'hanzo.oss.mode'
export const DEFAULT_HANZOD_URL = 'http://127.0.0.1:3690'
export const DEFAULT_ENGINE_URL = 'http://127.0.0.1:1234'
export const DEFAULT_CLOUD_API_URL = 'https://api.hanzo.ai'
export const DEFAULT_IAM_URL = 'https://hanzo.ai'

export interface LocalProbeSnapshot {
  hanzodOnline: boolean
  hanzodUrl: string
  hanzodLabel: string
  engineOnline: boolean
  engineUrl: string
  engineModels: string[]
}

export interface ResolvedOssEndpoints {
  mode: OssBackendMode
  apiOrigin: string
  iamOrigin: string
  siteOrigin: string
  clientId: string
  hanzodOrigin: string
  engineOrigin: string
}

/** Normalize legacy issuer URLs onto unified `https://hanzo.ai`. */
export function normalizeIamOrigin(raw?: string): string {
  const cleaned = (raw ?? '').trim().replace(/\/+$/, '')
  if (!cleaned || cleaned === 'https://hanzo.id' || cleaned === 'http://hanzo.id') {
    return DEFAULT_IAM_URL
  }
  return cleaned
}

export function readStoredOssMode(
  storage: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): OssBackendMode | null {
  try {
    const v = storage?.getItem(OSS_MODE_STORAGE_KEY)?.trim().toLowerCase()
    if (v === 'local' || v === 'cloud') return v
  } catch {
    // ignore storage restrictions
  }
  return null
}

export function writeStoredOssMode(
  mode: OssBackendMode,
  storage: Pick<Storage, 'setItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): void {
  try {
    storage?.setItem(OSS_MODE_STORAGE_KEY, mode)
  } catch {
    // ignore storage restrictions
  }
}

export function resolveOssEndpoints(opts: {
  config?: HanzoOssRuntimeConfig
  locationOrigin?: string
  locationHostname?: string
  storedMode?: OssBackendMode | null
}): ResolvedOssEndpoints {
  const cfg = opts.config ?? {}
  const host = (opts.locationHostname ?? '127.0.0.1').toLowerCase()
  const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
  const origin = (opts.locationOrigin ?? 'http://127.0.0.1:3000').replace(/\/+$/, '')

  const configuredMode = cfg.mode === 'local' || cfg.mode === 'cloud' ? cfg.mode : null
  const mode: OssBackendMode = opts.storedMode ?? configuredMode ?? (isLocalHost ? 'local' : 'cloud')

  const iamOrigin = normalizeIamOrigin(cfg.iamHost)
  const siteOrigin = (cfg.siteHost ?? DEFAULT_IAM_URL).trim().replace(/\/+$/, '') || DEFAULT_IAM_URL
  const clientId = (cfg.clientId ?? 'hanzo-app').trim() || 'hanzo-app'
  const hanzodOrigin = (cfg.hanzodHost ?? DEFAULT_HANZOD_URL).trim().replace(/\/+$/, '')
  const engineOrigin = (cfg.engineHost ?? DEFAULT_ENGINE_URL).trim().replace(/\/+$/, '')

  // On localhost, route API requests through same-origin dev proxy so CORS never blocks
  // either local `hanzod`/`hanzo engine` or optional `https://api.hanzo.ai` sessions.
  const apiOrigin = cfg.apiHost?.trim()
    ? cfg.apiHost.trim().replace(/\/+$/, '')
    : isLocalHost
      ? origin
      : DEFAULT_CLOUD_API_URL

  return {
    mode,
    apiOrigin,
    iamOrigin,
    siteOrigin,
    clientId,
    hanzodOrigin,
    engineOrigin,
  }
}

/**
 * Probe local `hanzod` (`127.0.0.1:3690`) and `hanzo engine` (`127.0.0.1:1234`)
 * through the canonical same-origin `/v1/platform/health` probe.
 */
export async function probeLocalBackends(
  origin = '',
  fetchImpl: typeof fetch = fetch,
): Promise<LocalProbeSnapshot> {
  const fallback: LocalProbeSnapshot = {
    hanzodOnline: false,
    hanzodUrl: DEFAULT_HANZOD_URL,
    hanzodLabel: 'Local hanzod',
    engineOnline: false,
    engineUrl: DEFAULT_ENGINE_URL,
    engineModels: [],
  }
  try {
    const res = await fetchImpl(`${origin.replace(/\/+$/, '')}/v1/platform/health`, {
      cache: 'no-store',
    })
    if (!res.ok) return fallback
    const data = (await res.json()) as {
      node?: { url?: string; online?: boolean; info?: { hostname?: string } }
      hanzod?: { url?: string; online?: boolean; info?: { hostname?: string } }
      ai?: { url?: string; online?: boolean; models?: string[] }
      engine?: { url?: string; online?: boolean; models?: string[] }
    }
    const nodeInfo = data.node ?? data.hanzod
    const aiInfo = data.ai ?? data.engine
    return {
      hanzodOnline: Boolean(nodeInfo?.online),
      hanzodUrl: nodeInfo?.url || DEFAULT_HANZOD_URL,
      hanzodLabel: nodeInfo?.info?.hostname
        ? `Local (${nodeInfo.info.hostname})`
        : 'This computer (hanzod)',
      engineOnline: Boolean(aiInfo?.online),
      engineUrl: aiInfo?.url || DEFAULT_ENGINE_URL,
      engineModels: Array.isArray(aiInfo?.models) ? aiInfo.models : [],
    }
  } catch {
    return fallback
  }
}

/**
 * Send a sovereign local chat completion through the canonical same-origin
 * `/v1/ai/chat/completions` endpoint (routed to local `hanzod` / `hanzo engine`).
 */
export async function sendLocalEngineChat(opts: {
  messages: Turn[]
  model?: string
  signal: AbortSignal
  origin?: string
  fetchImpl?: typeof fetch
}): Promise<string> {
  const fetchImpl = opts.fetchImpl ?? fetch
  const base = (opts.origin ?? '').replace(/\/+$/, '')
  const url = `${base}/v1/ai/chat/completions`
  const payload = {
    model: opts.model || 'local-model',
    messages: opts.messages,
    stream: false,
  }

  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: opts.signal,
    })
    if (!res.ok) {
      const errBody = await res.text().catch(() => '')
      throw new Error(
        `Local AI backend ${url} returned HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 180)}` : ''}`,
      )
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>
    }
    const text = data.choices?.[0]?.message?.content?.trim()
    if (text) return text
    throw new Error(`Local AI backend ${url} returned an empty response.`)
  } catch (err) {
    if (opts.signal.aborted) throw err
    if (err instanceof Error) throw err
    throw new Error(String(err))
  }
}
