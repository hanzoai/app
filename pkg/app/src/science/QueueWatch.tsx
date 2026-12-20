import { useEffect, useState } from 'react'
import { nextExpiry } from './liveness'
import { useI18n } from '@hanzo/i18n/react'
import { XStack, YStack } from '@hanzo/gui'
import { Button, Text } from '@hanzo/ui'
import { FleetPanel } from './FleetPanel'
import { JobLanes } from './JobLanes'
import { queueSnapshot } from './queue'
import type { FleetWorker, WorkflowActivity, ScheduleRecord, ScienceTab } from './types'

export function QueueWatch({ jobs, workers, schedules, stale, refreshed, navigate }: {
  jobs: readonly WorkflowActivity[]
  workers: readonly FleetWorker[]
  schedules: readonly ScheduleRecord[]
  stale: boolean
  refreshed: number | null
  navigate: (tab: ScienceTab) => void
}) {
  const { t } = useI18n()
  const [clock, setClock] = useState(Date.now)
  const now = Math.max(clock, refreshed ?? 0, Date.now())
  const { next, enabled } = queueSnapshot(jobs, schedules, now)
  useEffect(() => {
    const at = nextExpiry(workers, jobs, now)
    if (at === null) return
    const timer = setTimeout(() => setClock(Date.now()), Math.min(2147483647, Math.max(0, at - Date.now())))
    return () => clearTimeout(timer)
  }, [workers, jobs, now])
  return (
    <YStack data-slot="science-queue-watch" gap="$3">
      <XStack flexWrap="wrap" gap="$2" items="center" justify="space-between">
        <XStack gap="$3" items="baseline" flexWrap="wrap">
          <Text color="$ink" fontWeight="600" fontSize="$4">{t('Jobs and hardware')}</Text>
          <Text color="$quiet" fontSize="$1" role="status">
            {stale ? t('Refresh failed. Queue and schedule data may be stale.') :
              refreshed ? t('Last checked') + ' ' + new Date(refreshed).toLocaleTimeString() : t('Waiting for queue data')}
          </Text>
        </XStack>
        <XStack gap="$2" flexWrap="wrap">
          <Button size="sm" variant="ghost" onPress={() => navigate('schedules')}>{t('Schedules')} · {refreshed ? enabled : '—'}</Button>
          <Button size="sm" onPress={() => navigate('machines')}>{t('Inspect jobs')}</Button>
        </XStack>
      </XStack>
      {refreshed ? (
        <>
          <JobLanes jobs={jobs} now={now} />
          <FleetPanel workers={workers} jobs={jobs} now={now} />
        </>
      ) : (
        <Text color="$quiet" fontSize="$2">{t('The queue has not answered yet.')}</Text>
      )}
      {next ? (
        <Text color="$quiet" fontSize="$1">
          {t('Next scheduled')} {new Date(next.nextActionTime!).toLocaleString()} · {next.scheduleId}
        </Text>
      ) : null}
    </YStack>
  )
}
