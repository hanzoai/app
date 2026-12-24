import type { ComponentType } from 'react'

/** A sub-route registered by an App Mod inside the host shell. */
export interface AppModRoute {
  /** Absolute or mod-relative path (must start with `/`). */
  path: string
  /** Short human-readable label for navigation or breadcrumbs. */
  label: string
  /** When true, only an exact pathname match activates this route. */
  exact?: boolean
}

/** Siderail entry metadata declared by an App Mod. */
export interface AppModSiderailEntry {
  /** Unique siderail item id (lowercase alphanumeric and hyphens). */
  id: string
  /** Display label shown in the siderail tooltip and menu. */
  label: string
  /** Route href navigated to when the siderail item is activated. */
  href: string
  /** Optional `data-slot` identifier for testing and theming. */
  slot?: string
}

/** Runtime context passed by the host (`@hanzo/app`) into a mounted App Mod. */
export interface AppModContext {
  /** Active organization id from `@hanzo/iam/react`, if selected. */
  orgId?: string
  /** Active organization display name, if selected. */
  orgName?: string
  /** Resolved gateway base URL (no trailing slash), e.g. from host `api()`. */
  apiBase: string
  /** Active IAM bearer token when signed in, or null/undefined when signed out. */
  accessToken?: string | null
  /** Current host pathname. */
  path: string
  /** Host router navigation callback. */
  navigate: (href: string) => void
}

/** Live health/connection status reported by an App Mod to its top bar. */
export type AppModStatus = 'idle' | 'loading' | 'connected' | 'degraded' | 'error' | 'unauthenticated'

/** Props passed to an App Mod's optional top bar controls component. */
export interface AppModTopBarProps {
  context: AppModContext
  status?: AppModStatus
  summary?: string
  onRefresh?: () => void
  refreshing?: boolean
}

/** Props passed to an App Mod's main pane component. */
export interface AppModPaneProps {
  context: AppModContext
}

/**
 * Contract for a mountable Hanzo App Mod (`@hanzo/mod`).
 *
 * An App Mod declares its identity, route(s), siderail entry, optional top bar
 * controls, and main React pane component so `@hanzo/app` can mount it cleanly
 * alongside first-party apps.
 */
export interface AppMod {
  /** Stable lowercase slug (e.g. `cluster`). Used for `/apps/<id>` mounting. */
  id: string
  /** Human-readable name displayed in the siderail and header. */
  name: string
  /** Short one-line summary of what the App Mod does. */
  description: string
  /** Semver version string. */
  version: string
  /** Canonical root route where the mod mounts (e.g. `/apps/cluster`). */
  route: string
  /** Optional sub-routes handled within the mod. */
  routes?: readonly AppModRoute[]
  /** Siderail registration metadata. */
  siderail: AppModSiderailEntry
  /** Optional top bar controls rendered above the mod pane. */
  TopBar?: ComponentType<AppModTopBarProps>
  /** Primary React component rendered when the mod's route is active. */
  Pane: ComponentType<AppModPaneProps>
}

const MOD_ID_RE = /^[a-z0-9][a-z0-9-]{0,62}$/

function normalizePath(path: string): string {
  const trimmed = path.trim()
  if (!trimmed) return ''
  const noQuery = trimmed.split(/[?#]/)[0] ?? ''
  return noQuery.length > 1 ? noQuery.replace(/\/+$/, '') : noQuery
}

/**
 * Validates and freezes an `AppMod` definition.
 * Throws an explicit `Error` when required fields or path invariants are invalid.
 */
export function defineAppMod(mod: AppMod): AppMod {
  if (!mod || typeof mod !== 'object') {
    throw new Error('defineAppMod: mod definition must be an object')
  }
  if (!MOD_ID_RE.test(mod.id)) {
    throw new Error(`defineAppMod: invalid mod id "${mod.id}" (must match ^[a-z0-9][a-z0-9-]{0,62}$)`)
  }
  if (!mod.name?.trim()) {
    throw new Error(`defineAppMod(${mod.id}): name is required`)
  }
  if (!mod.version?.trim()) {
    throw new Error(`defineAppMod(${mod.id}): version is required`)
  }
  if (!mod.route?.startsWith('/')) {
    throw new Error(`defineAppMod(${mod.id}): route must start with "/"`)
  }
  if (!mod.siderail?.id?.trim() || !mod.siderail?.label?.trim() || !mod.siderail?.href?.startsWith('/')) {
    throw new Error(`defineAppMod(${mod.id}): siderail requires id, label, and href starting with "/"`)
  }
  if (typeof mod.Pane !== 'function') {
    throw new Error(`defineAppMod(${mod.id}): Pane must be a React component function`)
  }
  if (mod.routes) {
    for (const r of mod.routes) {
      if (!r.path?.startsWith('/')) {
        throw new Error(`defineAppMod(${mod.id}): sub-route path "${r.path}" must start with "/"`)
      }
    }
  }
  return Object.freeze({
    ...mod,
    route: normalizePath(mod.route),
    siderail: Object.freeze({ ...mod.siderail }),
    ...(mod.routes ? { routes: Object.freeze(mod.routes.map((r) => Object.freeze({ ...r, path: normalizePath(r.path) }))) } : {}),
  })
}

export interface AppModMatch {
  mod: AppMod
  route: string
}

/** Registry managing mounted App Mods for a host shell. */
export interface AppModRegistry {
  register(mod: AppMod): AppMod
  unregister(id: string): boolean
  get(id: string): AppMod | undefined
  list(): readonly AppMod[]
  matchRoute(pathname: string): AppModMatch | null
}

/** Creates an isolated App Mod registry, optionally seeded with initial mods. */
export function createModRegistry(initial: readonly AppMod[] = []): AppModRegistry {
  const mods = new Map<string, AppMod>()

  const register = (mod: AppMod): AppMod => {
    const validated = defineAppMod(mod)
    if (mods.has(validated.id)) {
      throw new Error(`AppModRegistry: mod "${validated.id}" is already registered`)
    }
    mods.set(validated.id, validated)
    return validated
  }

  for (const mod of initial) register(mod)

  return {
    register,
    unregister(id: string): boolean {
      return mods.delete(id)
    },
    get(id: string): AppMod | undefined {
      return mods.get(id)
    },
    list(): readonly AppMod[] {
      return Array.from(mods.values())
    },
    matchRoute(pathname: string): AppModMatch | null {
      const target = normalizePath(pathname)
      if (!target) return null
      for (const mod of mods.values()) {
        if (target === mod.route || target.startsWith(`${mod.route}/`)) {
          return { mod, route: mod.route }
        }
        if (mod.routes) {
          for (const sub of mod.routes) {
            if (sub.exact ? target === sub.path : target === sub.path || target.startsWith(`${sub.path}/`)) {
              return { mod, route: sub.path }
            }
          }
        }
      }
      return null
    },
  }
}

/** Default shared App Mod registry for host applications. */
export const defaultModRegistry: AppModRegistry = createModRegistry()
