import { useI18n } from '@hanzo/i18n/react'
import { XStack, YStack } from '@hanzo/gui'
import { Text } from '@hanzo/ui'
import type { JobState, QueueRow } from './jobrows'
import { BACKEND_NAME, FOCUS, onKeys, Stamp, StateBadge, Tag } from './queueparts'
import { length, utc } from './when'

const COLUMNS = '104px minmax(0, 1.4fr) 88px 176px 84px 128px minmax(0, 2fr)'

export function stateLabels(t: (s: string) => string): Record<JobState, string> {
  return { waiting: t('Waiting'), running: t('Running'), completed: t('Completed'), failed: t('Failed'), cancelled: t('Cancelled'), unknown: t('Unknown') }
}

/** Priority class, memory and backend, as the job asked for them. */
function Request({ row }: { row: QueueRow }) {
  const { t } = useI18n()
  return (
    <XStack gap="$1" flexWrap="wrap" items="center">
      {row.klass ? <Tag {...{ title: `${t('Priority class')} ${row.klass}` }}>{row.klass.toUpperCase()}</Tag> : null}
      {row.memoryGb !== null ? <Tag {...{ title: t('Memory requested') }}>{`${row.memoryGb} GB`}</Tag> : null}
      <Tag {...{ title: row.cpuOnly ? t('CPU-only jobs start even when the GPU is held.') : t('Backend the job requires') }}>
        {row.cpuOnly ? t('CPU only') : row.backend ? (BACKEND_NAME[row.backend] ?? row.backend) : t('Any backend')}
      </Tag>
      {row.overridesIdleGate ? <Tag {...{ title: t('This GPU job asks to skip the machine’s idle check.') }}>{t('Ignores idle check')}</Tag> : null}
    </XStack>
  )
}

/** What matters about the job's moment: why it waits, what it is doing, how it ended. */
function Detail({ row, now }: { row: QueueRow; now: number }) {
  const { t } = useI18n()
  const next = row.notBeforeMs
  if (row.state === 'waiting') {
    return (
      <YStack gap="$0.5" minW={0}>
        <Text fontSize="$2" color="$ink" fontWeight="600">
          {row.deferCount > 0 ? `${t('Turned away')} ${row.deferCount} ${row.deferCount === 1 ? t('time') : t('times')}` : t('Not offered to a worker yet')}
        </Text>
        {row.reason ? (
          <Text fontSize="$1" color="$soft" {...{ title: row.reason.raw }}>
            {row.reason.sentence}
          </Text>
        ) : null}
        {next !== null && next > now ? <Stamp at={next} now={now} lead={`${t('Next offer')} `} /> : null}
      </YStack>
    )
  }
  if (row.state === 'running') {
    return (
      <YStack gap="$0.5">
        <Text fontSize="$2" color="$ink">{`${t('Running on')} ${row.target}`}</Text>
        <Stamp at={row.job.heartbeat ? Date.parse(row.job.heartbeat) : null} now={now} lead={`${t('Last heartbeat')} `} />
      </YStack>
    )
  }
  if (row.state === 'completed' || row.state === 'failed') {
    return (
      <YStack gap="$0.5" minW={0}>
        <Text fontSize="$2" fontWeight="600" color={row.state === 'failed' || (row.exitCode ?? 0) !== 0 ? '$bad' : '$ink'}>
          {row.exitCode !== null ? `${t('Exit code')} ${row.exitCode}` : t('No exit code recorded')}
          {row.durationMs !== null ? ` · ${length(row.durationMs)}` : ''}
        </Text>
        {row.failure ? (
          <Text fontSize="$1" color="$soft" {...{ title: row.failure.raw }}>
            {row.failure.sentence}
          </Text>
        ) : null}
      </YStack>
    )
  }
  return <Text fontSize="$2" color="$quiet">{row.state === 'cancelled' ? t('Cancelled before it finished') : t('State not recognised')}</Text>
}

function Age({ row, now }: { row: QueueRow; now: number }) {
  const { t } = useI18n()
  const at = row.state === 'waiting' || row.state === 'running' ? row.startedMs : row.closedMs
  if (row.sinceMs === null || at === null) return <Text fontSize="$1" color="$quiet">—</Text>
  const live = row.state === 'waiting' || row.state === 'running'
  return (
    <Text fontSize="$1" color="$soft" fontFamily="$mono" {...{ title: utc(at) }}>
      {live ? `${row.state === 'waiting' ? t('waiting') : t('running')} ${length(now - at)}` : <Stamp at={at} now={now} color="$soft" />}
    </Text>
  )
}

const submitter = (id: string) => (id ? id.slice(0, 8) : '—')

function Cells({ row, now, label }: { row: QueueRow; now: number; label: Record<JobState, string> }) {
  const { t } = useI18n()
  return (
    <>
      <XStack role="cell"><StateBadge state={row.state} label={label[row.state]} /></XStack>
      <YStack role="cell" minW={0} gap="$0.5">
        <Text fontSize="$2" fontWeight="600" color="$ink" numberOfLines={1}>{row.title}</Text>
        <Text fontSize="$1" color="$soft" numberOfLines={1}>{row.benchmark && row.study ? row.study : ''}</Text>
        <Text fontSize="$1" color="$quiet" fontFamily="$mono" numberOfLines={1}>{row.id}</Text>
      </YStack>
      <YStack role="cell" minW={0}>
        <Text fontSize="$2" color="$ink" fontFamily="$mono" numberOfLines={1} {...{ title: row.job.input?.target ? String(row.job.input.target) : undefined }}>{row.target}</Text>
        {!row.targetKnown ? <Text fontSize="$1" color="$quiet">{t('machine not in the fleet')}</Text> : null}
      </YStack>
      <XStack role="cell"><Request row={row} /></XStack>
      <XStack role="cell"><Text fontSize="$1" color="$soft" fontFamily="$mono" {...{ title: row.submitter }}>{submitter(row.submitter)}</Text></XStack>
      <XStack role="cell"><Age row={row} now={now} /></XStack>
      <YStack role="cell" minW={0}><Detail row={row} now={now} /></YStack>
    </>
  )
}

/** A wide table; below `narrow` width every row is a stacked card with labelled facts. */
export function QueueTable({
  rows,
  now,
  narrow,
  selected,
  onOpen,
}: {
  rows: readonly QueueRow[]
  now: number
  narrow: boolean
  selected: string | null
  onOpen: (id: string) => void
}) {
  const { t } = useI18n()
  const label = stateLabels(t)
  const heads = [t('State'), t('Job'), t('Machine'), t('Request'), t('Submitter'), t('Age'), t('Status')]
  if (narrow) {
    return (
      <YStack role="list" aria-label={t('Jobs')} gap="$3" display="grid" gridTemplateColumns="repeat(auto-fill, minmax(min(100%, 340px), 1fr))" data-slot="queue-cards">
        {rows.map((row) => (
          <YStack
            key={row.id}
            role="listitem"
            tabIndex={0}
            aria-label={`${row.title} ${row.id}, ${label[row.state]}`}
            aria-current={selected === row.id}
            data-slot={`queue-row-${row.id}`}
            onPress={() => onOpen(row.id)}
            {...onKeys(() => onOpen(row.id))}
            gap="$2"
            p="$3"
            rounded="$3"
            borderWidth={1}
            borderColor={selected === row.id ? '$ink' : '$edge'}
            bg="$panel"
            cursor="pointer"
            focusVisibleStyle={FOCUS}
          >
            <XStack items="center" justify="space-between" gap="$2">
              <StateBadge state={row.state} label={label[row.state]} />
              <Age row={row} now={now} />
            </XStack>
            <YStack gap="$0.5" minW={0}>
              <Text fontSize="$3" fontWeight="600" color="$ink">{row.title}</Text>
              <Text fontSize="$1" color="$quiet" fontFamily="$mono">{[row.id, row.study].filter(Boolean).join(' · ')}</Text>
            </YStack>
            <Detail row={row} now={now} />
            <XStack gap="$2" items="center" flexWrap="wrap">
              <Text fontSize="$1" color="$soft">{t('Machine')}</Text>
              <Text fontSize="$2" color="$ink" fontFamily="$mono">{row.target}</Text>
              <Text fontSize="$1" color="$soft">{t('Submitter')}</Text>
              <Text fontSize="$1" color="$ink" fontFamily="$mono" {...{ title: row.submitter }}>{submitter(row.submitter)}</Text>
            </XStack>
            <Request row={row} />
          </YStack>
        ))}
      </YStack>
    )
  }
  return (
    <YStack role="table" aria-label={t('Jobs')} aria-rowcount={rows.length + 1} data-slot="queue-table" rounded="$3" borderWidth={1} borderColor="$edge" overflow="hidden">
      <XStack role="row" display="grid" gridTemplateColumns={COLUMNS} gap="$3" px="$3" py="$2" bg="$sunken" borderBottomWidth={1} borderColor="$edge">
        {heads.map((h) => (
          <Text key={h} role="columnheader" fontSize="$1" fontWeight="600" color="$soft">{h}</Text>
        ))}
      </XStack>
      <YStack role="rowgroup">
        {rows.map((row, i) => (
          <XStack
            key={row.id}
            role="row"
            tabIndex={0}
            aria-selected={selected === row.id}
            data-slot={`queue-row-${row.id}`}
            display="grid"
            gridTemplateColumns={COLUMNS}
            gap="$3"
            px="$3"
            py="$2.5"
            items="flex-start"
            borderTopWidth={i === 0 ? 0 : 1}
            borderColor="$edge"
            bg={selected === row.id ? '$hover' : 'transparent'}
            hoverStyle={{ bg: '$hover' }}
            cursor="pointer"
            onPress={() => onOpen(row.id)}
            {...onKeys(() => onOpen(row.id))}
            focusVisibleStyle={FOCUS}
          >
            <Cells row={row} now={now} label={label} />
          </XStack>
        ))}
      </YStack>
    </YStack>
  )
}
