'use client'

import { defineAppMod } from '@hanzo/mod'
import { ClusterModPane } from './ClusterModPane'
import { ClusterTopBar } from './ClusterTopBar'

/**
 * Reference open-source App Mod built on `@hanzo/mod`, `@hanzo/iam/react`,
 * `@hanzo/ai/react`, and `@hanzo/ui`.
 *
 * Mounts at `/apps/cluster` inside `@hanzo/app`'s siderail and queries live
 * authenticated `/v1/platform/health` and `/v1/fleet/workers` telemetry.
 */
export const clusterStatusMod = defineAppMod({
  id: 'cluster',
  name: 'Cluster Status',
  description: 'Local cluster, fleet workers, and runtime health status',
  version: '0.1.0',
  route: '/apps/cluster',
  routes: [
    { path: '/apps/cluster', label: 'Overview', exact: true },
  ],
  siderail: {
    id: 'app-cluster',
    label: 'Cluster Status',
    href: '/apps/cluster',
    slot: 'rail-app-cluster',
  },
  TopBar: ClusterTopBar,
  Pane: ClusterModPane,
})

export { ClusterModPane, type ClusterModPaneProps } from './ClusterModPane'
export { ClusterTopBar, type ClusterTopBarProps } from './ClusterTopBar'
export { fetchClusterSnapshot, resolveClusterApiBase, runClusterDiagnostic } from './api'
export type { ClusterNode, ClusterService, ClusterSnapshot, DiagnosticResult, NodeHealth } from './types'
