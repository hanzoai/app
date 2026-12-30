'use client'

import { Activity, AlertTriangle, RefreshCw, Sparkles } from 'lucide-react'
import type { AppModTopBarProps } from '@hanzo/mod'
import { Button, Spinner, Text, XStack } from '@hanzo/ui'

export interface ClusterTopBarProps extends AppModTopBarProps {
  onlineNodes?: number
  totalNodes?: number
  latencyMs?: number | null
  diagnosing?: boolean
  onDiagnose?: () => void
}

function statusLabel(status: AppModTopBarProps['status']): string {
  switch (status) {
    case 'connected':
      return 'Connected'
    case 'degraded':
      return 'Degraded'
    case 'error':
      return 'Disconnected'
    case 'unauthenticated':
      return 'Sign in required'
    case 'loading':
      return 'Checking…'
    default:
      return 'Idle'
  }
}

export function ClusterTopBar({
  context,
  status = 'idle',
  summary,
  onlineNodes,
  totalNodes,
  latencyMs,
  onRefresh,
  refreshing = false,
  onDiagnose,
  diagnosing = false,
}: ClusterTopBarProps) {
  const hasLiveNodeCount =
    (status === 'connected' || status === 'degraded') &&
    typeof onlineNodes === 'number' &&
    typeof totalNodes === 'number'

  return (
    <XStack
      items="center"
      gap="$2"
      px="$3"
      height={44}
      shrink={0}
      borderBottomWidth={1}
      borderColor="$borderColor"
      data-slot="cluster-mod-topbar"
      data-status={status}
    >
      {status === 'error' || status === 'degraded' ? (
        <AlertTriangle size={15} aria-hidden />
      ) : (
        <Activity size={15} aria-hidden />
      )}
      <Text fontSize="$3" fontWeight="600" color="$color12">
        Cluster Status
      </Text>
      <Text fontSize="$2" color="$color11" data-slot="cluster-status-badge">
        {statusLabel(status)}
      </Text>
      {hasLiveNodeCount ? (
        <Text fontSize="$2" color="$color10" data-slot="cluster-node-count">
          {totalNodes === 0 ? '0 workers reported' : `${onlineNodes}/${totalNodes} online`}
        </Text>
      ) : summary ? (
        <Text fontSize="$2" color="$color10" numberOfLines={1}>
          {summary}
        </Text>
      ) : null}
      {typeof latencyMs === 'number' && (status === 'connected' || status === 'degraded') ? (
        <Text fontSize="$2" color="$color10" data-slot="cluster-latency">
          {latencyMs}ms
        </Text>
      ) : null}
      <XStack flex={1} />
      {context.orgName ? (
        <Text fontSize="$2" color="$color10" numberOfLines={1}>
          {context.orgName}
        </Text>
      ) : null}
      {onDiagnose ? (
        <Button
          size="sm"
          variant="ghost"
          rounded={999}
          disabled={diagnosing || refreshing || status === 'unauthenticated'}
          onPress={onDiagnose}
          data-slot="cluster-diagnose-btn"
        >
          {diagnosing ? <Spinner size={14} /> : <Sparkles size={14} aria-hidden />}
          <Text fontSize="$2">{diagnosing ? 'Diagnosing…' : 'AI Diagnose'}</Text>
        </Button>
      ) : null}
      {onRefresh ? (
        <Button
          size="sm"
          variant="ghost"
          rounded={999}
          disabled={refreshing}
          aria-label="Refresh cluster status"
          onPress={onRefresh}
          data-slot="cluster-refresh-btn"
        >
          {refreshing ? <Spinner size={14} /> : <RefreshCw size={14} aria-hidden />}
          <Text fontSize="$2">Refresh</Text>
        </Button>
      ) : null}
    </XStack>
  )
}
