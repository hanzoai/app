'use client'

import { useMemo } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { Button, Skeleton, Text, XStack, YStack } from '@hanzo/ui'
import { BookOpen, CheckCheck, RefreshCw } from 'lucide-react'
import { usePulseData } from '../lib/pulse'
import { INBOX } from '../lib/host'
import { InboxCardView } from './InboxCardView'
import { StateCard } from '../StateCard'

export interface BriefingPaneProps {
  onNavigate?: (href: string) => void
}

/**
 * Canonical `/briefing` view (`What should I know?`):
 * Batched `Read` cards, completed-work digests, and research summaries.
 *
 * Strictly separates read acknowledgement from approval gates — marking digests
 * read never approves any pending Decision card.
 */
export function BriefingPane({ onNavigate }: BriefingPaneProps = {}) {
  const { t } = useI18n()
  const { signedIn, loading, error, cards, counters, busyIds, cardErrors, act, reload } = usePulseData()

  const readCards = useMemo(() => cards.filter((c) => c.kind === 'read'), [cards])
  const unreadReads = useMemo(() => readCards.filter((c) => c.unread), [readCards])
  const reviewedReads = useMemo(() => readCards.filter((c) => !c.unread), [readCards])

  const markAllRead = async () => {
    for (const card of unreadReads) {
      await act(card, 'acknowledge')
    }
  }

  return (
    <YStack data-slot="briefing-pane" flex={1} minH={0} width="100%" overflowY="auto" overflowX="hidden">
      <YStack width="100%" maxW={960} mx="auto" px="$4" py="$5" $max-sm={{ px: '$3', py: '$4' }} gap="$4">
        <XStack items="center" justify="space-between" gap="$3" flexWrap="wrap">
          <YStack gap="$1" minW={0}>
            <XStack items="center" gap="$2">
              <BookOpen size={18} color="var(--foreground)" aria-hidden />
              <Text render="h1" m={0} fontSize="$6" fontWeight="600" color="$ink">
                {t('Briefing')}
              </Text>
            </XStack>
            <Text fontSize="$2" color="$soft">
              {t('What should I know?')}
            </Text>
          </YStack>

          <XStack items="center" gap="$2" flexWrap="wrap">
            {unreadReads.length > 0 ? (
              <Button size="sm" variant="outline" data-slot="briefing-mark-all-read" onPress={() => void markAllRead()}>
                <XStack items="center" gap="$1.5">
                  <CheckCheck size={13} aria-hidden />
                  <Text fontSize="$2" color="inherit">
                    {t('Mark all read')}
                  </Text>
                </XStack>
              </Button>
            ) : null}
            <Button size="sm" variant="outline" aria-label={t('Refresh briefing')} onPress={reload}>
              <XStack items="center" gap="$1.5">
                <RefreshCw size={13} aria-hidden />
                <Text fontSize="$2" color="inherit">
                  {t('Refresh')}
                </Text>
              </XStack>
            </Button>
          </XStack>
        </XStack>

        {counters.needsYou.status === 'ready' && counters.needsYou.count > 0 ? (
          <XStack
            data-slot="briefing-needs-you-banner"
            items="center"
            justify="space-between"
            gap="$3"
            p="$3.5"
            rounded="$4"
            borderWidth={1}
            borderColor="var(--border-strong)"
            bg="$panel"
            flexWrap="wrap"
          >
            <Text fontSize="$2" color="$ink">
              {t('{n} item(s) still require your decision or action in Inbox.', { n: counters.needsYou.count })}
            </Text>
            <Button size="sm" variant="primary" onPress={() => onNavigate?.(INBOX)}>
              {t('Review in Inbox')}
            </Button>
          </XStack>
        ) : null}

        {!signedIn ? (
          <StateCard
            kind="empty"
            title={t('Sign in to read your briefing')}
            detail={t('Batched Read cards, completed agent runs, and research digests appear here once signed in.')}
            dataSlot="briefing-signed-out"
          />
        ) : loading && readCards.length === 0 ? (
          <YStack role="status" aria-busy={true} aria-label={t('Loading briefing')} gap="$2.5">
            {[0, 1, 2].map((i) => (
              <YStack key={i} p="$4" rounded="$4" borderWidth={1} borderColor="$edge" bg="var(--surface-card)" gap="$2">
                <Skeleton layout="block" width={96} height={18} rounded="$10" />
                <Skeleton layout="block" width="60%" height={16} rounded="$2" />
                <Skeleton layout="block" width="84%" height={12} rounded="$2" />
              </YStack>
            ))}
          </YStack>
        ) : error && readCards.length === 0 ? (
          <StateCard
            kind="error"
            title={t('Briefing unavailable')}
            detail={error}
            action={
              <Button size="sm" variant="outline" onPress={reload}>
                {t('Retry')}
              </Button>
            }
            dataSlot="briefing-error"
          />
        ) : readCards.length === 0 ? (
          <StateCard
            kind="empty"
            title={t('All caught up')}
            detail={t('No new Read digests yet. Completed sessions, automations, and research briefs are batched here.')}
            dataSlot="briefing-empty"
          />
        ) : (
          <YStack gap="$4">
            {unreadReads.length > 0 ? (
              <YStack data-slot="briefing-unread" gap="$2.5">
                <Text fontSize="$2" fontWeight="600" color="$soft">
                  {t('Unread digests ({n})', { n: unreadReads.length })}
                </Text>
                {unreadReads.map((card) => (
                  <InboxCardView
                    key={card.id}
                    card={card}
                    busy={busyIds.has(card.id)}
                    error={cardErrors[card.id]}
                    onAction={act}
                    onNavigate={onNavigate}
                  />
                ))}
              </YStack>
            ) : null}

            {reviewedReads.length > 0 ? (
              <YStack data-slot="briefing-reviewed" gap="$2.5">
                <Text fontSize="$2" fontWeight="600" color="$soft">
                  {t('Reviewed ({n})', { n: reviewedReads.length })}
                </Text>
                {reviewedReads.map((card) => (
                  <InboxCardView
                    key={card.id}
                    card={card}
                    busy={busyIds.has(card.id)}
                    error={cardErrors[card.id]}
                    onAction={act}
                    onNavigate={onNavigate}
                  />
                ))}
              </YStack>
            ) : null}
          </YStack>
        )}
      </YStack>
    </YStack>
  )
}

export default BriefingPane
