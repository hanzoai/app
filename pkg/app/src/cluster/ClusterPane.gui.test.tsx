import { describe, expect, it } from 'vitest'
import { isMod } from '@hanzo/mod'
import { clusterMod } from './mod'

describe('Cluster App Mod GUI contract', () => {
  it('exports a valid Mod descriptor satisfying @hanzo/mod interface', () => {
    expect(isMod(clusterMod)).toBe(true)
    expect(clusterMod.id).toBe('cluster')
    expect(clusterMod.path).toBe('/cluster')
    expect(clusterMod.title).toBe('Cluster Status')
    expect(clusterMod.capabilities).toContain('mcp')
    expect(clusterMod.capabilities).toContain('web')
  })
})
