'use client'

import { useMemo, useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { Box, Button, Skeleton, Switch, Text, XStack, YStack } from '@hanzo/ui'
import { Bot, Calendar, CalendarClock, Play, Plus, RefreshCw, User } from 'lucide-react'
import { useScheduleRoutines } from '../lib/pulse'
import { flow } from '../lib/host'
import { Schedule } from '../Schedule'
import { StateCard } from '../StateCard'

type ScheduleFilter = 'all' | 'agent' | 'human'

function formatNext(iso: string | null, locale: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString(locale, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export interface SchedulePaneProps {
  onNavigate?: (href: string) => void
}

/**
 * Canonical `/schedule` view (`What is coming?`):
 * Human + agent scheduled routines backed by the platform's existing
 * `/v1/autopilot/routines` scheduler and `Schedule` creation dialog.
 */
export function SchedulePane({ onNavigate }: SchedulePaneProps = {}) {
  const { t, locale } = useI18n()
  const { signedIn, routines, loading, error, busyIds, toggle, runNow, reload } = useScheduleRoutines()
  const [filter, setFilter] = useState<ScheduleFilter>('all')
  const [creating, setCreating] = useState(false)

  const filtered = useMemo(
    () => (filter === 'all' ? routines : routines.filter((r) => r.ownerKind === filter)),
    [routines, filter],
  )

  const tabs: { id: ScheduleFilter; label: string }[] = [
    { id: 'all', label: t('All') },
    { id: 'agent', label: t('Agent routines') },
    { id: 'human', label: t('Human routines') },
  ]

  return (
    <YStack data-slot="schedule-pane" flex={1} minH={0} width="100%" overflowY="auto" overflowX="hidden">
      <YStack width="100%" maxW={960} mx="auto" px="$4" py="$5" $max-sm={{ px: '$3', py: '$4' }} gap="$4">
        <XStack items="center" justify="space-between" gap="$3" flexWrap="wrap">
          <YStack gap="$1" minW={0}>
            <XStack items="center" gap="$2">
              <CalendarClock size={18} color="var(--foreground)" aria-hidden />
              <Text render="h1" m={0} fontSize="$6" fontWeight="600" color="$ink">
                {t('Schedule')}
              </Text>
            </XStack>
            <Text fontSize="$2" color="$soft">
              {t('What is coming?')}
            </Text>
          </YStack>

          <XStack items="center" gap="$2" flexWrap="wrap">
            {signedIn ? (
              <Button size="sm" variant="primary" data-slot="schedule-new" onPress={() => setCreating(true)}>
                <XStack items="center" gap="$1.5">
                  <Plus size={13} aria-hidden />
                  <Text fontSize="$2" color="inherit">
                    {t('New routine')}
                  </Text>
                </XStack>
              </Button>
            ) : null}
            <Button size="sm" variant="outline" onPress={() => onNavigate?.(flow('scheduled'))}>
              {t('Flow schedules')}
            </Button>
            <Button size="sm" variant="outline" onPress={() => onNavigate?.('/cal')}>
              <XStack items="center" gap="$1.5">
                <Calendar size={13} aria-hidden />
                <Text fontSize="$2" color="inherit">
                  {t('Calendar')}
                </Text>
              </XStack>
            </Button>
            <Button size="sm" variant="outline" aria-label={t('Refresh schedule')} onPress={reload}>
              <RefreshCw size={13} aria-hidden />
            </Button>
          </XStack>
        </XStack>

        <XStack role="tablist" aria-label={t('Filter scheduled routines')} gap="$1.5" flexWrap="wrap">
          {tabs.map((tab) => {
            const active = filter === tab.id
            return (
              <Box
                key={tab.id}
                render={<button type="button" />}
                role="tab"
                aria-selected={active}
                data-slot={`schedule-tab-${tab.id}`}
                onClick={() => setFilter(tab.id)}
                px="$3"
                py="$1.5"
                minH={34}
                rounded="$10"
                borderWidth={1}
                borderColor={active ? 'var(--border-strong)' : '$edge'}
                bg={active ? '$raised' : 'transparent'}
                cursor="pointer"
                hoverStyle={{ bg: active ? '$raised' : '$hover' }}
                focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
              >
                <Text fontSize="$2" fontWeight={active ? '600' : '500'} color={active ? '$ink' : '$soft'}>
                  {tab.label}
                </Text>
              </Box>
            )
          })}
        </XStack>

        {!signedIn ? (
          <StateCard
            kind="empty"
            title={t('Sign in to manage scheduled routines')}
            detail={t('Recurring agent automations and upcoming schedules appear here once you sign in.')}
            dataSlot="schedule-signed-out"
          />
        ) : loading && routines.length === 0 ? (
          <YStack role="status" aria-busy={true} aria-label={t('Loading schedule')} gap="$2.5">
            {[0, 1, 2].map((i) => (
              <XStack key={i} p="$4" rounded="$4" borderWidth={1} borderColor="$edge" bg="var(--surface-card)" justify="space-between" items="center" gap="$3">
                <YStack flex={1} gap="$1.5">
                  <Skeleton layout="block" width="46%" height={15} rounded="$2" />
                  <Skeleton layout="block" width="68%" height={12} rounded="$2" />
                </YStack>
                <Skeleton layout="block" width={42} height={22} rounded="$10" />
              </XStack>
            ))}
          </YStack>
        ) : error && routines.length === 0 ? (
          <StateCard
            kind="error"
            title={t('Schedule unavailable')}
            detail={error}
            action={
              <Button size="sm" variant="outline" onPress={reload}>
                {t('Retry')}
              </Button>
            }
            dataSlot="schedule-error"
          />
        ) : filtered.length === 0 ? (
          <StateCard
            kind="empty"
            title={t('No scheduled routines yet')}
            detail={t('Create a recurring agent routine or check Flow schedules to automate regular work.')}
            action={
              <Button size="sm" variant="primary" onPress={() => setCreating(true)}>
                {t('New routine')}
              </Button>
            }
            dataSlot="schedule-empty"
          />
        ) : (
          <YStack data-slot="schedule-list" gap="$2.5">
            {filtered.map((routine) => {
              const Icon = routine.ownerKind === 'human' ? User : Bot
              const busy = busyIds.has(routine.id)
              return (
                <XStack
                  key={routine.id}
                  data-slot="schedule-row"
                  items="center"
                  justify="space-between"
                  gap="$3"
                  p="$4"
                  rounded="$4"
                  borderWidth={1}
                  borderColor="$edge"
                  bg="var(--surface-card)"
                  flexWrap="wrap"
                >
                  <YStack flex={1} minW={220} gap="$1">
                    <XStack items="center" gap="$2" flexWrap="wrap">
                      <Icon size={14} color="var(--foreground)" aria-hidden />
                      <Text fontSize="$3" fontWeight="600" color="$ink">
                        {routine.name}
                      </Text>
                      <XStack px="$2" py="$0.5" rounded="$10" borderWidth={1} borderColor="$edge" bg="$panel">
                        <Text fontSize="$1" color="$soft">
                          {routine.scheduleLabel}
                        </Text>
                      </XStack>
                    </XStack>
                    {routine.instructions ? (
                      <Text fontSize="$2" color="$soft" numberOfLines={2}>
                        {routine.instructions}
                      </Text>
                    ) : null}
                    <XStack items="center" gap="$3" flexWrap="wrap">
                      {routine.ownerName ? (
                        <Text fontSize="$1" color="$soft">
                          {routine.ownerName}
                        </Text>
                      ) : null}
                      {routine.nextRunAt ? (
                        <Text fontSize="$1" color="$soft">
                          {t('Next: {when}', { when: formatNext(routine.nextRunAt, locale) })}
                        </Text>
                      ) : null}
                    </XStack>
                  </YStack>

                  <XStack items="center" gap="$2.5" shrink={0}>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      aria-label={t('Run {name} now', { name: routine.name })}
                      onPress={() => void runNow(routine)}
                    >
                      <XStack items="center" gap="$1">
                        <Play size={12} aria-hidden />
                        <Text fontSize="$2" color="inherit">
                          {t('Run now')}
                        </Text>
                      </XStack>
                    </Button>
                    <Switch
                      checked={routine.enabled}
                      disabled={busy}
                      aria-label={t('Toggle {name}', { name: routine.name })}
                      onCheckedChange={() => void toggle(routine)}
                    />
                  </XStack>
                </XStack>
              )
            })}
          </YStack>
        )}
      </YStack>

      <Schedule
        open={creating}
        onOpenChange={(open) => {
          setCreating(open)
          if (!open) reload()
        }}
        prompt=""
        model=""
        models={[]}
      />
    </YStack>
  )
}

export default SchedulePane
