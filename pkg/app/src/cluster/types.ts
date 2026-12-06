export type NodeStatus = 'online' | 'degraded' | 'offline'
export type NodeRole = 'control-plane' | 'worker' | 'storage' | 'edge'

export interface ClusterNode {
  id: string
  name: string
  role: NodeRole
  status: NodeStatus
  cpuPercent: number
  memoryUsedMb: number
  memoryTotalMb: number
  pingMs: number
  version: string
  address: string
}

export interface ClusterTelemetry {
  clusterId: string
  clusterName: string
  region: string
  healthy: boolean
  totalNodes: number
  onlineNodes: number
  activeAgents: number
  avgLatencyMs: number
  memoryTotalGb: number
  memoryUsedGb: number
  cpuTotalCores: number
  cpuAllocatedCores: number
  requestRateRps: number
  errorRatePercent: number
  updatedAt: string
}
