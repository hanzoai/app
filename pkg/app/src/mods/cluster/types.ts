import type { AppModStatus } from '@hanzo/mod'

export type NodeHealth = 'online' | 'degraded' | 'offline' | 'unknown'

export interface ClusterNode {
  id: string
  name: string
  health: NodeHealth
  backend?: string
  role?: string
  region?: string
  latencyMs?: number | null
  lastSeen?: string | null
}

export interface ClusterService {
  id: string
  name: string
  health: 'healthy' | 'degraded' | 'unhealthy' | 'unknown'
  detail?: string
}

export interface ClusterSnapshot {
  status: AppModStatus
  apiBase: string
  fetchedAt: string
  latencyMs: number | null
  nodes: ClusterNode[]
  services: ClusterService[]
  /** Primary error when the cluster status cannot be read. */
  error: string | null
  /** Non-fatal partial error when one endpoint succeeded and another failed. */
  partialError: string | null
}

export interface DiagnosticResult {
  ok: boolean
  summary: string | null
  error: string | null
  checkedAt: string
}
