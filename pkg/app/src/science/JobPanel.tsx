import { useEffect, useRef, useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { XStack, YStack } from '@hanzo/gui'
import { Button, Spinner, Text } from '@hanzo/ui'
import { X } from 'lucide-react'
import { fetchAndVerifyArtifact } from './api'
import type { QueueRow } from './jobrows'
import { BACKEND_NAME, FOCUS, Stamp, StateBadge } from './queueparts'
import { stateLabels } from './QueueTable'
import { collapseCommand } from './reasons'
import { bytes, length, utc } from './when'

type Log = { phase: 'loading' } | { phase: 'ready'; text: string; verified: boolean } | { phase: 'missing' }

/** The log a finished job lists. A failed fetch says so and shows nothing. */
function useLog(row: QueueRow): Log | null {
  const sha = row.log?.sha256 ?? ''
  const [log, setLog] = useState<Log | null>(sha ? { phase: 'loading' } : null)
  useEffect(() => {
    if (!sha) return setLog(null)
    let live = true
    setLog({ phase: 'loading' })
    fetchAndVerifyArtifact(sha)
      .then((a) => live && setLog(a.previewText === null ? { phase: 'missing' } : { phase: 'ready', text: a.previewText, verified: a.verified }))
      .catch(() => live && setLog({ phase: 'missing' }))
    return () => {
      live = false
    }
  }, [sha])
  return log
}

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <YStack role="listitem" gap="$0.5" minW={0}>
      <Text fontSize="$1" color="$quiet">{name}</Text>
      {typeof children === 'string' ? <Text fontSize="$2" color="$ink" fontFamily="$mono">{children}</Text> : children}
    </YStack>
  )
}

export function JobPanel({
  row,
  now,
  onClose,
  onCancel,
  canceling,
}: {
  row: QueueRow
  now: number
  onClose: () => void
  onCancel?: (row: QueueRow) => void
  canceling: boolean
}) {
  const { t } = useI18n()
  const [full, setFull] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const head = useRef<HTMLElement | null>(null)
  const log = useLog(row)
  const input = row.job.input ?? {}
  const command = collapseCommand(typeof input.command === 'string' ? input.command : '')
  const label = stateLabels(t)
  const live = row.state === 'waiting' || row.state === 'running'

  useEffect(() => {
    head.current?.focus()
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [row.id, onClose])
  useEffect(() => {
    setFull(false)
    setConfirm(false)
  }, [row.id])

  const when = (name: string, at: number | null) => (at === null ? null : <Fact name={name}><XStack gap="$1.5" flexWrap="wrap"><Stamp at={at} now={now} color="$ink" /><Text fontSize="$1" color="$quiet" fontFamily="$mono">{utc(at)}</Text></XStack></Fact>)

  return (
    <YStack
      role="dialog"
      aria-label={`${t('Job')} ${row.id}`}
      data-slot="queue-job-panel"
      {...{ position: 'fixed' }}
      t={0}
      b={0}
      insetInlineEnd={0}
      width={460}
      maxW="100%"
      z={50}
      bg="$panel"
      borderLeftWidth={1}
      borderColor="$edge"
      overflow="scroll"
      p="$4"
      gap="$3"
    >
      <XStack items="flex-start" justify="space-between" gap="$2">
        <YStack gap="$1" minW={0} flex={1}>
          <StateBadge state={row.state} label={label[row.state]} />
          <Text ref={head as never} tabIndex={-1} fontSize="$5" fontWeight="600" color="$ink">{row.title}</Text>
          <Text fontSize="$1" color="$quiet" fontFamily="$mono">{row.id}</Text>
        </YStack>
        <Button size="sm" variant="ghost" aria-label={t('Close job details')} onPress={onClose}><X size={16} aria-hidden /></Button>
      </XStack>

      {row.failure || (row.state === 'failed' || (row.exitCode ?? 0) !== 0) ? (
        <YStack gap="$1" p="$3" rounded="$3" borderWidth={1} borderColor="$bad" bg="$sunken" data-slot="job-failure">
          <Text fontSize="$3" fontWeight="600" color="$bad">
            {row.exitCode !== null ? `${t('Exit code')} ${row.exitCode}` : t('No exit code recorded')}
          </Text>
          <Text fontSize="$2" color="$ink">{row.failure?.sentence ?? t('The job ended without a recorded cause.')}</Text>
          {row.failure ? <Text fontSize="$1" color="$quiet" fontFamily="$mono">{row.failure.raw}</Text> : null}
        </YStack>
      ) : null}

      {row.state === 'waiting' ? (
        <YStack gap="$1" p="$3" rounded="$3" borderWidth={1} borderColor="$edge" bg="$sunken">
          <Text fontSize="$2" fontWeight="600" color="$ink">
            {row.deferCount > 0 ? `${t('Turned away')} ${row.deferCount} ${row.deferCount === 1 ? t('time') : t('times')}` : t('Not offered to a worker yet')}
          </Text>
          {row.reason ? <Text fontSize="$2" color="$ink">{row.reason.sentence}</Text> : null}
          {row.reason ? <Text fontSize="$1" color="$quiet" fontFamily="$mono">{row.reason.raw}</Text> : null}
        </YStack>
      ) : null}

      <YStack role="list" gap="$2.5" aria-label={t('Job facts')}>
        <Fact name={t('Machine')}>{row.job.input?.target ? `${row.target} · ${String(row.job.input.target)}` : row.target}</Fact>
        <Fact name={t('Priority class')}>{row.klass ? row.klass.toUpperCase() : t('not reported')}</Fact>
        <Fact name={t('Memory requested')}>{row.memoryGb !== null ? `${row.memoryGb} GB` : t('not reported')}</Fact>
        <Fact name={t('Backend required')}>{row.cpuOnly ? t('CPU only: starts even when the GPU is held') : row.backend ? (BACKEND_NAME[row.backend] ?? row.backend) : t('Any')}</Fact>
        {row.overridesIdleGate ? <Fact name={t('Idle check')}>{t('Skipped: this GPU job asks to run while the machine is busy')}</Fact> : null}
        <Fact name={t('Submitter')}>{row.submitter || t('not reported')}</Fact>
        <Fact name={t('Benchmark')}>{row.benchmark || t('not reported')}</Fact>
        <Fact name={t('Study')}>{row.study || t('not reported')}</Fact>
        <Fact name={t('Type')}>{row.job.activityType}</Fact>
        <Fact name={t('Attempt')}>{row.job.maxAttempts ? `${row.job.attempt} ${t('of')} ${row.job.maxAttempts}` : String(row.job.attempt)}</Fact>
        {row.timeLimitMs !== null ? <Fact name={t('Time limit')}>{length(row.timeLimitMs)}</Fact> : null}
        {when(row.state === 'waiting' ? t('Submitted') : t('Started'), row.startedMs)}
        {when(t('Closed'), row.closedMs)}
        {row.durationMs !== null ? <Fact name={t('Duration')}>{length(row.durationMs)}</Fact> : null}
        {when(t('Next offer'), row.state === 'waiting' ? row.notBeforeMs : null)}
        {row.job.workerIdentity ? <Fact name={t('Worker')}>{row.job.workerIdentity}</Fact> : null}
        <Fact name={t('Run')}>{row.job.runId}</Fact>
      </YStack>

      <YStack gap="$1.5">
        <XStack items="center" justify="space-between" gap="$2">
          <Text fontSize="$2" fontWeight="600" color="$ink">{t('Command')}</Text>
          {command.folded ? (
            <Button size="sm" variant="ghost" aria-expanded={full} onPress={() => setFull((v) => !v)}>
              {full ? t('Collapse inline payload') : t('Show inline payload')}
            </Button>
          ) : null}
        </XStack>
        <YStack p="$2.5" rounded="$3" bg="$sunken" borderWidth={1} borderColor="$edge" maxH={220} overflow="scroll">
          <Text fontSize="$1" color="$ink" fontFamily="$mono">
            {command.full ? (full ? command.full : command.short) : t('No command recorded')}
          </Text>
        </YStack>
      </YStack>

      {row.log ? (
        <YStack gap="$1.5" data-slot="job-log">
          <Text fontSize="$2" fontWeight="600" color="$ink">{t('Log')}</Text>
          <Text fontSize="$1" color="$quiet" fontFamily="$mono">
            {row.log.path}
            {row.log.bytes !== null ? ` · ${bytes(row.log.bytes)}` : ''}
          </Text>
          {log?.phase === 'loading' ? (
            <XStack gap="$2" items="center"><Spinner size={14} /><Text fontSize="$2" color="$quiet">{t('Fetching the log…')}</Text></XStack>
          ) : log?.phase === 'ready' ? (
            <YStack p="$2.5" rounded="$3" bg="$sunken" borderWidth={1} borderColor="$edge" maxH={220} overflow="scroll">
              {!log.verified ? <Text fontSize="$1" color="$bad">{t('The log does not match its recorded hash.')}</Text> : null}
              <Text fontSize="$1" color="$ink" fontFamily="$mono">{log.text}</Text>
            </YStack>
          ) : (
            <Text fontSize="$2" color="$soft" data-slot="job-log-missing">{t('Log not available from the cloud yet.')}</Text>
          )}
        </YStack>
      ) : row.state === 'completed' || row.state === 'failed' ? (
        <Text fontSize="$2" color="$soft">{t('The result lists no log.')}</Text>
      ) : null}

      {live && onCancel ? (
        <XStack gap="$2" items="center" pt="$1">
          {confirm ? (
            <>
              <Button size="sm" variant="outline" disabled={canceling} onPress={() => onCancel(row)}>{canceling ? t('Cancelling…') : t('Yes, cancel this job')}</Button>
              <Button size="sm" variant="ghost" onPress={() => setConfirm(false)}>{t('Keep it')}</Button>
            </>
          ) : (
            <Button size="sm" variant="outline" focusVisibleStyle={FOCUS} onPress={() => setConfirm(true)}>{t('Cancel job')}</Button>
          )}
        </XStack>
      ) : null}
    </YStack>
  )
}
