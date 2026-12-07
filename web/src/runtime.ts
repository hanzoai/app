import type { Turn } from '@hanzo/app/lib/local'
import type { HanzoOssRuntimeConfig } from './env.d.ts'

export type PlacementPolicy = 'private' | 'sovereign' | 'hybrid' | 'cloud'

export const OSS_PLACEMENT_STORAGE_KEY = 'hanzo.oss.placement'
export const DEFAULT_CLOUD_API_URL = 'https://api.hanzo.ai'
export const DEFAULT_IAM_URL = 'https://hanzo.ai'

export interface CapabilityState {
  available: boolean
  streaming?: boolean
  reason?: string
}

export interface CapabilitiesSnapshot {
  api_version: string
  placement: PlacementPolicy
  capabilities: {
    chat: CapabilityState
    embeddings: CapabilityState
    storage: CapabilityState
    agents: CapabilityState
    browser: CapabilityState
    meet: CapabilityState
    billing: CapabilityState
  }
}

export interface ResolvedOssEndpoints {
  placement: PlacementPolicy
  apiOrigin: string
  iamOrigin: string
  siteOrigin: string
  clientId: string
}

/** Normalize legacy issuer URLs onto unified `https://hanzo.ai`. */
export function normalizeIamOrigin(raw?: string): string {
  const cleaned = (raw ?? '').trim().replace(/\/+$/, '')
  if (!cleaned || cleaned === 'https://hanzo.id' || cleaned === 'http://hanzo.id') {
    return DEFAULT_IAM_URL
  }
  return cleaned
}

export function normalizePlacement(raw?: string | null): PlacementPolicy | null {
  const v = (raw ?? '').trim().toLowerCase()
  if (v === 'private' || v === 'sovereign' || v === 'hybrid' || v === 'cloud') {
    return v
  }
  if (v === 'local') return 'private'
  return null
}

export function readStoredPlacement(
  storage: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): PlacementPolicy | null {
  try {
    return normalizePlacement(storage?.getItem(OSS_PLACEMENT_STORAGE_KEY))
  } catch {
    return null
  }
}

export function writeStoredPlacement(
  placement: PlacementPolicy,
  storage: Pick<Storage, 'setItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): void {
  try {
    storage?.setItem(OSS_PLACEMENT_STORAGE_KEY, placement)
  } catch {
    // ignore storage restrictions
  }
}

/**
 * Resolve deployment-invariant client endpoints.
 * The browser addresses ONE canonical `/v1/<svc>` API origin and never constructs
 * backend-specific URLs or knows internal engine/daemon ports.
 */
export function resolveOssEndpoints(opts: {
  config?: HanzoOssRuntimeConfig
  locationOrigin?: string
  locationHostname?: string
  storedPlacement?: PlacementPolicy | null
}): ResolvedOssEndpoints {
  const cfg = opts.config ?? {}
  const host = (opts.locationHostname ?? '127.0.0.1').toLowerCase()
  const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
  const origin = (opts.locationOrigin ?? 'http://127.0.0.1:3000').replace(/\/+$/, '')

  const configuredPlacement = normalizePlacement(cfg.placement)
  const placement: PlacementPolicy =
    opts.storedPlacement ?? configuredPlacement ?? (isLocalHost ? 'private' : 'cloud')

  const iamOrigin = normalizeIamOrigin(cfg.iamHost)
  const siteOrigin = (cfg.siteHost ?? DEFAULT_IAM_URL).trim().replace(/\/+$/, '') || DEFAULT_IAM_URL
  const clientId = (cfg.clientId ?? 'hanzo-app').trim() || 'hanzo-app'

  const apiOrigin = cfg.apiHost?.trim()
    ? cfg.apiHost.trim().replace(/\/+$/, '')
    : isLocalHost
      ? origin
      : DEFAULT_CLOUD_API_URL

  return {
    placement,
    apiOrigin,
    iamOrigin,
    siteOrigin,
    clientId,
  }
}

const OFFLINE_CAPABILITIES: CapabilitiesSnapshot = {
  api_version: '1',
  placement: 'private',
  capabilities: {
    chat: { available: false, streaming: false, reason: 'runtime_offline' },
    embeddings: { available: false, reason: 'runtime_offline' },
    storage: { available: false, reason: 'runtime_offline' },
    agents: { available: false, reason: 'runtime_offline' },
    browser: { available: false, reason: 'not_configured' },
    meet: { available: false, reason: 'not_configured' },
    billing: { available: false, reason: 'offline' },
  },
}

/**
 * Discover runtime capabilities via canonical `GET /v1/platform/capabilities`.
 * Never probes backend-specific ports or `/__local/*` paths.
 */
export async function fetchCapabilities(
  apiOrigin = '',
  fetchImpl: typeof fetch = fetch,
): Promise<CapabilitiesSnapshot> {
  try {
    const base = apiOrigin.replace(/\/+$/, '')
    const res = await fetchImpl(`${base}/v1/platform/capabilities`, { cache: 'no-store' })
    if (!res.ok) return OFFLINE_CAPABILITIES
    const data = (await res.json()) as Partial<CapabilitiesSnapshot>
    const placement = normalizePlacement(data.placement) ?? 'private'
    return {
      api_version: String(data.api_version ?? '1'),
      placement,
      capabilities: {
        chat: data.capabilities?.chat ?? OFFLINE_CAPABILITIES.capabilities.chat,
        embeddings: data.capabilities?.embeddings ?? OFFLINE_CAPABILITIES.capabilities.embeddings,
        storage: data.capabilities?.storage ?? OFFLINE_CAPABILITIES.capabilities.storage,
        agents: data.capabilities?.agents ?? OFFLINE_CAPABILITIES.capabilities.agents,
        browser: data.capabilities?.browser ?? OFFLINE_CAPABILITIES.capabilities.browser,
        meet: data.capabilities?.meet ?? OFFLINE_CAPABILITIES.capabilities.meet,
        billing: data.capabilities?.billing ?? OFFLINE_CAPABILITIES.capabilities.billing,
      },
    }
  } catch {
    return OFFLINE_CAPABILITIES
  }
}

/**
 * Submit a unified chat completion to ONE canonical endpoint: `POST /v1/ai/chat/completions`.
 * Supports the identical SSE streaming contract across private, sovereign, hybrid, and cloud
 * placements — the runtime resolves the target under placement policy.
 */
export async function sendUnifiedChat(opts: {
  messages: Turn[]
  model?: string
  stream?: boolean
  onDelta?: (chunk: string) => void
  signal: AbortSignal
  apiOrigin?: string
  headers?: Record<string, string>
  fetchImpl?: typeof fetch
}): Promise<string> {
  const fetchImpl = opts.fetchImpl ?? fetch
  const base = (opts.apiOrigin ?? '').replace(/\/+$/, '')
  const url = `${base}/v1/ai/chat/completions`
  const wantStream = opts.stream ?? true

  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.headers ?? {}),
    },
    body: JSON.stringify({
      model: opts.model || 'enso',
      messages: opts.messages,
      stream: wantStream,
    }),
    signal: opts.signal,
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    let detail = errText.slice(0, 240)
    try {
      const parsed = JSON.parse(errText) as { detail?: string; error?: string | { message?: string } }
      if (parsed.detail) detail = parsed.detail
      else if (typeof parsed.error === 'string') detail = parsed.error
      else if (parsed.error?.message) detail = parsed.error.message
    } catch {
      // keep raw snippet
    }
    throw new Error(`Chat request failed (HTTP ${res.status})${detail ? `: ${detail}` : ''}`)
  }

  const contentType = res.headers.get('content-type') || ''
  if (contentType.includes('text/event-stream') && res.body) {
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let fullText = ''

    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const rawLine of lines) {
        const line = rawLine.trim()
        if (!line.startsWith('data:')) continue
        const payload = line.slice(5).trim()
        if (!payload || payload === '[DONE]') continue
        try {
          const chunk = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>
          }
          const piece =
            chunk.choices?.[0]?.delta?.content ?? chunk.choices?.[0]?.message?.content ?? ''
          if (piece) {
            fullText += piece
            opts.onDelta?.(piece)
          }
        } catch {
          // ignore malformed keepalive frames
        }
      }
    }

    const trimmed = fullText.trim()
    if (!trimmed) {
      throw new Error('Unified chat stream completed with an empty response.')
    }
    return trimmed
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>
  }
  const text = data.choices?.[0]?.message?.content?.trim()
  if (!text) {
    throw new Error('Unified chat endpoint returned an empty response.')
  }
  opts.onDelta?.(text)
  return text
}
