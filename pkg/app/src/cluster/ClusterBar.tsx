'use client'

import { Activity, RefreshCw, Server } from 'lucide-react'
import { XStack, Text } from '@hanzo/gui'
import { Button } from '@hanzo/ui'
import type { ModBarProps } from '@hanzo/mod'

export function ClusterBar(_props: ModBarProps) {
  return (
    <XStack items="center" gap="$2" px="$2" shrink={0}>
      <XStack
        items="center"
        gap="$1.5"
        px="$2.5"
        py="$1"
        rounded="$2"
        borderWidth={1}
        borderColor="$edge"
        bg="var(--card)"
      >
        <Server size={14} aria-hidden />
        <Text fontSize="$2" fontFamily="$mono" fontWeight="600" color="$ink">
          Cluster
        </Text>
      </XStack>

      <XStack
        items="center"
        gap="$1.5"
        px="$2"
        py="$1"
        rounded="$2"
        borderWidth={1}
        borderColor="rgba(34, 197, 94, 0.3)"
        bg="rgba(34, 197, 94, 0.1)"
      >
        <Activity size={12} color="#22c55e" aria-hidden />
        <Text fontSize="$1" fontFamily="$mono" color="#22c55e" fontWeight="500">
          4/4 online
        </Text>
      </XStack>

      <Button
        variant="ghost"
        size="icon"
        onClick={() => {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('hanzo:cluster-refresh'))
          }
        }}
        aria-label="Refresh Cluster"
      >
        <RefreshCw size={14} aria-hidden />
      </Button>
    </XStack>
  )
}
