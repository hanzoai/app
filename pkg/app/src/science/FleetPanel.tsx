import { useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { XStack, YStack } from '@hanzo/gui'
import { Text } from '@hanzo/ui'
import { Check, CircleAlert, ChevronDown, ChevronRight } from 'lucide-react'
import { olderThan, type Machine, type Problem } from './machines'
import { BACKEND_NAME, FOCUS, Stamp, Tag } from './queueparts'
import { length } from './when'

const gb = (bytes: number) => (bytes > 0 ? `${Math.round(bytes / 1024 ** 3)} GB` : '')

function problemText(p: Problem, m: Machine, newest: string, t: (s: string) => string): string {
  if (p === 'offline') return t('Offline: its worker has stopped reporting.')
  if (p === 'unlinked') return t('Not linked to the account, so it takes no work.')
  if (p === 'no-runner') return t('Does not run jobs.')
  return `${t('Daemon is older than the fleet’s newest')} (${m.version.replace(/^hanzod\//, '')} < ${newest.replace(/^hanzod\//, '')}).`
}

function Card({ m, now, newest, selected, onPick }: { m: Machine; now: number; newest: string; selected: boolean; onPick: () => void }) {
  const { t } = useI18n()
  const holder = m.gpuJobs[0]
  const heldFor = holder?.startedTime ? Date.parse(holder.startedTime) : NaN
  const lease = !m.leaseHeld
    ? t('GPU free')
    : holder
      ? `${t('GPU held by')} ${holder.activityId}${Number.isFinite(heldFor) ? ` ${t('for')} ${length(now - heldFor)}` : ''}`
      : t('GPU held, holder not reported')
  return (
    <YStack
      render="button"
      data-slot={`fleet-machine-${m.name}`}
      aria-pressed={selected}
      aria-label={`${m.name}: ${t('show its jobs')}`}
      onClick={onPick}
      gap="$2"
      p="$3"
      minW={0}
      items="stretch"
      rounded="$3"
      borderWidth={1}
      borderColor={selected ? '$ink' : '$edge'}
      bg={m.online ? '$panel' : '$sunken'}
      cursor="pointer"
      focusVisibleStyle={FOCUS}
    >
      <XStack items="center" justify="space-between" gap="$2">
        <XStack items="center" gap="$2" minW={0} flex={1}>
          <XStack width={8} height={8} rounded="$10" bg={m.online ? '$good' : '$bad'} shrink={0} aria-hidden />
          <Text text="left" fontSize="$3" fontWeight="600" color="$ink" fontFamily="$mono" numberOfLines={1}>
            {m.name}
          </Text>
          <Text text="left" fontSize="$1" color={m.online ? '$soft' : '$bad'} fontWeight="600">
            {m.online ? t('Online') : t('Offline')}
          </Text>
        </XStack>
        <Tag title={m.accelerator}>{BACKEND_NAME[m.backend.toUpperCase()] ?? m.backend}</Tag>
      </XStack>

      <YStack gap="$0.5">
        <Text text="left" fontSize="$2" color="$soft" numberOfLines={1}>
          {m.accelerator || t('No accelerator')}
        </Text>
        <Text text="left" fontSize="$1" color="$quiet" fontFamily="$mono">
          {gb(m.memoryBytes) ? `${gb(m.memoryBytes)} ${t('total')}` : t('Memory total not reported')}
          {' · '}
          {t('free: not reported')}
          {m.lastFreeGib !== null ? ` (${t('last refusal saw')} ${m.lastFreeGib} GB)` : ''}
        </Text>
        <Text text="left" fontSize="$1" color="$quiet" fontFamily="$mono">
          {m.version || t('Daemon version not reported')}
          {m.lastSeenMs !== null ? ' · ' : ''}
          <Stamp at={m.lastSeenMs} now={now} lead={`${t('seen')} `} />
        </Text>
      </YStack>

      <YStack gap="$1" pt="$1.5" borderTopWidth={1} borderColor="$edge">
        <XStack items="center" gap="$1.5">
          {m.accepting ? <Check size={14} aria-hidden /> : <CircleAlert size={14} aria-hidden />}
          <Text text="left" fontSize="$2" fontWeight="600" color={m.accepting ? '$ink' : '$bad'}>
            {m.accepting ? t('Taking jobs') : t('Not taking jobs')}
          </Text>
        </XStack>
        {m.problems.map((p) => (
          <Text text="left" key={p} fontSize="$1" color="$soft">
            {problemText(p, m, newest, t)}
          </Text>
        ))}
        <Text text="left" fontSize="$2" color="$ink" {...{ title: t('The cloud does not report lease holders; this is the GPU job running on the machine.') }}>
          {lease}
        </Text>
        <Text text="left" fontSize="$1" color="$quiet">
          {m.gpuJobs.length + m.cpuJobs.length} {t('running')}
          {m.cpuJobs.length > 0 ? ` (${m.cpuJobs.length} ${t('CPU-only')})` : ''} · {m.waiting} {t('waiting')}
        </Text>
      </YStack>
    </YStack>
  )
}

export function FleetPanel({
  machines,
  now,
  picked,
  onPick,
}: {
  machines: readonly Machine[]
  now: number
  picked: string
  onPick: (name: string) => void
}) {
  const { t } = useI18n()
  const [showOffline, setShowOffline] = useState(false)
  const online = machines.filter((m) => m.online)
  const offline = machines.filter((m) => !m.online)
  const newest = online.map((m) => m.version).reduce((a, b) => (a && !olderThan(a, b) ? a : b), '')
  const shown = showOffline ? machines : online
  const Chevron = showOffline ? ChevronDown : ChevronRight
  return (
    <YStack data-slot="fleet-strip" gap="$2" role="region" aria-label={t('Fleet')}>
      <XStack items="baseline" gap="$2" flexWrap="wrap">
        <Text fontSize="$4" fontWeight="600" color="$ink">{t('Fleet')}</Text>
        <Text fontSize="$1" color="$quiet">
          {online.length} {t('online')}
          {offline.length > 0 ? ` · ${offline.length} ${t('registered but not taking work')}` : ''}
        </Text>
      </XStack>
      {machines.length === 0 ? (
        <Text fontSize="$2" color="$quiet" data-slot="fleet-empty">{t('No machine has registered with the fleet.')}</Text>
      ) : (
        <XStack display="grid" gridTemplateColumns="repeat(auto-fill, minmax(min(100%, 260px), 1fr))" gap="$3">
          {shown.map((m) => (
            <Card key={m.key} m={m} now={now} newest={newest} selected={picked === m.name} onPick={() => onPick(m.name)} />
          ))}
        </XStack>
      )}
      {offline.length > 0 ? (
        <XStack
          render="button"
          self="flex-start"
          items="center"
          gap="$1"
          aria-expanded={showOffline}
          onClick={() => setShowOffline((v) => !v)}
          focusVisibleStyle={FOCUS}
          cursor="pointer"
        >
          <Chevron size={14} aria-hidden />
          <Text fontSize="$2" color="$soft">
            {showOffline ? t('Hide machines that are offline') : `${t('Show')} ${offline.length} ${t('offline machines')}`}
          </Text>
        </XStack>
      ) : null}
    </YStack>
  )
}
