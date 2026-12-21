'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { XStack, YStack } from '@hanzo/gui'
import { Button, Input, Spinner, Text } from '@hanzo/ui'
import { ShieldAlert } from 'lucide-react'
import { cancelWorkflowActivity } from './api'
import { Needs } from './Attention'
import { FleetPanel } from './FleetPanel'
import { JobPanel } from './JobPanel'
import { attentionList, buildRow, JOB_STATES, sortRows, type JobState, type QueueRow } from './jobrows'
import { buildMachines } from './machines'
import { FOCUS } from './queueparts'
import { QueueTable, stateLabels } from './QueueTable'
import type { DeviceRecord, FleetWorker, ScheduleRecord, ScienceTab, WorkflowActivity } from './types'

/** Below this container width the table becomes stacked cards. */
const NARROW = 820

export function QueueWatch({
  jobs,
  workers,
  devices,
  schedules,
  stale,
  refreshed,
  navigate,
  onRetry,
  onCancel,
  onActivityUpdated,
}: {
  jobs: readonly WorkflowActivity[]
  workers: readonly FleetWorker[]
  /** Machine ids and names; null when they could not be read. */
  devices: readonly DeviceRecord[] | null
  schedules: readonly ScheduleRecord[]
  stale: boolean
  refreshed: number | null
  navigate: (tab: ScienceTab) => void
  onRetry?: () => void
  onCancel?: (job: WorkflowActivity) => Promise<void> | void
  onActivityUpdated?: (act: WorkflowActivity) => void
}) {
  const { t } = useI18n()
  const [width, setWidth] = useState(0)
  const [state, setState] = useState<JobState | 'all'>('all')
  const [machine, setMachine] = useState('')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [canceling, setCanceling] = useState<ReadonlySet<string>>(() => new Set())
  const [overrides, setOverrides] = useState<ReadonlyMap<string, WorkflowActivity>>(() => new Map())
  const [cancelError, setCancelError] = useState<string | null>(null)

  useEffect(() => setOverrides(new Map()), [jobs])
  const merged = useMemo(() => (overrides.size === 0 ? jobs : jobs.map((j) => overrides.get(j.activityId) ?? j)), [jobs, overrides])

  const now = refreshed ?? 0
  const machines = useMemo(() => buildMachines(workers, devices, merged, now), [workers, devices, merged, now])
  const rows = useMemo(() => sortRows(merged.map((j) => buildRow(j, machines, now))), [merged, machines, now])
  const attention = useMemo(() => attentionList(rows), [rows])

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: rows.length }
    for (const s of JOB_STATES) c[s] = rows.filter((r) => r.state === s).length
    return c
  }, [rows])

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter((r) => {
      if (state !== 'all' && r.state !== state) return false
      if (machine && r.target !== machine) return false
      if (!needle) return true
      return [r.id, r.title, r.study, r.benchmark, r.target, r.submitter, r.reason?.raw ?? '', r.reason?.sentence ?? '', r.failure?.sentence ?? '']
        .join(' ')
        .toLowerCase()
        .includes(needle)
    })
  }, [rows, state, machine, query])

  const openRow: QueueRow | null = open ? (rows.find((r) => r.id === open) ?? null) : null
  const close = useCallback(() => {
    setOpen((id) => {
      if (id) setTimeout(() => document.querySelector<HTMLElement>(`[data-slot="queue-row-${id}"]`)?.focus(), 0)
      return null
    })
  }, [])

  const cancel = useCallback(
    async (row: QueueRow) => {
      const job = row.job
      setCancelError(null)
      setCanceling((p) => new Set(p).add(job.activityId))
      try {
        if (onCancel) await onCancel(job)
        else {
          const updated = await cancelWorkflowActivity(job.activityId, job.runId, 'Canceled from Science Queue')
          setOverrides((p) => new Map(p).set(updated.activityId, updated))
          onActivityUpdated?.(updated)
        }
      } catch (e) {
        setCancelError(e instanceof Error ? e.message : String(e))
      } finally {
        setCanceling((p) => {
          const n = new Set(p)
          n.delete(job.activityId)
          return n
        })
      }
    },
    [onCancel, onActivityUpdated],
  )

  const labels = stateLabels(t)
  const filtered = state !== 'all' || machine !== '' || query.trim() !== ''
  const clear = () => {
    setState('all')
    setMachine('')
    setQuery('')
  }

  return (
    <YStack data-slot="science-queue-watch" gap="$4" onLayout={(e: { nativeEvent: { layout: { width: number } } }) => setWidth(e.nativeEvent.layout.width)}>
      <XStack flexWrap="wrap" gap="$2" items="center" justify="space-between">
        <XStack gap="$3" items="baseline" flexWrap="wrap">
          <Text color="$ink" fontWeight="600" fontSize="$5">{t('Queue and fleet')}</Text>
          <Text color={stale ? '$bad' : '$quiet'} fontSize="$1" fontFamily="$mono" role="status">
            {stale
              ? refreshed
                ? t('Refresh failed. Showing the last answer.')
                : t('Refresh failed.')
              : refreshed
                ? `${t('Last checked')} ${new Date(refreshed).toUTCString().slice(17, 25)} UTC`
                : t('Reading the queue…')}
          </Text>
        </XStack>
        <Button size="sm" variant="ghost" onPress={() => navigate('schedules')}>{t('Schedules')} · {schedules.filter((s) => !s.paused).length}</Button>
      </XStack>

      {cancelError ? (
        <XStack p="$2.5" rounded="$3" bg="$sunken" borderWidth={1} borderColor="$bad" items="center" gap="$2" role="alert">
          <ShieldAlert size={14} aria-hidden />
          <Text fontSize="$2" color="$bad" flex={1} minW={0}>{cancelError}</Text>
        </XStack>
      ) : null}

      {refreshed === null ? (
        stale ? (
          <YStack gap="$2" p="$4" rounded="$3" borderWidth={1} borderColor="$bad" bg="$sunken" items="flex-start" role="alert" data-slot="queue-error">
            <Text fontSize="$3" fontWeight="600" color="$bad">{t('The queue could not be read.')}</Text>
            <Text fontSize="$2" color="$soft">{t('Nothing is shown rather than a guess. Check your connection and sign-in, then try again.')}</Text>
            {onRetry ? <Button size="sm" variant="outline" onPress={onRetry}>{t('Retry')}</Button> : null}
          </YStack>
        ) : (
          <XStack gap="$2" items="center" p="$4" data-slot="queue-loading" role="status">
            <Spinner size={16} />
            <Text fontSize="$2" color="$quiet">{t('Reading the queue and the fleet…')}</Text>
          </XStack>
        )
      ) : (
        <>
          <Needs items={attention} onOpen={setOpen} />
          {devices === null ? (
            <Text fontSize="$1" color="$quiet" data-slot="devices-missing">
              {t('Machine names could not be read, so jobs show their machine id and cannot be checked against its memory or backend.')}
            </Text>
          ) : null}
          <FleetPanel machines={machines} now={now} picked={machine} onPick={(name) => setMachine((cur) => (cur === name ? '' : name))} />

          <YStack gap="$2" role="region" aria-label={t('Queue')}>
            <XStack items="baseline" gap="$2" flexWrap="wrap">
              <Text fontSize="$4" fontWeight="600" color="$ink">{t('Queue')}</Text>
              <Text fontSize="$1" color="$quiet">
                {shown.length} {t('of')} {rows.length} {t('jobs')}
                {machine ? ` · ${t('on')} ${machine}` : ''}
              </Text>
            </XStack>
            <XStack gap="$2" flexWrap="wrap" items="center" justify="space-between">
              <XStack gap="$1.5" flexWrap="wrap" maxW="100%" role="group" aria-label={t('Filter by state')}>
                {(['all', ...JOB_STATES] as const).map((s) => (
                  <XStack
                    key={s}
                    render="button"
                    aria-pressed={state === s}
                    onClick={() => setState(s)}
                    px="$2.5"
                    py="$1"
                    gap="$1.5"
                    rounded="$10"
                    borderWidth={1}
                    borderColor={state === s ? '$ink' : '$edge'}
                    bg={state === s ? '$hover' : 'transparent'}
                    focusVisibleStyle={FOCUS}
                    cursor="pointer"
                  >
                    <Text fontSize="$2" fontWeight={state === s ? '600' : '400'} color="$ink">{s === 'all' ? t('All') : labels[s]}</Text>
                    <Text fontSize="$1" color="$quiet" fontFamily="$mono">{counts[s]}</Text>
                  </XStack>
                ))}
              </XStack>
              <YStack width={width > 0 && width < 520 ? '100%' : 280}>
                <Input aria-label={t('Search jobs')} placeholder={t('Search id, benchmark, study, machine, reason')} value={query} onChangeText={setQuery} />
              </YStack>
            </XStack>

            {rows.length === 0 ? (
              <Text fontSize="$2" color="$quiet" p="$4" data-slot="queue-empty">{t('The queue holds no jobs.')}</Text>
            ) : shown.length === 0 ? (
              <XStack gap="$2" items="center" p="$4" data-slot="queue-no-match">
                <Text fontSize="$2" color="$quiet">{t('No job matches this filter.')}</Text>
                <Button size="sm" variant="outline" onPress={clear}>{t('Clear filters')}</Button>
              </XStack>
            ) : (
              <QueueTable rows={shown} now={now} narrow={width > 0 && width < NARROW} selected={open} onOpen={setOpen} />
            )}
            {filtered && shown.length > 0 ? (
              <XStack><Button size="sm" variant="ghost" onPress={clear}>{t('Clear filters')}</Button></XStack>
            ) : null}
          </YStack>
        </>
      )}

      {openRow ? <JobPanel row={openRow} now={now} onClose={close} onCancel={(r) => void cancel(r)} canceling={canceling.has(openRow.id)} /> : null}
    </YStack>
  )
}
