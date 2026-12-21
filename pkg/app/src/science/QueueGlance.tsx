import { useMemo } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { XStack } from '@hanzo/gui'
import { Button, Text } from '@hanzo/ui'
import { attentionList, buildRow } from './jobrows'
import { buildMachines } from './machines'
import type { DeviceRecord, FleetWorker, ScienceTab, WorkflowActivity } from './types'

/** One line of the queue for the tabs that are not the queue: what waits, what runs, what needs a person. */
export function QueueGlance({
  jobs,
  workers,
  devices,
  refreshed,
  navigate,
}: {
  jobs: readonly WorkflowActivity[]
  workers: readonly FleetWorker[]
  devices: readonly DeviceRecord[] | null
  refreshed: number | null
  navigate: (tab: ScienceTab) => void
}) {
  const { t } = useI18n()
  const now = refreshed ?? 0
  const view = useMemo(() => {
    const machines = buildMachines(workers, devices, jobs, now)
    const rows = jobs.map((j) => buildRow(j, machines, now))
    return {
      waiting: rows.filter((r) => r.state === 'waiting').length,
      running: rows.filter((r) => r.state === 'running').length,
      attention: attentionList(rows).length,
      taking: machines.filter((m) => m.accepting).length,
      machines: machines.length,
    }
  }, [jobs, workers, devices, now])
  return (
    <XStack data-slot="queue-glance" gap="$3" items="center" justify="space-between" flexWrap="wrap" p="$3" rounded="$3" borderWidth={1} borderColor="$edge" bg="$panel">
      <Text fontSize="$2" color="$ink" role="status">
        {refreshed === null
          ? t('The queue has not answered yet.')
          : `${view.waiting} ${t('waiting')} · ${view.running} ${t('running')} · ${view.attention} ${t('need attention')} · ${view.taking} ${t('of')} ${view.machines} ${t('machines taking jobs')}`}
      </Text>
      <Button size="sm" variant="outline" onPress={() => navigate('queue')}>{t('Open queue and fleet')}</Button>
    </XStack>
  )
}
