import { describe, expect, it } from 'vitest'
import { createModRegistry, defineAppMod, type AppMod } from './app'

const DummyPane = () => null

function sampleMod(overrides: Partial<AppMod> = {}): AppMod {
  return {
    id: 'cluster',
    name: 'Cluster Status',
    description: 'Local cluster and runtime telemetry viewer',
    version: '0.1.0',
    route: '/apps/cluster',
    routes: [
      { path: '/apps/cluster/nodes', label: 'Nodes', exact: true },
    ],
    siderail: {
      id: 'app-cluster',
      label: 'Cluster Status',
      href: '/apps/cluster',
      slot: 'rail-app-cluster',
    },
    Pane: DummyPane,
    ...overrides,
  }
}

describe('@hanzo/mod AppMod contract', () => {
  it('validates and freezes a well-formed AppMod', () => {
    const mod = defineAppMod(sampleMod({ route: '/apps/cluster/' }))
    expect(mod.id).toBe('cluster')
    expect(mod.route).toBe('/apps/cluster')
    expect(Object.isFrozen(mod)).toBe(true)
    expect(Object.isFrozen(mod.siderail)).toBe(true)
  })

  it('rejects invalid ids, routes, siderail entries, and missing Pane', () => {
    expect(() => defineAppMod(sampleMod({ id: 'Invalid_ID' }))).toThrow(/invalid mod id/i)
    expect(() => defineAppMod(sampleMod({ route: 'apps/cluster' }))).toThrow(/route must start/i)
    expect(() =>
      defineAppMod(sampleMod({ siderail: { id: 'x', label: 'X', href: 'relative' } })),
    ).toThrow(/siderail requires/i)
    expect(() => defineAppMod(sampleMod({ Pane: null as never }))).toThrow(/Pane must be/i)
  })

  it('registers, lists, matches routes, and unregisters mods', () => {
    const registry = createModRegistry([sampleMod()])
    expect(registry.list().map((m) => m.id)).toEqual(['cluster'])
    expect(registry.get('cluster')?.name).toBe('Cluster Status')

    expect(registry.matchRoute('/apps/cluster')?.mod.id).toBe('cluster')
    expect(registry.matchRoute('/apps/cluster/nodes?tab=gpu')?.mod.id).toBe('cluster')
    expect(registry.matchRoute('/apps/other')).toBeNull()

    expect(() => registry.register(sampleMod())).toThrow(/already registered/i)
    expect(registry.unregister('cluster')).toBe(true)
    expect(registry.unregister('cluster')).toBe(false)
    expect(registry.list()).toEqual([])
  })
})
