'use client'

import { useMemo, useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { Box, Button, Skeleton, Text, XStack, YStack } from '@hanzo/ui'
import { Activity, Bot, ExternalLink, RefreshCw, User } from 'lucide-react'
import { usePulseData, type ActivityEntry } from '../lib/pulse'
import { StateCard } from '../StateCard'

type ActivityFilter = 'all' | 'running' | 'needs_you' | 'completed' | 'failed'

function formatTime(ms: number, locale: string): string {
  if (!ms) return ''
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function statusText(status: ActivityEntry['status'], t: (k: string) => string): string {
  switch (status) {
    case 'running':
      return t('Working')
    case 'needs_you':
      return t('Needs you')
    case 'completed':
      return t('Completed')
    case 'failed':
      return t('Failed')
    case 'held':
      return t('Held')
  }
}

export interface ActivityPaneProps {
  onNavigate?: (href: string) => void
}

/**
 * Canonical `/activity` view (`What is happening?`):
 * Universal event and execution activity feed across sessions, approvals,
 * automations, tasks, and connected channels.
 */
export function ActivityPane({ onNavigate }: ActivityPaneProps = {}) {
  const { t, locale } = useI18n()
  const { signedIn, loading, error, activities, reload } = usePulseData()
  const [filter, setFilter] = useState<ActivityFilter>('all')

  const filtered = useMemo(
    () => (filter === 'all' ? activities : activities.filter((a) => a.status === filter)),
    [activities, filter],
  )

  const openHref = (href?: string) => {
    if (!href) return
    if (onNavigate) onNavigate(href)
    else if (typeof window !== 'undefined') window.location.assign(href)
  }

  const tabs: { id: ActivityFilter; label: string }[] = [
    { id: 'all', label: t('All') },
    { id: 'running', label: t('Working') },
    { id: 'needs_you', label: t('Needs you') },
    { id: 'completed', label: t('Completed') },
    { id: 'failed', label: t('Failed') },
  ]

  return (
    <YStack data-slot="activity-pane" flex={1} minH={0} width="100%" overflowY="auto" overflowX="hidden">
      <YStack width="100%" maxW={960} mx="auto" px="$4" py="$5" $max-sm={{ px: '$3', py: '$4' }} gap="$4">
        <XStack items="center" justify="space-between" gap="$3" flexWrap="wrap">
          <YStack gap="$1" minW={0}>
            <XStack items="center" gap="$2">
              <Activity size={18} color="var(--foreground)" aria-hidden />
              <Text render="h1" m={0} fontSize="$6" fontWeight="600" color="$ink">
                {t('Activity')}
              </Text>
            </XStack>
            <Text fontSize="$2" color="$soft">
              {t('What is happening?')}
            </Text>
          </YStack>
          <Button size="sm" variant="outline" aria-label={t('Refresh activity')} onPress={reload}>
            <XStack items="center" gap="$1.5">
              <RefreshCw size={13} aria-hidden />
              <Text fontSize="$2" color="inherit">
                {t('Refresh')}
              </Text>
            </XStack>
          </Button>
        </XStack>

        <XStack role="tablist" aria-label={t('Filter activity')} gap="$1.5" flexWrap="wrap">
          {tabs.map((tab) => {
            const active = filter === tab.id
            return (
              <Box
                key={tab.id}
                render={<button type="button" />}
                role="tab"
                aria-selected={active}
                data-slot={`activity-tab-${tab.id}`}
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
            title={t('Sign in to see live activity')}
            detail={t('Agent runs, approvals, task updates, and channel arrivals appear here once you sign in.')}
            dataSlot="activity-signed-out"
          />
        ) : loading && activities.length === 0 ? (
          <YStack role="status" aria-busy={true} aria-label={t('Loading activity')} gap="$2.5">
            {[0, 1, 2, 3].map((i) => (
              <XStack key={i} p="$3.5" rounded="$4" borderWidth={1} borderColor="$edge" bg="var(--surface-card)" gap="$3" items="center">
                <Skeleton layout="block" width={28} height={28} rounded="$10" shrink={0} />
                <YStack flex={1} gap="$1.5">
                  <Skeleton layout="block" width="52%" height={14} rounded="$2" />
                  <Skeleton layout="block" width="76%" height={11} rounded="$2" />
                </YStack>
              </XStack>
            ))}
          </YStack>
        ) : error && activities.length === 0 ? (
          <StateCard
            kind="error"
            title={t('Activity unavailable')}
            detail={error}
            action={
              <Button size="sm" variant="outline" onPress={reload}>
                {t('Retry')}
              </Button>
            }
            dataSlot="activity-error"
          />
        ) : filtered.length === 0 ? (
          <StateCard
            kind="empty"
            title={t('No activity yet')}
            detail={t('As agents run sessions, complete tasks, or request approvals, events stream here.')}
            dataSlot="activity-empty"
          />
        ) : (
          <YStack data-slot="activity-list" gap="$2">
            {filtered.map((item) => {
              const Icon = item.actorKind === 'human' ? User : Bot
              return (
                <XStack
                  key={item.id}
                  data-slot="activity-row"
                  items="center"
                  justify="space-between"
                  gap="$3"
                  p="$3.5"
                  rounded="$4"
                  borderWidth={1}
                  borderColor="$edge"
                  bg="var(--surface-card)"
                  flexWrap="wrap"
                >
                  <XStack items="center" gap="$3" flex={1} minW={220}>
                    <XStack
                      width={30}
                      height={30}
                      rounded="$10"
                      bg="$raised"
                      borderWidth={1}
                      borderColor="$edge"
                      items="center"
                      justify="center"
                      shrink={0}
                    >
                      <Icon size={14} color="var(--foreground)" aria-hidden />
                    </XStack>
                    <YStack flex={1} minW={0} gap="$0.5">
                      <Text fontSize="$3" fontWeight="600" color="$ink" numberOfLines={1}>
                        {item.title}
                      </Text>
                      <XStack items="center" gap="$2" flexWrap="wrap">
                        <Text fontSize="$2" color="$soft">
                          {item.actor}
                        </Text>
                        {item.detail ? (
                          <Text fontSize="$2" color="$soft" numberOfLines={1}>
                            {item.detail}
                          </Text>
                        ) : null}
                        {item.org ? (
                          <Text data-i18n-ltr fontSize="$1" color="$soft">
                            {item.org}
                          </Text>
                        ) : null}
                      </XStack>
                    </YStack>
                  </XStack>

                  <XStack items="center" gap="$2.5" shrink={0}>
                    <XStack px="$2" py="$0.5" rounded="$10" borderWidth={1} borderColor="$edge" bg="$panel">
                      <Text fontSize="$1" fontWeight="500" color="$ink">
                        {statusText(item.status, t)}
                      </Text>
                    </XStack>
                    {item.timestamp ? (
                      <Text fontSize="$1" color="$soft">
                        <bdi>{formatTime(item.timestamp, locale)}</bdi>
                      </Text>
                    ) : null}
                    {item.href ? (
                      <Button size="sm" variant="ghost" aria-label={t('Open {title}', { title: item.title })} onPress={() => openHref(item.href)}>
                        <ExternalLink size={13} aria-hidden />
                      </Button>
                    ) : null}
                  </XStack>
                </XStack>
              )
            })}
          </YStack>
        )}
      </YStack>
    </YStack>
  )
}

export default ActivityPane
