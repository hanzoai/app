import { Server } from 'lucide-react'
import { defineMod, type Mod } from '@hanzo/mod'
import { ClusterPane } from './ClusterPane'
import { ClusterBar } from './ClusterBar'

export const clusterMod: Mod = defineMod({
  id: 'cluster',
  title: 'Cluster Status',
  icon: Server,
  path: '/cluster',
  Pane: ClusterPane,
  Bar: ClusterBar,
  capabilities: ['web', 'mcp', 'exec'],
  description: 'Local Cluster & Runtime Status viewer App Mod',
})

export default clusterMod
