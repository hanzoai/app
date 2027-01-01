'use client'

// The inbox: what arrived, on whichever network carried it.
//
// IT READS LIKE MAIL, because that is what it is. The list stands beside what is
// open rather than being replaced by it: picking a message used to swap the
// whole pane, so choosing the next one meant going back first, and the list —
// the thing that tells you which to read — was never on screen while you read.
// Two columns is how every mail client has answered this, and the reason is the
// same here.
//
// ONE READING, MANY TRANSPORTS. `transport` is measured by the server, so the
// mark beside each face is a fact about the message. Nothing here enumerates
// the networks; `network.tsx` names the ones it can draw and falls back for the
// rest, so a fifth transport appears the day the platform reports one.
//
// IT HOLDS WHAT OTHER NETWORKS CARRY IN, and only that. The channels this org
// talks in are places on this platform, read and answered on /home
// (`channels.ts`); an arrival is a thread you REPLY to on the transport it came
// in on, and `conversations.ts` keys the two apart so one selection slot never
// holds two id spaces.
//
// IT IS TWO-WAY. The platform publishes `POST /v1/social/transport/{transport}/send`
// (HIP-1066), and `@hanzo/ai`'s transports client has no send method, so the
// reply goes through `client.http` here; when the SDK gains one, this call site
// is the only thing that moves.
//
// A reply box that cannot reply is still worse than none, which is why this one
// is drawn only where there is a channel id to address.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { useInbox } from '@hanzo/ai/react'
import { ChannelHeader } from '@hanzo/ui/agents'
import { Composer } from '@hanzo/ui/chat'
import { Box, Skeleton, Text, XStack, YStack } from '@hanzo/ui'
import { useIam } from '@hanzo/iam/react'
import { ArrowLeft, Inbox as InboxIcon, Mail as MailIcon, MessageSquare, Plus, RefreshCw, User } from 'lucide-react'
import { useAi } from './lib/ai'
import { useOpen } from './open'
import { plainly } from './failure'
import { usePromptPlus } from './lib/promptPlus'
import { channelName, Network, of, speaker } from './network'
import {
  conversationOf,
  useConversations,
  type Conversation,
} from './conversations'
import { Directory } from './Directory'
import { StateCard } from './StateCard'
import { MAIL, type InboxFocus } from './lib/host'
import { INBOX_FILTERS, type InboxFilter } from './lib/inboxMail'
import { matchesInboxFilter, usePulseData, type InboxBucket, type InboxCardKind } from './lib/pulse'
import { InboxCardView } from './pulse/InboxCardView'

/** Unix SECONDS, which is what the platform sends. Milliseconds here read as 1970. */
const when = (seconds: number, locale: string): string =>
  new Date(seconds * 1000).toLocaleString(locale, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })

/** Today says the time; anything older says the day. A list scans on the part
 *  that differs, and for mail from this morning that is the clock. */
function stamp(seconds: number, locale: string): string {
  const then = new Date(seconds * 1000)
  const now = new Date()
  const sameDay =
    then.getFullYear() === now.getFullYear() &&
    then.getMonth() === now.getMonth() &&
    then.getDate() === now.getDate()
  return then.toLocaleString(
    locale,
    sameDay ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric' },
  )
}

/**
 * WHO WROTE, AND FROM WHERE — one mark.
 *
 * The face is a disc and the network is a square tucked into its corner,
 * because they answer two different questions and a reader should not have to
 * tell two circles apart. The disc draws neither picture nor initials: the
 * platform sends no likeness, and there is no name to reduce to letters — it
 * drew the head of the platform's id, which on Slack is the same letter for
 * everybody, so it told nobody apart while looking like somebody's initials.
 * A disc with nothing to say says '?', which is what it means.
 */
function senderInitial(raw?: string): string | null {
  const clean = (raw ?? '').trim().replace(/^[#@]+/, '')
  if (!clean) return null
  // Skip opaque transport IDs (e.g. Slack U0123ABC) so everyone doesn't share 'U'.
  if (/^[UWCDGB][A-Z0-9]{6,}$/.test(clean) || /^\d+$/.test(clean)) return null
  const first = clean.charAt(0)
  return /\p{L}/u.test(first) ? first.toUpperCase() : null
}

function Sender({ transport, name, size = 36 }: { transport: string; name?: string; size?: number }) {
  const initial = senderInitial(name)
  return (
    <YStack width={size} height={size} shrink={0} position="relative">
      <YStack
        width={size}
        height={size}
        rounded="$10"
        bg="var(--surface-card-emphasis)"
        borderWidth={1}
        borderColor="$edge"
        items="center"
        justify="center"
      >
        {initial ? (
          <Text fontSize={size >= 36 ? '$2' : '$1'} fontWeight="600" color="$aside">
            {initial}
          </Text>
        ) : (
          <User size={Math.round(size * 0.44)} color="var(--text-secondary)" aria-hidden />
        )}
      </YStack>
      <YStack position="absolute" b={-2} insetInlineEnd={-2}>
        <Network transport={transport} size={Math.round(size * 0.46)} />
      </YStack>
    </YStack>
  )
}

/** Where a network is connected. Opens My Channels modal. */
function Connect() {
  const { t } = useI18n()
  const [modalOpen, setModalOpen] = useState(false)
  return (
    <>
      <Box
        render="button"
        {...({ type: 'button' } as object)}
        onClick={() => setModalOpen(true)}
        px="$3"
        py="$2"
        rounded="$3"
        borderWidth={1}
        borderColor="var(--border-strong)"
        bg="transparent"
        transition="quickest"
        hoverStyle={{ bg: '$hover', borderColor: '$ink' }}
        focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
        $max-sm={{ minH: 44, display: 'flex', items: 'center' }}
        cursor="pointer"
      >
        <XStack items="center" gap="$1.5">
          <Plus size={13} color="var(--foreground)" aria-hidden />
          <Text fontSize="$2" fontWeight="500" color="$ink">
            {t('Connect an app')}
          </Text>
        </XStack>
      </Box>
      {/* THE ONE DIRECTORY, opened on its Channels tab: the same grid the rail's
          door reaches, reading the same registry. This used to open a modal of
          its own that marked a provider connected the moment it was pressed. */}
      <Directory open={modalOpen} onClose={() => setModalOpen(false)} tab="channels" />
    </>
  )
}

function Empty({ children, offer }: { children: string; offer?: boolean }) {
  const { t } = useI18n()
  return (
    <StateCard
      kind="empty"
      title={t('Inbox')}
      headingLevel="h1"
      detail={children}
      action={offer ? <Connect /> : undefined}
      dataSlot="inbox-state"
    />
  )
}

/** Calm monochrome layout-matched skeleton for the two-column inbox while messages load. */
function InboxSkeleton({ span = 320 }: { span?: number }) {
  const { t } = useI18n()
  return (
    <XStack
      role="status"
      aria-busy={true}
      aria-label={t('Loading messages')}
      flex={1}
      minH={0}
      minW={0}
      overflow="hidden"
    >
      <YStack
        flex={1}
        $md={{ width: span, flex: 0, shrink: 0, borderInlineEndWidth: 1 }}
        minW={0}
        minH={0}
        borderColor="$edge"
      >
        <XStack
          minH={48}
          shrink={0}
          items="center"
          justify="space-between"
          px="$3"
          py="$2"
          gap="$2"
          borderBottomWidth={1}
          borderColor="$edge"
        >
          <Text render="h1" fontSize="$3" fontWeight="600" color="$ink">
            {t('Inbox')}
          </Text>
          <Skeleton layout="block" width={104} height={28} rounded="$3" shrink={0} />
        </XStack>
        <YStack flex={1} minH={0} overflow="hidden">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <XStack key={i} gap="$3" items="center" p="$3" minH={62} borderBottomWidth={1} borderColor="$edge">
              <Skeleton layout="block" width={36} height={36} rounded="$10" shrink={0} />
              <YStack flex={1} minW={0} gap="$1.5">
                <XStack items="center" justify="space-between" gap="$2">
                  <Skeleton layout="block" width={i % 2 === 0 ? '48%' : '58%'} height={13} rounded="$2" />
                  <Skeleton layout="block" width={36} height={10} rounded="$2" shrink={0} />
                </XStack>
                <Skeleton layout="block" width={i % 2 === 0 ? '82%' : '70%'} height={11} rounded="$2" />
              </YStack>
            </XStack>
          ))}
        </YStack>
      </YStack>

      <YStack display="none" $md={{ display: 'flex' }} flex={1} minW={0} minH={0}>
        <XStack minH={48} shrink={0} items="center" justify="space-between" px="$4" borderBottomWidth={1} borderColor="$edge">
          <Skeleton layout="block" width={150} height={15} rounded="$2" />
          <Skeleton layout="block" width={68} height={12} rounded="$2" />
        </XStack>
        <YStack flex={1} minH={0} p="$4" gap="$4">
          {[0, 1, 2].map((i) => (
            <XStack key={i} gap="$3" items="flex-start">
              <Skeleton layout="block" width={32} height={32} rounded="$10" shrink={0} />
              <YStack flex={1} minW={0} gap="$1.5">
                <XStack gap="$2" items="center">
                  <Skeleton layout="block" width={110} height={13} rounded="$2" />
                  <Skeleton layout="block" width={54} height={10} rounded="$2" />
                </XStack>
                <Skeleton layout="block" width={i === 1 ? '72%' : '86%'} height={12} rounded="$2" />
                <Skeleton layout="block" width={i === 1 ? '44%' : '58%'} height={12} rounded="$2" />
              </YStack>
            </XStack>
          ))}
        </YStack>
      </YStack>
    </XStack>
  )
}

/** The list, which stays on screen while you read down it. */
function Arrivals({
  conversations,
  open,
  onPick,
}: {
  conversations: Conversation[]
  open: string | null
  onPick: (key: string) => void
}) {
  const { t, locale } = useI18n()
  return (
    <YStack flex={1} minH={0} minW={0}>
      <XStack
        minH={48}
        shrink={0}
        items="center"
        justify="space-between"
        flexWrap="wrap"
        px="$3"
        py="$2"
        gap="$2"
        borderBottomWidth={1}
        borderColor="$edge"
      >
        <Text flex={1} minW={0} fontSize="$3" fontWeight="600" color="$ink" numberOfLines={1}>
          {t('Inbox')}
        </Text>
        <Connect />
      </XStack>

      <YStack flex={1} minH={0} overflowY="auto" overflowX="hidden">
        {/* ALREADY SORTED, by the one function that holds both sources — a
            second sort here would be a second answer to "which is newest", and
            the two would disagree the moment one of them learned about a unit. */}
        {conversations.map((one) => (
          <Box
            key={one.key}
            render="button"
            {...({ type: 'button' } as object)}
            onClick={() => onPick(one.key)}
            aria-current={one.key === open}
            display="block"
            width="100%"
            minH={60}
            $max-sm={{ minH: 64 }}
            cursor="pointer"
            borderWidth={0}
            borderBottomWidth={1}
            borderColor="$edge"
            bg={one.key === open ? '$raised' : 'transparent'}
            transition="quickest"
            hoverStyle={{ bg: one.key === open ? '$raised' : '$hover' }}
            focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)', outlineOffset: -2 }}
          >
            <XStack gap="$3" items="center" p="$3">
              <Sender transport={one.transport} name={one.title} />
              {/* A gui Stack has no textAlign, and a `<button>` centres its text:
                  `alignItems` sets the lines at the start, and the title, which is
                  as wide as the row, says `start` itself. */}
              <YStack flex={1} minW={0} gap="$1" items="flex-start">
                <XStack width="100%" items="baseline" gap="$2">
                  <Text fontSize="$3" fontWeight="600" color="$ink" numberOfLines={1} flex={1} text="start">
                    {one.title}
                  </Text>
                  {/* A channel nobody has spoken in has no time to show, and 1970
                      is not a time. Silence is the honest answer. */}
                  {one.lastAt ? (
                    <Text fontSize="$1" color="$soft">
                      <bdi>{stamp(one.lastAt / 1000, locale)}</bdi>
                    </Text>
                  ) : null}
                </XStack>
                {/* The last thing said, on one line. A preview that wraps is a
                    transcript, and the list stops being scannable. */}
                {one.preview ? (
                  <Text fontSize="$2" color="$soft" numberOfLines={1}>
                    {one.preview}
                  </Text>
                ) : null}
              </YStack>
            </XStack>
          </Box>
        ))}
      </YStack>
    </YStack>
  )
}

/** What is open, beside the list rather than instead of it. */
function Reading({
  channel,
  reload,
  onBack,
}: {
  channel: ReturnType<typeof useInbox>['channels'][number]
  reload: () => void
  onBack?: () => void
}) {
  const { t, locale } = useI18n()
  const { client } = useAi()
  const [draft, setDraft] = useState('')
  const { plus, carried, composeText, clearCarried, hasCarried } = usePromptPlus(setDraft)
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)

  /**
   * Say it back, on the transport it arrived on.
   *
   * IDENTITY IS NOT A FIELD: the transport is the path segment and the sender is
   * the caller's validated org, and the route refuses a body carrying `sender`
   * or `account` with a 400 rather than dropping it quietly. So the body is the
   * channel and the words, and nothing else.
   *
   * The channel's own refusals are the reader's situation and are shown as the
   * platform words them — a channel this org has not bound is 403, and one whose
   * route the bot has never learned is 409, which means somebody has to message
   * it there first. `plainly` keeps those and answers for the estate's own.
   *
   * The list is re-read rather than appended to: what the transport accepted is
   * what it assigned an id and a landing second to, and inventing a local row
   * would put a message on screen that may not have gone.
   */
  const send = useCallback(async () => {
    const text = composeText(draft)
    if (!client || !text || sending || !channel.channelId) return
    setSending(true)
    setFailed(null)
    try {
      await client.http.json({
        method: 'POST',
        path: `/v1/social/transport/${encodeURIComponent(channel.transport)}/send`,
        body: { channel: { id: channel.channelId }, text },
      })
      setDraft('')
      clearCarried()
      reload()
    } catch (e) {
      setFailed(plainly(e, t('this conversation'), t))
    } finally {
      setSending(false)
    }
  }, [client, draft, composeText, clearCarried, sending, channel.transport, channel.channelId, reload, t])

  return (
    <YStack flex={1} minH={0} minW={0}>
      {/* A channel is named by its own address, not by whoever spoke in it last.
          One person is the handle we hold for them; several is the network's
          id for the channel, which useInbox already groups on and which is the
          only thing that tells two channels on one network apart. */}
      <XStack items="center" borderBottomWidth={1} borderColor="$edge" minW={0}>
        {onBack ? (
          <XStack
            render="button"
            {...({ type: 'button' } as object)}
            aria-label={t('Back to inbox')}
            onClick={onBack}
            display="flex"
            $md={{ display: 'none' }}
            minW={44}
            minH={44}
            ml="$1.5"
            rounded="$3"
            items="center"
            justify="center"
            cursor="pointer"
            hoverStyle={{ bg: '$hover' }}
            focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
          >
            <ArrowLeft size={16} color="var(--foreground)" aria-hidden />
          </XStack>
        ) : null}
        <YStack flex={1} minW={0}>
          <ChannelHeader name={channelName(channel)}>
            <XStack items="center" gap="$1.5">
              <Network transport={channel.transport} size={14} />
              <Text fontSize="$2" color="$soft">
                {of(channel.transport).name}
              </Text>
            </XStack>
          </ChannelHeader>
        </YStack>
      </XStack>

      <YStack flex={1} minH={0} overflowY="auto" overflowX="hidden" p="$4" $max-sm={{ p: '$3' }} gap="$3">
        {/* Oldest first, so a conversation reads down the way it happened. The
            page arrives newest-first because that is how a cursor pages. */}
        {[...channel.messages]
          .sort((a, b) => a.createdAt - b.createdAt)
          .map((message) => (
            <XStack key={message.id} gap="$3" items="flex-start" minW={0}>
              <Sender transport={channel.transport} name={speaker(channel.transport, message.sender)} size={32} />
              <YStack flex={1} minW={0} gap="$1">
                <XStack gap="$2" items="baseline" flexWrap="wrap">
                  <Text fontSize="$3" fontWeight="500" color="$ink">
                    {speaker(channel.transport, message.sender)}
                  </Text>
                  <Text fontSize="$1" color="$soft">
                    <bdi>{when(message.createdAt, locale)}</bdi>
                  </Text>
                </XStack>
                <Text fontSize="$3" color="$ink" lineHeight="$4">
                  {message.text}
                </Text>
              </YStack>
            </XStack>
          ))}
      </YStack>

      <YStack p="$3" $max-sm={{ p: '$2.5' }} gap="$2" borderTopWidth={1} borderColor="$edge" minW={0}>
        {/* NO CHANNEL ID, NO REPLY. The send route addresses a channel and refuses a
            body without one, so a composer here would take what somebody typed
            and drop it — which is the thing this pane refused to do while there
            was no route at all. */}
        {channel.channelId ? (
          <>
            <Composer
              value={draft}
              onChange={setDraft}
              onSend={() => void send()}
              ready={Boolean(draft.trim()) || hasCarried}
              plus={plus}
              carried={carried}
              busy={sending}
              placeholder={t('Reply on {network}', { network: of(channel.transport).name })}
              label={t('Reply on {network}', { network: of(channel.transport).name })}
            />
            {failed ? (
              <Text role="alert" fontSize="$2" color="var(--state-error)">
                {failed}
              </Text>
            ) : null}
          </>
        ) : (
          <Text fontSize="$2" color="$soft">
            {t('This message names no channel to answer in.')}
          </Text>
        )}
      </YStack>
    </YStack>
  )
}

function InboxGrip({
  span,
  onSpan,
}: {
  span: number
  onSpan: (n: number) => void
}) {
  const { t, dir } = useI18n()
  // The list stands at the start: under right to left a pull toward the start widens it.
  const way = dir === 'rtl' ? -1 : 1
  const held = useRef(0)
  return (
    <Box
      render="div"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('Resize inbox channel list')}
      aria-valuenow={span}
      tabIndex={0}
      display="none"
      $md={{ display: 'flex' }}
      position="absolute"
      t={0}
      b={0}
      insetInlineEnd={-3}
      width={6}
      z="var(--z-raised)"
      cursor="col-resize"
      hoverStyle={{ bg: 'var(--border-strong)' }}
      focusVisibleStyle={{ bg: 'var(--ring)' }}
      onPointerDown={(e: React.PointerEvent<HTMLDivElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        held.current = e.clientX * way - span
      }}
      onPointerMove={(e: React.PointerEvent<HTMLDivElement>) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const want = e.clientX * way - held.current
        const clamped = Math.min(540, Math.max(220, want))
        onSpan(clamped)
      }}
      onPointerUp={() => {
        try {
          localStorage.setItem('hanzo.inbox.span', String(span))
        } catch {}
      }}
    />
  )
}

function focusToKind(focus?: InboxFocus): 'all' | InboxCardKind {
  if (focus === 'decisions') return 'decision'
  if (focus === 'todos') return 'todo'
  if (focus === 'reads') return 'read'
  return 'all'
}

function initialSourceFilter(focus?: InboxFocus): InboxFilter {
  if (focus === 'decisions') return 'approvals'
  if (typeof window !== 'undefined') {
    const raw = new URLSearchParams(window.location.search).get('filter')?.trim().toLowerCase()
    if (raw && INBOX_FILTERS.some((f) => f.id === raw)) return raw as InboxFilter
  }
  return 'all'
}

export interface InboxProps {
  /** Scoped card-kind view (`/approvals` -> `'decisions'`, `/inbox` -> `'all'`). */
  focus?: InboxFocus
  /** Optional deep-linked approval/card id (`/approvals/:id`) to highlight. */
  itemId?: string
  /** In-app navigation callback for evidence links. */
  onNavigate?: (href: string) => void
}

function ReadingInbox({ focus, itemId, onNavigate }: InboxProps) {
  const { t } = useI18n()
  const { channel, openChannel } = useOpen()
  const pulse = usePulseData()
  const { conversations, loading: transportLoading, reload: reloadTransport } = useConversations()

  // Default to `needs_you` on both mobile and desktop (hanzo-inc/app issue 650).
  const [bucket, setBucket] = useState<InboxBucket>('needs_you')
  const [kindFilter, setKindFilter] = useState<'all' | InboxCardKind>(() => focusToKind(focus))
  const [sourceFilter, setSourceFilter] = useState<InboxFilter>(() => initialSourceFilter(focus))
  const [viewMode, setViewMode] = useState<'attention' | 'messages'>('attention')
  const [listSpan, setListSpan] = useState<number>(() => {
    if (typeof window === 'undefined') return 320
    try {
      const stored = localStorage.getItem('hanzo.inbox.span')
      return stored ? Math.max(220, Math.min(540, parseInt(stored, 10))) : 320
    } catch {
      return 320
    }
  })

  useEffect(() => {
    setKindFilter(focusToKind(focus))
    if (focus === 'decisions') {
      setSourceFilter('approvals')
      setBucket('needs_you')
      setViewMode('attention')
    } else {
      setSourceFilter(initialSourceFilter(focus))
    }
  }, [focus])

  // If a specific channel is opened via URL/selection, show the two-way Messages view.
  const open = useMemo(() => conversationOf(conversations, channel), [conversations, channel])
  const showMessages = viewMode === 'messages' || Boolean(open)

  const filterCounts = useMemo(() => {
    const counts: Record<InboxFilter, number> = {
      all: 0,
      priority: 0,
      unread: 0,
      mail: 0,
      approvals: 0,
      agents: 0,
      team: 0,
    }
    for (const c of pulse.cards) {
      if (c.bucket !== bucket) continue
      for (const f of INBOX_FILTERS) {
        if (matchesInboxFilter(c, f.id)) counts[f.id] += 1
      }
    }
    return counts
  }, [pulse.cards, bucket])

  const bucketCounts = useMemo(() => {
    const counts: Record<InboxBucket, number> = { needs_you: 0, held: 0, answered: 0 }
    for (const c of pulse.cards) {
      if (kindFilter !== 'all' && c.kind !== kindFilter) continue
      if (!matchesInboxFilter(c, sourceFilter)) continue
      counts[c.bucket] += 1
    }
    return counts
  }, [pulse.cards, kindFilter, sourceFilter])

  const visibleCards = useMemo(() => {
    return pulse.cards.filter((c) => {
      if (itemId && c.id === itemId) return true
      if (c.bucket !== bucket) return false
      if (kindFilter !== 'all' && c.kind !== kindFilter) return false
      if (!matchesInboxFilter(c, sourceFilter)) return false
      return true
    })
  }, [pulse.cards, bucket, kindFilter, sourceFilter, itemId])

  const bucketTabs: { id: InboxBucket; label: string }[] = [
    { id: 'needs_you', label: t('Needs you') },
    { id: 'held', label: t('Held') },
    { id: 'answered', label: t('Answered') },
  ]

  const kindTabs: { id: 'all' | InboxCardKind; label: string }[] = [
    { id: 'all', label: t('All') },
    { id: 'decision', label: t('Decision') },
    { id: 'todo', label: t('To-do') },
    { id: 'read', label: t('Read') },
  ]

  if (showMessages) {
    if (transportLoading && conversations.length === 0) return <InboxSkeleton span={listSpan} />
    return (
      <YStack data-slot="inbox-messages-view" flex={1} minH={0} minW={0} overflow="hidden">
        <XStack
          minH={48}
          shrink={0}
          items="center"
          justify="space-between"
          px="$3"
          py="$2"
          gap="$2"
          borderBottomWidth={1}
          borderColor="$edge"
        >
          <XStack items="center" gap="$2">
            <Box
              render={<button type="button" />}
              data-slot="inbox-back-attention"
              aria-label={t('Back to Inbox')}
              onClick={() => {
                openChannel(null)
                setViewMode('attention')
              }}
              display="inline-flex"
              items="center"
              gap="$1.5"
              px="$2.5"
              py="$1.5"
              rounded="$3"
              borderWidth={1}
              borderColor="$edge"
              bg="transparent"
              cursor="pointer"
              hoverStyle={{ bg: '$hover' }}
            >
              <ArrowLeft size={13} aria-hidden />
              <Text fontSize="$2" color="$ink">
                {t('Attention queue')}
              </Text>
            </Box>
            <Text render="h1" m={0} fontSize="$4" fontWeight="600" color="$ink">
              {t('Inbox')}
            </Text>
          </XStack>
          <Connect />
        </XStack>
        {conversations.length === 0 ? (
          <Empty offer>
            {t('Nothing has arrived yet. Connect an app and the messages it carries land here — mail, chat, and the networks your work already happens on.')}
          </Empty>
        ) : (
          <XStack flex={1} minH={0} minW={0} overflow="hidden" position="relative">
            <YStack
              display={open ? 'none' : 'flex'}
              $md={{ display: 'flex', width: listSpan, shrink: 0, borderInlineEndWidth: 1 }}
              flex={1}
              minW={0}
              minH={0}
              borderColor="$edge"
              position="relative"
            >
              <Arrivals conversations={conversations} open={channel} onPick={openChannel} />
              <InboxGrip span={listSpan} onSpan={setListSpan} />
            </YStack>
            {open ? (
              <YStack flex={1} minW={0} minH={0}>
                <Reading channel={open.arrival} reload={reloadTransport} onBack={() => openChannel(null)} />
              </YStack>
            ) : (
              <YStack display="none" $md={{ display: 'flex' }} flex={1} minW={0}>
                <Empty>{t('Pick a conversation to read it.')}</Empty>
              </YStack>
            )}
          </XStack>
        )}
      </YStack>
    )
  }

  return (
    <YStack data-slot="inbox-pane" flex={1} minH={0} minW={0} overflowY="auto" overflowX="hidden">
      <YStack width="100%" maxW={960} mx="auto" px="$4" py="$5" $max-sm={{ px: '$3', py: '$4' }} gap="$4">
        {/* Header */}
        <XStack items="center" justify="space-between" gap="$3" flexWrap="wrap">
          <YStack gap="$1" minW={0}>
            <XStack items="center" gap="$2">
              <InboxIcon size={18} color="var(--foreground)" aria-hidden />
              <Text render="h1" m={0} fontSize="$6" fontWeight="600" color="$ink">
                {t('Inbox')}
              </Text>
            </XStack>
            <Text fontSize="$2" color="$soft">
              {kindFilter === 'decision'
                ? t('Authoritative approval queue for pending decisions, scopes, and policy gates.')
                : t('What needs me?')}
            </Text>
          </YStack>

          <XStack items="center" gap="$2" flexWrap="wrap">
            {onNavigate ? (
              <Box
                render={<button type="button" />}
                data-slot="inbox-open-mail"
                onClick={() => onNavigate(MAIL)}
                display="inline-flex"
                items="center"
                gap="$1.5"
                minH={34}
                px="$3"
                py="$1.5"
                rounded="$3"
                borderWidth={1}
                borderColor="$edge"
                bg="transparent"
                cursor="pointer"
                hoverStyle={{ bg: '$hover', borderColor: 'var(--border-strong)' }}
              >
                <MailIcon size={13} color="var(--foreground)" aria-hidden />
                <Text fontSize="$2" fontWeight="500" color="$ink">
                  {t('Mail')}
                </Text>
              </Box>
            ) : null}
            {conversations.length > 0 ? (
              <Box
                render={<button type="button" />}
                data-slot="inbox-open-messages"
                onClick={() => setViewMode('messages')}
                display="inline-flex"
                items="center"
                gap="$1.5"
                minH={34}
                px="$3"
                py="$1.5"
                rounded="$3"
                borderWidth={1}
                borderColor="$edge"
                bg="transparent"
                cursor="pointer"
                hoverStyle={{ bg: '$hover', borderColor: 'var(--border-strong)' }}
              >
                <MessageSquare size={13} color="var(--foreground)" aria-hidden />
                <Text fontSize="$2" fontWeight="500" color="$ink">
                  {t('Messages ({n})', { n: conversations.length })}
                </Text>
              </Box>
            ) : null}
            <Connect />
            <Box
              render={<button type="button" />}
              data-slot="inbox-refresh"
              aria-label={t('Refresh inbox')}
              onClick={() => {
                pulse.reload()
                reloadTransport()
              }}
              display="inline-flex"
              items="center"
              justify="center"
              minW={34}
              minH={34}
              px="$2.5"
              rounded="$3"
              borderWidth={1}
              borderColor="$edge"
              bg="transparent"
              cursor="pointer"
              hoverStyle={{ bg: '$hover', borderColor: 'var(--border-strong)' }}
            >
              <RefreshCw size={14} color="var(--foreground)" aria-hidden />
            </Box>
          </XStack>
        </XStack>

        {/* Unified source filter bar: All · Priority · Unread · Mail · Approvals · Agents · Team */}
        <XStack
          role="group"
          aria-label={t('Filter inbox by category')}
          data-slot="inbox-source-filters"
          gap="$1.5"
          flexWrap="wrap"
        >
          {INBOX_FILTERS.map((f) => {
            const active = sourceFilter === f.id
            return (
              <Box
                key={f.id}
                render={<button type="button" />}
                aria-pressed={active}
                data-slot={`inbox-filter-${f.id}`}
                onClick={() => {
                  setSourceFilter(f.id)
                  if (f.id === 'approvals') setKindFilter('decision')
                  else if (kindFilter === 'decision') setKindFilter('all')
                }}
                display="inline-flex"
                items="center"
                gap="$1.5"
                minH={32}
                $max-sm={{ minH: 38 }}
                px="$3"
                py="$1"
                rounded="$10"
                borderWidth={1}
                borderColor={active ? 'var(--border-strong)' : '$edge'}
                bg={active ? '$raised' : 'transparent'}
                cursor="pointer"
                transition="quickest"
                hoverStyle={{ bg: active ? '$raised' : '$hover' }}
                focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
              >
                <Text fontSize="$2" fontWeight={active ? '600' : '500'} color={active ? '$ink' : '$soft'}>
                  {t(f.label)}
                </Text>
                {pulse.signedIn && !pulse.loading && !pulse.error && filterCounts[f.id] > 0 ? (
                  <Text data-i18n-ltr fontSize="$1" color="$soft">
                    {filterCounts[f.id]}
                  </Text>
                ) : null}
              </Box>
            )
          })}
        </XStack>

        {/* Primary bucket filter tabs: Needs you / Held / Answered */}
        <XStack items="center" justify="space-between" gap="$2.5" flexWrap="wrap">
          <XStack role="tablist" aria-label={t('Inbox status filters')} data-slot="inbox-bucket-tabs" gap="$1.5" flexWrap="wrap">
            {bucketTabs.map((tab) => {
              const active = bucket === tab.id
              return (
                <Box
                  key={tab.id}
                  render={<button type="button" />}
                  role="tab"
                  aria-selected={active}
                  data-slot={`inbox-tab-${tab.id}`}
                  onClick={() => setBucket(tab.id)}
                  display="inline-flex"
                  items="center"
                  gap="$1.5"
                  minH={36}
                  $max-sm={{ minH: 42 }}
                  px="$3.5"
                  py="$1.5"
                  rounded="$10"
                  borderWidth={1}
                  borderColor={active ? 'var(--border-strong)' : '$edge'}
                  bg={active ? '$raised' : 'transparent'}
                  cursor="pointer"
                  transition="quickest"
                  hoverStyle={{ bg: active ? '$raised' : '$hover' }}
                  focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
                >
                  <Text fontSize="$2" fontWeight={active ? '600' : '500'} color={active ? '$ink' : '$soft'}>
                    {tab.label}
                  </Text>
                  {pulse.signedIn && !pulse.loading && !pulse.error ? (
                    <Text data-i18n-ltr fontSize="$1" color="$soft">
                      {bucketCounts[tab.id]}
                    </Text>
                  ) : null}
                </Box>
              )
            })}
          </XStack>

          {/* Card kind filter chips: All / Decision / To-do / Read */}
          <XStack role="group" aria-label={t('Filter by card type')} data-slot="inbox-kind-filters" gap="$1" flexWrap="wrap">
            {kindTabs.map((tab) => {
              const active = kindFilter === tab.id
              return (
                <Box
                  key={tab.id}
                  render={<button type="button" />}
                  aria-pressed={active}
                  data-slot={`inbox-kind-${tab.id}`}
                  onClick={() => setKindFilter(tab.id)}
                  display="inline-flex"
                  items="center"
                  minH={30}
                  px="$2.5"
                  py="$1"
                  rounded="$10"
                  borderWidth={1}
                  borderColor={active ? 'var(--border-strong)' : 'transparent'}
                  bg={active ? '$panel' : 'transparent'}
                  cursor="pointer"
                  hoverStyle={{ bg: '$hover' }}
                  focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
                >
                  <Text fontSize="$1" fontWeight={active ? '600' : '500'} color={active ? '$ink' : '$soft'}>
                    {tab.label}
                  </Text>
                </Box>
              )
            })}
          </XStack>
        </XStack>

        {/* Body: honest signed-out / loading / error / empty / cards */}
        {!pulse.signedIn ? (
          <StateCard
            kind="empty"
            title={t('Sign in to review your Inbox')}
            detail={t('Decisions, To-dos, and Read cards across your organizations and agents appear here once signed in.')}
            dataSlot="inbox-signed-out"
          />
        ) : pulse.loading && pulse.cards.length === 0 ? (
          <YStack role="status" aria-busy={true} aria-label={t('Loading inbox')} data-slot="inbox-loading" gap="$2.5">
            {[0, 1, 2].map((i) => (
              <YStack key={i} p="$4" rounded="$4" borderWidth={1} borderColor="$edge" bg="var(--surface-card)" gap="$2">
                <XStack gap="$2">
                  <Skeleton layout="block" width={72} height={18} rounded="$10" />
                  <Skeleton layout="block" width={76} height={18} rounded="$10" />
                </XStack>
                <Skeleton layout="block" width="58%" height={16} rounded="$2" />
                <Skeleton layout="block" width="84%" height={12} rounded="$2" />
              </YStack>
            ))}
          </YStack>
        ) : pulse.error && visibleCards.length === 0 ? (
          <StateCard
            kind="error"
            title={t('Inbox unavailable')}
            detail={pulse.error}
            action={
              <Box
                render={<button type="button" />}
                onClick={pulse.reload}
                px="$3"
                py="$2"
                rounded="$3"
                borderWidth={1}
                borderColor="var(--border-strong)"
                bg="transparent"
                cursor="pointer"
                hoverStyle={{ bg: '$hover' }}
              >
                <Text fontSize="$2" fontWeight="500" color="$ink">
                  {t('Retry')}
                </Text>
              </Box>
            }
            dataSlot="inbox-error"
          />
        ) : visibleCards.length === 0 ? (
          <StateCard
            kind="empty"
            title={
              bucket === 'needs_you'
                ? t('Nothing needs you')
                : bucket === 'held'
                  ? t('Nothing held')
                  : t('No answered items yet')
            }
            detail={
              kindFilter === 'decision'
                ? t('No pending approvals match this filter. Agent approval gates and paused runs land here automatically.')
                : t('Decisions, To-dos, and Read digests from your workspaces and connected apps appear here.')
            }
            action={bucket === 'needs_you' ? <Connect /> : undefined}
            dataSlot="inbox-empty"
          />
        ) : (
          <YStack data-slot="inbox-card-list" gap="$3">
            {visibleCards.map((card) => (
              <InboxCardView
                key={card.id}
                card={card}
                busy={pulse.busyIds.has(card.id)}
                error={pulse.cardErrors[card.id]}
                highlighted={Boolean(itemId && card.id === itemId)}
                onAction={pulse.act}
                onRevised={pulse.applyRevised}
                onDecided={() => pulse.reload()}
                onNavigate={onNavigate}
              />
            ))}
          </YStack>
        )}
      </YStack>
    </YStack>
  )
}

/**
 * The unified Inbox & HIP-1452 Approvals pane (`/inbox` and `/approvals`).
 */
export function Inbox({ focus, itemId, onNavigate }: InboxProps = {}) {
  const { isLoading } = useIam()
  if (isLoading) return <InboxSkeleton />
  return <ReadingInbox focus={focus} itemId={itemId} onNavigate={onNavigate} />
}

export default Inbox
