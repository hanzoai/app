import type { ComponentType } from 'react'

export type ModCapability = 'web' | 'mcp' | 'exec' | 'fs' | (string & {})

export interface ModPaneProps {
  mod: Mod
  path: string
  at: string
  onNavigate?: (address: string) => void
}

export interface ModBarProps {
  mod: Mod
  path: string
  at: string
  onNavigate?: (address: string) => void
}

export interface Mod {
  id: string
  title: string
  icon?: ComponentType<{ size?: number; 'aria-hidden'?: boolean }>
  path: string
  Pane: ComponentType<ModPaneProps>
  Bar?: ComponentType<ModBarProps>
  capabilities?: ModCapability[]
  description?: string
}

export function defineMod(descriptor: Mod): Mod {
  if (!descriptor.id || !descriptor.path || !descriptor.Pane) {
    throw new Error('Mod descriptor must provide id, path, and Pane component')
  }
  return {
    ...descriptor,
    path: normalizeModPath(descriptor.path),
  }
}

export function isMod(candidate: unknown): candidate is Mod {
  if (!candidate || typeof candidate !== 'object') return false
  const c = candidate as Record<string, unknown>
  return (
    typeof c.id === 'string' &&
    typeof c.path === 'string' &&
    (typeof c.Pane === 'function' || typeof c.Pane === 'object')
  )
}

const registry = new Map<string, Mod>()

export function normalizeModPath(path: string): string {
  const trimmed = path.trim().replace(/\/+$/, '')
  if (!trimmed) return '/'
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`
}

export function registerMod(mod: Mod): Mod {
  const normalized: Mod = {
    ...mod,
    path: normalizeModPath(mod.path),
  }
  registry.set(normalized.id, normalized)
  return normalized
}

export function unregisterMod(id: string): boolean {
  return registry.delete(id)
}

export function getMod(id: string): Mod | undefined {
  return registry.get(id)
}

export function listMods(extra?: readonly Mod[]): Mod[] {
  if (!extra || extra.length === 0) return Array.from(registry.values())
  const merged = new Map<string, Mod>(registry)
  for (const m of extra) {
    merged.set(m.id, { ...m, path: normalizeModPath(m.path) })
  }
  return Array.from(merged.values())
}

export function clearMods(): void {
  registry.clear()
}

export function matchModPath(
  pathname: string,
  extra?: readonly Mod[],
): { mod: Mod; at: string } | null {
  const clean = normalizeModPath(pathname.split(/[?#]/)[0] ?? '/')
  let best: { mod: Mod; at: string } | null = null
  for (const mod of listMods(extra)) {
    const base = normalizeModPath(mod.path)
    if (clean === base) {
      if (!best || base.length > normalizeModPath(best.mod.path).length) {
        best = { mod, at: '' }
      }
    } else if (clean.startsWith(`${base}/`)) {
      if (!best || base.length > normalizeModPath(best.mod.path).length) {
        best = { mod, at: clean.slice(base.length + 1) }
      }
    }
  }
  return best
}
