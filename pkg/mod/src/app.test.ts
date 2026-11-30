import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearMods,
  defineMod,
  getMod,
  isMod,
  listMods,
  matchModPath,
  normalizeModPath,
  registerMod,
  unregisterMod,
  type Mod,
} from './app'

const DummyPane = () => null
const DummyBar = () => null

const sampleMod: Mod = {
  id: 'cluster',
  title: 'Cluster Status',
  path: 'cluster/',
  Pane: DummyPane,
  Bar: DummyBar,
  capabilities: ['web', 'mcp'],
}

describe('@hanzo/mod app contract', () => {
  beforeEach(() => {
    clearMods()
  })

  it('normalizes mod paths consistently', () => {
    expect(normalizeModPath('cluster/')).toBe('/cluster')
    expect(normalizeModPath('/cluster/')).toBe('/cluster')
    expect(normalizeModPath('/')).toBe('/')
  })

  it('defines and validates mod descriptors', () => {
    const defined = defineMod(sampleMod)
    expect(defined.id).toBe('cluster')
    expect(defined.path).toBe('/cluster')
    expect(isMod(defined)).toBe(true)
    expect(isMod(null)).toBe(false)
    expect(isMod({})).toBe(false)
    expect(() => defineMod({ id: '', title: '', path: '', Pane: DummyPane })).toThrow()
  })

  it('registers, lists, gets, and unregisters mods', () => {
    const registered = registerMod(sampleMod)
    expect(registered.path).toBe('/cluster')
    expect(getMod('cluster')).toEqual(registered)
    expect(listMods()).toHaveLength(1)
    expect(unregisterMod('cluster')).toBe(true)
    expect(getMod('cluster')).toBeUndefined()
  })

  it('matches exact and nested mod routes', () => {
    registerMod(sampleMod)
    expect(matchModPath('/cluster')?.mod.id).toBe('cluster')
    expect(matchModPath('/cluster')?.at).toBe('')
    expect(matchModPath('/cluster/nodes/node-1')).toEqual({
      mod: expect.objectContaining({ id: 'cluster', path: '/cluster' }),
      at: 'nodes/node-1',
    })
    expect(matchModPath('/cluster-other')).toBeNull()
    expect(matchModPath('/chat')).toBeNull()
  })
})
