/**
 * Hydrate the signed-in `@hanzo/dev` composer (`DevHome`, draft id `dev-home`)
 * AND the signed-out guest chat (`sessionStorage['hz_prompt']`) from `?q=` or
 * `?prompt=` URL parameters before `@hanzo/dev` mounts.
 */

export const COMPOSER_DRAFT_STORAGE_KEY = 'hanzodev:composer-drafts:v1'
export const COMPOSER_DRAFT_STORAGE_VERSION = 9
export const HOME_DRAFT_KEY = 'dev-home'

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

const OIDC_PROMPT_TOKENS = new Set(['none', 'login', 'consent', 'select_account'])
const AUTH_PATH_RE = /^\/(?:login|signup|signin|forget|join|auth)(?:\/|$)/i

function splitPathAndQuery(input: string): { path: string; query: string } {
  const hashIndex = input.indexOf('#')
  const withoutHash = hashIndex >= 0 ? input.slice(0, hashIndex) : input
  const qIndex = withoutHash.indexOf('?')
  if (qIndex < 0) return { path: withoutHash, query: '' }
  let path = withoutHash.slice(0, qIndex)
  if (/^https?:\/\//i.test(path)) {
    try {
      path = new URL(withoutHash).pathname
    } catch {
      // keep raw path
    }
  }
  return { path, query: withoutHash.slice(qIndex + 1) }
}

/**
 * True when `?prompt=` is an OIDC Core §3.1.2.1 `prompt` parameter (`login`,
 * `select_account`, `consent`, `none`) rather than a chat/dev composer seed.
 */
export function isOidcPromptParam(path: string, params: URLSearchParams): boolean {
  const rawPrompt = params.get('prompt')?.trim()
  if (!rawPrompt) return false
  if (params.has('client_id') && params.has('redirect_uri')) return true
  if (params.get('response_type') === 'code') return true
  const tokens = rawPrompt.toLowerCase().split(/\s+/).filter(Boolean)
  if (tokens.length > 0 && tokens.every((tok) => OIDC_PROMPT_TOKENS.has(tok))) {
    return AUTH_PATH_RE.test(path) || path === ''
  }
  return false
}

/** Extract a trimmed prompt from `?q=` (preferred) or `?prompt=` in a URL or query string. */
export function extractUrlPrompt(input: string): string | null {
  if (!input) return null
  const { path, query } = splitPathAndQuery(input)
  if (!query) return null
  const params = new URLSearchParams(query)
  const q = (params.get('q') ?? '').trim()
  if (q.length > 0) return q
  if (isOidcPromptParam(path, params)) return null
  const value = (params.get('prompt') ?? '').trim()
  return value.length > 0 ? value : null
}

/** Strip `q` and non-OIDC `prompt` from a path+search+hash address while preserving other params. */
export function stripPromptParams(address: string): string {
  const hashIndex = address.indexOf('#')
  const hash = hashIndex >= 0 ? address.slice(hashIndex) : ''
  const withoutHash = hashIndex >= 0 ? address.slice(0, hashIndex) : address
  const qIndex = withoutHash.indexOf('?')
  if (qIndex < 0) return address
  const path = withoutHash.slice(0, qIndex)
  const params = new URLSearchParams(withoutHash.slice(qIndex + 1))
  const dropQ = params.has('q')
  const dropPrompt = params.has('prompt') && !isOidcPromptParam(path, params)
  if (!dropQ && !dropPrompt) return address
  if (dropQ) params.delete('q')
  if (dropPrompt) params.delete('prompt')
  const qs = params.toString()
  return `${path}${qs ? `?${qs}` : ''}${hash}`
}

/** Merge `prompt` into the persisted `@hanzo/dev` `dev-home` draft without clobbering other drafts. */
export function writeDevHomeDraft(prompt: string, storage: StorageLike): void {
  const trimmed = prompt.trim()
  if (!trimmed) return

  let baseState: Record<string, unknown> = {
    draftsByThreadKey: {},
    draftThreadsByThreadKey: {},
    logicalProjectDraftThreadKeyByLogicalProjectKey: {},
  }

  try {
    const raw = storage.getItem(COMPOSER_DRAFT_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { version?: unknown; state?: Record<string, unknown> }
      if (parsed && parsed.version === COMPOSER_DRAFT_STORAGE_VERSION && parsed.state && typeof parsed.state === 'object') {
        baseState = { ...baseState, ...parsed.state }
      }
    }
  } catch {
    // Fall back to fresh v9 container when stored JSON is corrupt.
  }

  const existingDrafts =
    baseState.draftsByThreadKey && typeof baseState.draftsByThreadKey === 'object'
      ? (baseState.draftsByThreadKey as Record<string, Record<string, unknown>>)
      : {}
  const existingHome =
    existingDrafts[HOME_DRAFT_KEY] && typeof existingDrafts[HOME_DRAFT_KEY] === 'object'
      ? existingDrafts[HOME_DRAFT_KEY]
      : {}

  const nextPayload = {
    version: COMPOSER_DRAFT_STORAGE_VERSION,
    state: {
      ...baseState,
      draftsByThreadKey: {
        ...existingDrafts,
        [HOME_DRAFT_KEY]: {
          ...existingHome,
          prompt: trimmed,
          attachments: Array.isArray(existingHome.attachments) ? existingHome.attachments : [],
        },
      },
      draftThreadsByThreadKey:
        baseState.draftThreadsByThreadKey && typeof baseState.draftThreadsByThreadKey === 'object'
          ? baseState.draftThreadsByThreadKey
          : {},
      logicalProjectDraftThreadKeyByLogicalProjectKey:
        baseState.logicalProjectDraftThreadKeyByLogicalProjectKey &&
        typeof baseState.logicalProjectDraftThreadKeyByLogicalProjectKey === 'object'
          ? baseState.logicalProjectDraftThreadKeyByLogicalProjectKey
          : {},
    },
  }

  try {
    storage.setItem(COMPOSER_DRAFT_STORAGE_KEY, JSON.stringify(nextPayload))
  } catch {
    // Ignore storage quota / private mode failures.
  }
}

/**
 * Seed both the signed-in DevHome composer draft (`localStorage`) and the guest
 * chat handoff (`sessionStorage`) from a URL or query string.
 */
export function seedPromptFromAddress(
  address: string,
  options?: {
    local?: StorageLike | null
    session?: StorageLike | null
  },
): { prompt: string; cleaned: string } | null {
  const prompt = extractUrlPrompt(address)
  if (!prompt) return null

  const local = options?.local !== undefined ? options.local : typeof localStorage !== 'undefined' ? localStorage : null
  const session = options?.session !== undefined ? options.session : typeof sessionStorage !== 'undefined' ? sessionStorage : null

  if (local) {
    writeDevHomeDraft(prompt, local)
  }
  if (session) {
    try {
      session.setItem('hz_prompt', prompt)
    } catch {
      // ignore storage errors
    }
  }

  return { prompt, cleaned: stripPromptParams(address) }
}

/**
 * Consume `?q=` / `?prompt=` from `window.location` on initial page load before
 * `@hanzo/dev` hydrates, and clean the URL via `history.replaceState`.
 */
export function seedPromptFromWindow(): string | null {
  if (typeof window === 'undefined') return null
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`
  const seeded = seedPromptFromAddress(current)
  if (!seeded) return null
  if (seeded.cleaned !== current) {
    try {
      window.history.replaceState(null, '', seeded.cleaned)
    } catch {
      // ignore history errors
    }
  }
  return seeded.prompt
}
