/**
 * Zero-React pure state store adapters (`memory` and `browser`) and scripted
 * preview tour engine shared across all Hanzo standalone apps, `<AppPreview>`,
 * unit tests, and MCP tools (`@hanzo/app/app-state`).
 *
 * Licensed under Apache-2.0 OR MIT.
 */

export const DEFAULT_APP_STORAGE_PREFIX = 'hanzo.app99.v1.'

export type AppStoreListener = (key: string | null) => void

export interface AppStoreAdapter {
  readonly kind: 'memory' | 'browser'
  get<T>(key: string, fallback: T): T
  set<T>(key: string, value: T): void
  snapshot(): Record<string, unknown>
  restore(state: Record<string, unknown>): void
  reset(): void
  subscribe(listener: AppStoreListener): () => void
}

export interface TourCursorState {
  readonly target: string | null
  readonly clicking: boolean
  readonly caption?: string
}

export interface PreviewScriptStep {
  readonly id?: string
  readonly label?: string
  readonly caption?: string
  /** Optional `data-tour-target` or `data-slot` name for the animated preview cursor. */
  readonly target?: string | null
  /** Whether to show a click ripple on the target during this step. */
  readonly click?: boolean
  /** Hold duration in milliseconds before advancing (default: 1800). */
  readonly durationMs?: number
  /** Reset the store to its initial state before applying any patches. */
  readonly resetState?: boolean
  /** Replace the full store snapshot via `store.restore`. */
  readonly stateRestore?: Record<string, unknown>
  /** Key/value state writes applied via `store.set`. */
  readonly statePatch?: Record<string, unknown>
  /** Single key/value convenience shorthand (`store.set(setKey, setValue)`). */
  readonly setKey?: string
  readonly setValue?: unknown
  /** Optional local MCP tool metadata associated with this step. */
  readonly mcpTool?: string
  readonly mcpArgs?: Record<string, unknown>
}

function cloneValue<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value
  }
  try {
    if (typeof structuredClone === 'function') {
      return structuredClone(value)
    }
  } catch {
    // Fall through to JSON clone for non-structured-cloneable shapes.
  }
  try {
    return JSON.parse(JSON.stringify(value)) as T
  } catch {
    return value
  }
}

function cloneRecord(record: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!record) return {}
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(record)) {
    out[k] = cloneValue(v)
  }
  return out
}

/**
 * Sandboxed in-memory store for `<AppPreview>`, automated tests, and local MCP
 * tool execution. Never touches `window.localStorage`.
 */
export function createMemoryStore(initial?: Record<string, unknown>): AppStoreAdapter {
  const baseline = cloneRecord(initial)
  const map = new Map<string, unknown>(Object.entries(cloneRecord(baseline)))
  const listeners = new Set<AppStoreListener>()

  const notify = (key: string | null) => {
    for (const listener of listeners) {
      try {
        listener(key)
      } catch {
        // Isolate listener failures so remaining subscribers stay consistent.
      }
    }
  }

  return {
    kind: 'memory',
    get<T>(key: string, fallback: T): T {
      if (!map.has(key)) return fallback
      const value = map.get(key)
      return value === undefined ? fallback : cloneValue(value as T)
    },
    set<T>(key: string, value: T): void {
      map.set(key, cloneValue(value))
      notify(key)
    },
    snapshot(): Record<string, unknown> {
      const out: Record<string, unknown> = {}
      for (const [k, v] of map.entries()) {
        out[k] = cloneValue(v)
      }
      return out
    },
    restore(state: Record<string, unknown>): void {
      map.clear()
      for (const [k, v] of Object.entries(state)) {
        map.set(k, cloneValue(v))
      }
      notify(null)
    },
    reset(): void {
      map.clear()
      for (const [k, v] of Object.entries(baseline)) {
        map.set(k, cloneValue(v))
      }
      notify(null)
    },
    subscribe(listener: AppStoreListener): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

function getStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    if (typeof window.localStorage.getItem !== 'function') return null
    return window.localStorage
  } catch {
    return null
  }
}

/** Read a prefixed JSON key directly from browser `localStorage`. */
export function readStoredJson<T>(
  key: string,
  fallback: T,
  prefix = DEFAULT_APP_STORAGE_PREFIX,
): T {
  try {
    const storage = getStorage()
    if (!storage) return fallback
    const raw = storage.getItem(`${prefix}${key}`)
    if (raw === null || raw === '') return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

/** Write a prefixed JSON key directly to browser `localStorage`. */
export function writeStoredJson<T>(
  key: string,
  value: T,
  prefix = DEFAULT_APP_STORAGE_PREFIX,
): void {
  try {
    const storage = getStorage()
    if (!storage) return
    storage.setItem(`${prefix}${key}`, JSON.stringify(value))
  } catch {
    // Ignore quota or storage restriction errors.
  }
}

/**
 * Local-first browser `localStorage` adapter scoped by `prefix`.
 * Falls back gracefully in SSR or restricted storage environments.
 */
export function createBrowserStore(prefix = DEFAULT_APP_STORAGE_PREFIX): AppStoreAdapter {
  const listeners = new Set<AppStoreListener>()
  let storageBound = false

  const notify = (key: string | null) => {
    for (const listener of listeners) {
      try {
        listener(key)
      } catch {
        // Isolate subscriber errors.
      }
    }
  }

  const onStorageEvent = (event: StorageEvent) => {
    if (event.key === null) {
      notify(null)
      return
    }
    if (event.key.startsWith(prefix)) {
      notify(event.key.slice(prefix.length))
    }
  }

  const listPrefixedKeys = (storage: Storage): string[] => {
    const keys: string[] = []
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i)
      if (k !== null && k.startsWith(prefix)) {
        keys.push(k)
      }
    }
    return keys
  }

  return {
    kind: 'browser',
    get<T>(key: string, fallback: T): T {
      return readStoredJson<T>(key, fallback, prefix)
    },
    set<T>(key: string, value: T): void {
      writeStoredJson<T>(key, value, prefix)
      notify(key)
    },
    snapshot(): Record<string, unknown> {
      const storage = getStorage()
      if (!storage) return {}
      const out: Record<string, unknown> = {}
      for (const fullKey of listPrefixedKeys(storage)) {
        const shortKey = fullKey.slice(prefix.length)
        const raw = storage.getItem(fullKey)
        if (raw === null) continue
        try {
          out[shortKey] = JSON.parse(raw)
        } catch {
          out[shortKey] = raw
        }
      }
      return out
    },
    restore(state: Record<string, unknown>): void {
      const storage = getStorage()
      if (storage) {
        try {
          for (const fullKey of listPrefixedKeys(storage)) {
            storage.removeItem(fullKey)
          }
          for (const [k, v] of Object.entries(state)) {
            storage.setItem(`${prefix}${k}`, JSON.stringify(v))
          }
        } catch {
          // Ignore quota/security errors.
        }
      }
      notify(null)
    },
    reset(): void {
      const storage = getStorage()
      if (storage) {
        try {
          for (const fullKey of listPrefixedKeys(storage)) {
            storage.removeItem(fullKey)
          }
        } catch {
          // Ignore storage errors.
        }
      }
      notify(null)
    },
    subscribe(listener: AppStoreListener): () => void {
      listeners.add(listener)
      if (!storageBound && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('storage', onStorageEvent)
        storageBound = true
      }
      return () => {
        listeners.delete(listener)
        if (
          listeners.size === 0 &&
          storageBound &&
          typeof window !== 'undefined' &&
          typeof window.removeEventListener === 'function'
        ) {
          window.removeEventListener('storage', onStorageEvent)
          storageBound = false
        }
      }
    },
  }
}

let defaultBrowserStore: AppStoreAdapter | null = null

/** Shared default browser store used when `useLocalStore` runs outside `<AppStoreProvider>`. */
export function getDefaultBrowserStore(): AppStoreAdapter {
  if (!defaultBrowserStore) {
    defaultBrowserStore = createBrowserStore(DEFAULT_APP_STORAGE_PREFIX)
  }
  return defaultBrowserStore
}

/**
 * Build a default 4-step scripted preview tour for any Hanzo workspace app.
 */
export function createDefaultDemoScript(appName: string, hip?: string): PreviewScriptStep[] {
  const titleWithHip = hip ? `${appName} (${hip})` : appName
  return [
    {
      id: 'workspace-intro',
      label: 'Workspace',
      caption: `Open ${titleWithHip} workspace`,
      target: 'native-app-header',
      click: false,
      durationMs: 1800,
      statePatch: {
        '__preview.step': 0,
        '__preview.section': 'workspace',
      },
    },
    {
      id: 'sync-status',
      label: 'Local-First Sync',
      caption: `Local-first persistence with Hanzo Cloud sync`,
      target: 'native-app-sync-status',
      click: false,
      durationMs: 1800,
      statePatch: {
        '__preview.step': 1,
        '__preview.section': 'sync',
      },
    },
    {
      id: 'mcp-inspector',
      label: 'MCP & AI Bridge',
      caption: `Inspect ${appName} MCP tools & agent bridge`,
      target: 'native-app-mcp-toggle',
      click: true,
      durationMs: 2100,
      statePatch: {
        '__preview.step': 2,
        '__preview.section': 'mcp',
      },
    },
    {
      id: 'workspace-menu',
      label: 'Command Menu',
      caption: `Unified context & command menu for ${appName}`,
      target: 'native-app-menu-trigger',
      click: true,
      durationMs: 2100,
      statePatch: {
        '__preview.step': 3,
        '__preview.section': 'menu',
      },
    },
  ]
}

/**
 * Apply a single `PreviewScriptStep` deterministically to an `AppStoreAdapter`
 * and return the resulting `TourCursorState`.
 */
export function applyScriptStep(
  store: AppStoreAdapter,
  step: PreviewScriptStep,
): TourCursorState {
  if (step.resetState) {
    store.reset()
  }
  if (step.stateRestore) {
    store.restore(step.stateRestore)
  }
  if (step.statePatch) {
    for (const [k, v] of Object.entries(step.statePatch)) {
      store.set(k, v)
    }
  }
  if (step.setKey !== undefined) {
    store.set(step.setKey, step.setValue)
  }

  return {
    target: step.target ?? null,
    clicking: Boolean(step.click),
    caption: step.caption ?? step.label,
  }
}
