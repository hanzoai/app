import { useEffect, useState } from 'react'
import { Button, Spinner, Text, YStack } from '@hanzo/ui'
import { useI18n } from '@hanzo/i18n/react'

/**
 * What a pane shows while its bundle loads: a spinner on the pane's own background, so a slow
 * or stalled chunk never leaves the workspace pitch black. Past `stallMs` it says so and offers
 * a reload.
 */
export function PaneLoading({
  label = 'Loading workspace…',
  compact = false,
  fullScreen = false,
  stallMs = 8000,
}: {
  label?: string
  compact?: boolean
  fullScreen?: boolean
  stallMs?: number
}) {
  const { t } = useI18n()
  const [stalled, setStalled] = useState(false)
  useEffect(() => {
    setStalled(false)
    if (!Number.isFinite(stallMs) || stallMs <= 0 || typeof window === 'undefined') return
    const timer = window.setTimeout(() => setStalled(true), stallMs)
    return () => window.clearTimeout(timer)
  }, [stallMs, label])
  return (
    <YStack
      data-slot="pane-loading"
      data-stalled={stalled ? 'true' : undefined}
      role="status"
      aria-label={t(label)}
      flex={1}
      width="100%"
      height={fullScreen ? '100dvh' : '100%'}
      minH={compact ? 64 : 200}
      items="center"
      justify="center"
      gap={compact ? '$2' : '$3'}
      bg="var(--background)"
      px="$4"
    >
      <Spinner size={compact ? 18 : 26} color="var(--foreground)" />
      {!compact ? <Text fontSize="$2" color="$soft">{t(label)}</Text> : null}
      {stalled && !compact ? (
        <YStack items="center" gap="$2" pt="$1">
          <Text fontSize="$2" color="$soft">{t('Taking longer than expected.')}</Text>
          <Button size="sm" variant="outline" onClick={() => window.location.reload()}>{t('Reload')}</Button>
        </YStack>
      ) : null}
    </YStack>
  )
}
