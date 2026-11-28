/**
 * ON-DEMAND SAVED A2UI COMPONENT LIBRARY.
 *
 * Workspace-scoped (`localStorage`) registry of reusable Google A2UI 1.0
 * interactive surfaces that a person can save from Chat or Research, rename,
 * live-edit, load on demand into Preview, run against any conversation, or
 * export/import as JSON.
 *
 * Keyed under `hanzo:a2ui:library:<scope>` so `session.ts#own` automatically
 * clears a previous person's components when the browser signs in as someone
 * else. Safe in SSR, private browsing, quota-full, and corrupt-storage states.
 */

import { parseA2UI } from '@hanzo/ui/a2ui'
import { org as currentOrg } from './session'

export interface SavedA2UIComponent {
  id: string
  name: string
  surfaceId: string
  payload: string
  updatedAt: number
  sourceConversationId?: string
}

export interface SaveA2UIComponentInput {
  id?: string
  name?: string
  surfaceId?: string
  payload: string
  sourceConversationId?: string
}

export interface ImportA2UILibraryResult {
  imported: number
  skipped: number
  components: SavedA2UIComponent[]
}

const KEY_PREFIX = 'hanzo:a2ui:library:'
const MAX_COMPONENTS = 100
const MAX_PAYLOAD_CHARS = 512_000

const listeners = new Set<() => void>()
const snapshotCache = new Map<string, { raw: string | null; items: SavedA2UIComponent[] }>()
const EMPTY: SavedA2UIComponent[] = []

let storageBound = false
let idCounter = 0

function resolveScope(scope?: string | null): string {
  const explicit = typeof scope === 'string' ? scope.trim() : ''
  if (explicit) return explicit
  const active = currentOrg()
  return active && active.trim() ? active.trim() : 'personal'
}

export function a2uiLibraryStorageKey(scope?: string | null): string {
  return `${KEY_PREFIX}${resolveScope(scope)}`
}

function getStorage(): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function bindStorageListener(): void {
  if (storageBound || typeof window === 'undefined') return
  storageBound = true
  try {
    window.addEventListener('storage', (e) => {
      if (e.key === null || e.key.startsWith(KEY_PREFIX)) {
        snapshotCache.clear()
        announce()
      }
    })
  } catch {
    // Non-browser environment
  }
}

function announce(): void {
  for (const listener of listeners) {
    try {
      listener()
    } catch {
      // Isolate listener errors
    }
  }
}

/** Subscribe to saved component changes (local mutations and cross-tab updates). */
export function subscribeA2UILibrary(listener: () => void): () => void {
  bindStorageListener()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function mintId(): string {
  idCounter += 1
  return `a2ui_${Date.now().toString(36)}_${idCounter.toString(36)}`
}

/** Extract the first valid surfaceId from an A2UI payload, or a safe fallback. */
export function inferA2UISurfaceId(payload: string): string {
  try {
    const surfaces = parseA2UI(payload)
    const first = surfaces.find((s) => Boolean(s.surfaceId))
    if (first?.surfaceId) return first.surfaceId
  } catch {
    // Fall through to default
  }
  return 'surface'
}

/** Derive a concise human-readable title from an A2UI surface's root or first heading/text. */
export function inferA2UITitle(payload: string, fallback?: string): string {
  try {
    const surfaces = parseA2UI(payload)
    const first = surfaces.find((s) => Boolean(s.rootId && s.components[s.rootId])) ?? surfaces[0]
    if (first) {
      const root = first.rootId ? first.components[first.rootId] : undefined
      const rootTitle = readLiteralString(root?.props?.title)
      if (rootTitle) return rootTitle
      for (const node of Object.values(first.components)) {
        const title = readLiteralString(node.props?.title)
        if (title) return title
        if (node.type === 'Text') {
          const text = readLiteralString(node.props?.text)
          if (text) return text.slice(0, 64)
        }
      }
      if (first.surfaceId && first.surfaceId !== 'default') {
        return humanizeSurfaceId(first.surfaceId)
      }
    }
  } catch {
    // Fall through to fallback
  }
  return fallback?.trim() || 'Interactive Component'
}

function readLiteralString(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (value && typeof value === 'object') {
    const rec = value as Record<string, unknown>
    if (typeof rec.literalString === 'string') return rec.literalString.trim()
    if (typeof rec.literal === 'string') return rec.literal.trim()
  }
  return ''
}

function humanizeSurfaceId(surfaceId: string): string {
  const cleaned = surfaceId.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!cleaned) return 'Interactive Component'
  return cleaned.replace(/\b[a-z]/g, (ch) => ch.toUpperCase())
}

function normalizeEntry(raw: unknown): SavedA2UIComponent | null {
  if (!raw || typeof raw !== 'object') return null
  const rec = raw as Record<string, unknown>
  const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : ''
  const payload = typeof rec.payload === 'string' ? rec.payload.trim() : ''
  if (!id || !payload || payload.length > MAX_PAYLOAD_CHARS) return null
  const surfaceId =
    typeof rec.surfaceId === 'string' && rec.surfaceId.trim()
      ? rec.surfaceId.trim()
      : inferA2UISurfaceId(payload)
  const name =
    typeof rec.name === 'string' && rec.name.trim()
      ? rec.name.trim().slice(0, 120)
      : inferA2UITitle(payload)
  const updatedAt =
    typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt) && rec.updatedAt > 0
      ? rec.updatedAt
      : Date.now()
  const sourceConversationId =
    typeof rec.sourceConversationId === 'string' && rec.sourceConversationId.trim()
      ? rec.sourceConversationId.trim()
      : undefined
  return {
    id,
    name,
    surfaceId,
    payload,
    updatedAt,
    ...(sourceConversationId ? { sourceConversationId } : {}),
  }
}

function sortByNewest(items: SavedA2UIComponent[]): SavedA2UIComponent[] {
  return [...items].sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
}

function readRaw(key: string): { raw: string | null; items: SavedA2UIComponent[] } {
  const storage = getStorage()
  if (!storage) return { raw: null, items: EMPTY }
  let raw: string | null = null
  try {
    raw = storage.getItem(key)
  } catch {
    return { raw: null, items: EMPTY }
  }
  const cached = snapshotCache.get(key)
  if (cached && cached.raw === raw) return cached
  if (!raw) {
    const entry = { raw: null, items: EMPTY }
    snapshotCache.set(key, entry)
    return entry
  }
  try {
    const parsed = JSON.parse(raw) as unknown
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { components?: unknown }).components)
        ? (parsed as { components: unknown[] }).components
        : []
    const seen = new Set<string>()
    const normalized: SavedA2UIComponent[] = []
    for (const item of list) {
      const entry = normalizeEntry(item)
      if (!entry || seen.has(entry.id)) continue
      seen.add(entry.id)
      normalized.push(entry)
    }
    const items = sortByNewest(normalized).slice(0, MAX_COMPONENTS)
    const entry = { raw, items }
    snapshotCache.set(key, entry)
    return entry
  } catch {
    // Corrupt JSON never throws; return empty list cleanly.
    const entry = { raw, items: EMPTY }
    snapshotCache.set(key, entry)
    return entry
  }
}

function writeItems(key: string, items: SavedA2UIComponent[]): SavedA2UIComponent[] {
  const sorted = sortByNewest(items).slice(0, MAX_COMPONENTS)
  const serialized = JSON.stringify(sorted)
  const storage = getStorage()
  if (storage) {
    try {
      storage.setItem(key, serialized)
      snapshotCache.set(key, { raw: serialized, items: sorted })
    } catch {
      // Storage quota exceeded or private browsing — keep in-memory cache so UI stays responsive.
      snapshotCache.set(key, { raw: serialized, items: sorted })
    }
  } else {
    snapshotCache.set(key, { raw: serialized, items: sorted })
  }
  announce()
  return sorted
}

/** List all saved A2UI components for the active (or specified) workspace scope, newest first. */
export function listSavedA2UI(scope?: string | null): SavedA2UIComponent[] {
  return readRaw(a2uiLibraryStorageKey(scope)).items
}

/** Stable empty snapshot for SSR `useSyncExternalStore`. */
export function emptySavedA2UISnapshot(): SavedA2UIComponent[] {
  return EMPTY
}

/** Look up one saved A2UI component by id. */
export function getSavedA2UI(id: string, scope?: string | null): SavedA2UIComponent | null {
  if (!id) return null
  return listSavedA2UI(scope).find((c) => c.id === id) ?? null
}

/** Save a new A2UI component or update an existing one (by `id`). */
export function saveA2UIComponent(
  input: SaveA2UIComponentInput,
  scope?: string | null,
): SavedA2UIComponent {
  const payload = input.payload.trim()
  if (!payload) throw new Error('A2UI payload cannot be empty.')
  if (payload.length > MAX_PAYLOAD_CHARS) {
    throw new Error('A2UI payload exceeds maximum size.')
  }
  const key = a2uiLibraryStorageKey(scope)
  const existing = readRaw(key).items
  const id = input.id?.trim() || mintId()
  const prev = existing.find((c) => c.id === id)
  const surfaceId = input.surfaceId?.trim() || inferA2UISurfaceId(payload)
  const name = (input.name?.trim() || prev?.name || inferA2UITitle(payload)).slice(0, 120)
  const now = Date.now()
  const updatedAt = prev ? Math.max(now, prev.updatedAt + 1) : now
  const sourceConversationId = input.sourceConversationId?.trim() || prev?.sourceConversationId

  const saved: SavedA2UIComponent = {
    id,
    name,
    surfaceId,
    payload,
    updatedAt,
    ...(sourceConversationId ? { sourceConversationId } : {}),
  }

  const next = [saved, ...existing.filter((c) => c.id !== id)]
  writeItems(key, next)
  return saved
}

/** Rename a saved A2UI component in place. */
export function renameA2UIComponent(
  id: string,
  name: string,
  scope?: string | null,
): SavedA2UIComponent | null {
  const trimmed = name.trim().slice(0, 120)
  if (!id || !trimmed) return null
  const key = a2uiLibraryStorageKey(scope)
  const existing = readRaw(key).items
  const target = existing.find((c) => c.id === id)
  if (!target) return null
  const updated: SavedA2UIComponent = {
    ...target,
    name: trimmed,
    updatedAt: Math.max(Date.now(), target.updatedAt + 1),
  }
  writeItems(
    key,
    existing.map((c) => (c.id === id ? updated : c)),
  )
  return updated
}

/** Delete a saved A2UI component by id. Returns true if an entry was removed. */
export function deleteA2UIComponent(id: string, scope?: string | null): boolean {
  if (!id) return false
  const key = a2uiLibraryStorageKey(scope)
  const existing = readRaw(key).items
  const filtered = existing.filter((c) => c.id !== id)
  if (filtered.length === existing.length) return false
  writeItems(key, filtered)
  return true
}

/** Export the workspace's saved A2UI components as a portable JSON bundle. */
export function exportA2UILibrary(scope?: string | null): string {
  const components = listSavedA2UI(scope)
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      components,
    },
    null,
    2,
  )
}

/**
 * Import a JSON bundle (array of `SavedA2UIComponent` or `{ components: [...] }`)
 * into the active workspace, merging by id and ignoring malformed entries.
 */
export function importA2UILibrary(raw: string, scope?: string | null): ImportA2UILibraryResult {
  const key = a2uiLibraryStorageKey(scope)
  const existing = readRaw(key).items
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { imported: 0, skipped: 1, components: existing }
  }
  const candidates = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { components?: unknown }).components)
      ? (parsed as { components: unknown[] }).components
      : null
  if (!candidates) {
    return { imported: 0, skipped: 1, components: existing }
  }

  const byId = new Map<string, SavedA2UIComponent>(existing.map((c) => [c.id, c]))
  let imported = 0
  let skipped = 0

  for (const candidate of candidates) {
    const rec = candidate && typeof candidate === 'object' ? (candidate as Record<string, unknown>) : null
    const withId = rec && !rec.id && typeof rec.payload === 'string' ? { ...rec, id: mintId() } : candidate
    const normalized = normalizeEntry(withId)
    if (!normalized) {
      skipped += 1
      continue
    }
    // Verify the payload actually parses into at least one A2UI surface or valid JSON line.
    const surfaces = parseA2UI(normalized.payload)
    if (surfaces.length === 0) {
      skipped += 1
      continue
    }
    byId.set(normalized.id, normalized)
    imported += 1
  }

  const components = imported > 0 ? writeItems(key, Array.from(byId.values())) : existing
  return { imported, skipped, components }
}

/** Test helper to clear the in-memory snapshot cache between tests. */
export function resetA2UILibraryCache(): void {
  snapshotCache.clear()
}
