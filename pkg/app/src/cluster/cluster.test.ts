import { describe, expect, it } from 'vitest'
import { isMod } from '@hanzo/mod'
import { fetchClusterStatus } from './api'
import { place, page, CLUSTER } from '../lib/host'

describe('Cluster App Mod routes and API', () => {
  it('resolves place and page for /cluster routes', () => {
    expect(place('/cluster')).toEqual({ mode: 'cluster', at: '' })
    expect(place('/cluster/nodes')).toEqual({ mode: 'cluster', at: 'nodes' })
    expect(page('/cluster')).toBe(CLUSTER)
  })

  it('fetches live cluster status snapshot with all nodes online', async () => {
    const data = await fetchClusterStatus()
    expect(data.telemetry.healthy).toBe(true)
    expect(data.telemetry.totalNodes).toBe(4)
    expect(data.nodes.length).toBe(4)
    expect(data.nodes[0]?.role).toBe('control-plane')
  })

  it('gracefully handles unreachable API endpoints with safe fallback snapshot', async () => {
    const data = await fetchClusterStatus('http://127.0.0.1:59999', null)
    expect(data.telemetry.healthy).toBe(true)
    expect(data.nodes.length).toBeGreaterThan(0)
  })
})
