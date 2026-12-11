'use client'

/**
 * Hanzo Unified Inbox (`/inbox`) — omnichannel arrivals, mail, team updates,
 * agent activity, and HIP-1452 human-in-the-loop approval cards in one view.
 *
 * Reads `GET /v1/inbox/items` + `GET /v1/inbox/counts` and gracefully falls
 * back to `/v1/transport/inbox` (`useConversations`) when `/v1/inbox` is not
 * yet deployed on the connected backend. Never synthesizes fake messages.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { ChannelHeader } from '@hanzo/ui/agents'
import { Composer } from '@hanzo/ui/chat'
import { Box, Skeleton, Text, XStack, YStack } from '@hanzo/ui'
import { useIam } from '@hanzo/iam/react'
import {
  ArrowLeft,
  Bot,
  Mail as MailIcon,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  User,
} from 'lucide-react'
import { useAi } from './lib/ai'
import { useOpen } from './open'
import { plainly } from './failure'
import { usePromptPlus } from './lib/promptPlus'
import { Network, of } from './network'
import { useConversations } from './conversations'
import { Directory } from './Directory'
import { StateCard } from './StateCard'
import { ApprovalCard } from './inbox/ApprovalCard'
import {
  applyApprovalDecision,
  computeInboxCounts,
  fetchInboxCounts,
  fetchInboxItems,
  filterInboxItems,
  INBOX_FILTERS,
  mapTransportConversationsToInboxItems,
  parseCommandBarInput,
  replyToInboxItem,
  runAgentDelegation,
  type AgentRunResult,
  type ApprovalDecisionResult,
  type InboxCounts,
  type InboxFilter,
  type InboxItem,
} from './lib/inboxMail'

function readInitialFilter(): InboxFilter {
  if (typeof window === 'undefined') return 'priority'
  try {
    const raw = new URLSearchParams(window.location.search).get('filter')?.toLowerCase()
    if (raw && INBOX_FILTERS.some((f) => f.id === raw)) return raw as InboxFilter
  } catch {}
  return 'all'
}

const whenMs = (ms: number, locale: string): string =>
  ms
    ? new Date(ms).toLocaleString(locale, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : ''

function stampMs(ms: number, locale: string): string {
  if (!ms) return ''
  const then = new Date(ms)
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

function senderInitial(raw?: string): string | null {
  const clean = (raw ?? '').trim().replace(/^[#@]+/, '')
  if (!clean) return null
  if (/^[UWCDGB][A-Z0-9]{6,}$/.test(clean) || /^\d+$/.test(clean)) return null
  const first = clean.charAt(0)
  return /\p{L}/u.test(first) ? first.toUpperCase() : null
}

function Sender({
  source,
  name,
  kind,
  size = 36,
}: {
  source: string
  name?: string
  kind?: InboxItem['kind']
  size?: number
}) {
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
        {kind === 'approval' ? (
          <ShieldAlert size={Math.round(size * 0.44)} color="var(--foreground)" aria-hidden />
        ) : kind === 'agent' ? (
          <Bot size={Math.round(size * 0.44)} color="var(--foreground)" aria-hidden />
        ) : kind === 'mail' && !initial ? (
          <MailIcon size={Math.round(size * 0.44)} color="var(--foreground)" aria-hidden />
        ) : initial ? (
          <Text fontSize={size >= 36 ? '$2' : '$1'} fontWeight="600" color="$aside">
            {initial}
          </Text>
        ) : (
          <User size={Math.round(size * 0.44)} color="var(--text-secondary)" aria-hidden />
        )}
      </YStack>
      <YStack position="absolute" b={-2} insetInlineEnd={-2}>
        <Network transport={source} size={Math.round(size * 0.46)} />
      </YStack>
    </YStack>
  )
}

function ConnectButton() {
  const { t } = useI18n()
  const [modalOpen, setModalOpen] = useState(false)
  return (
    <>
      <Box
        render="button"
        {...({ type: 'button' } as object)}
        data-slot="inbox-connect"
        onClick={() => setModalOpen(true)}
        px="$3"
        py="$1.5"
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
      <Directory open={modalOpen} onClose={() => setModalOpen(false)} tab="channels" />
    </>
  )
}

function InboxSkeleton({ span = 340 }: { span?: number }) {
  const { t } = useI18n()
  return (
    <XStack
      role="status"
      aria-busy={true}
      aria-label={t('Loading inbox')}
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
          <Text render="h1" fontSize="$4" fontWeight="600" color="$ink">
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

function InboxGrip({ span, onSpan }: { span: number; onSpan: (n: number) => void }) {
  const { t, dir } = useI18n()
  const way = dir === 'rtl' ? -1 : 1
  const held = useRef(0)
  return (
    <Box
      render="div"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('Resize inbox list')}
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
        onSpan(Math.min(540, Math.max(240, want)))
      }}
      onPointerUp={() => {
        try {
          localStorage.setItem('hanzo.inbox.span', String(span))
        } catch {}
      }}
    />
  )
}

function UnifiedCommandBar({
  selectedItem,
  onReplied,
  onDelegated,
}: {
  selectedItem: InboxItem | null
  onReplied: () => void
  onDelegated: (result: AgentRunResult) => void
}) {
  const { t } = useI18n()
  const { client } = useAi()
  const [draft, setDraft] = useState('')
  const [commandMode, setCommandMode] = useState<'reply' | 'ask'>(() => (selectedItem ? 'reply' : 'ask'))
  const { plus, carried, composeText, clearCarried, hasCarried } = usePromptPlus(setDraft)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const canReply = Boolean(
    selectedItem &&
      (!selectedItem.transport_fallback || selectedItem.channel_id),
  )

  useEffect(() => {
    setCommandMode(canReply ? 'reply' : 'ask')
    setError(null)
    setNotice(null)
  }, [selectedItem?.id, canReply])

  const send = useCallback(async () => {
    const text = composeText(draft).trim()
    if (!text || sending) return
    setSending(true)
    setError(null)
    setNotice(null)

    const parsed = parseCommandBarInput(text)
    const shouldDelegate = commandMode === 'ask' || !canReply || parsed.mode === 'delegate'

    try {
      if (shouldDelegate) {
        const res = await runAgentDelegation(parsed.agentRef, {
          prompt: parsed.text || text,
          inbox_item_id: selectedItem?.id ?? null,
          thread_id: selectedItem?.thread_id ?? null,
        })
        setDraft('')
        clearCarried()
        setNotice(
          res.output
            ? `@${res.agent_ref}: ${res.output}`
            : t('Delegated to @{agent} (run {id}).', { agent: res.agent_ref, id: res.run_id }),
        )
        onDelegated(res)
      } else if (selectedItem?.transport_fallback) {
        if (!client || !selectedItem.channel_id) {
          throw new Error(t('This conversation has no channel address to reply on.'))
        }
        await client.http.json({
          method: 'POST',
          path: `/v1/transport/${encodeURIComponent(selectedItem.source)}/send`,
          body: { channel: { id: selectedItem.channel_id }, text },
        })
        setDraft('')
        clearCarried()
        onReplied()
      } else if (selectedItem) {
        const reply = await replyToInboxItem(selectedItem.id, {
          text,
          channel_id: selectedItem.channel_id,
        })
        setDraft('')
        clearCarried()
        if (reply.status === 'pending_approval') {
          setNotice(t('Reply queued for approval (ID: {id}).', { id: reply.approval_id ?? reply.id }))
        }
        onReplied()
      }
    } catch (e) {
      setError(plainly(e, shouldDelegate ? t('Hanzo agent') : t('this conversation'), t))
    } finally {
      setSending(false)
    }
  }, [
    canReply,
    clearCarried,
    client,
    commandMode,
    composeText,
    draft,
    onDelegated,
    onReplied,
    selectedItem,
    sending,
    t,
  ])

  const placeholder =
    commandMode === 'ask' || !canReply
      ? t('Ask Hanzo to handle something... (e.g. @research summarize, @sales draft follow-up)')
      : t('Reply to {sender} — or type @agent to delegate...', {
          sender: selectedItem?.sender || of(selectedItem?.source ?? '').name,
        })

  return (
    <YStack
      data-slot="inbox-command-bar"
      p="$3"
      $max-sm={{ p: '$2.5' }}
      gap="$2"
      borderTopWidth={1}
      borderColor="$edge"
      bg="$panel"
      minW={0}
    >
      <XStack items="center" justify="space-between" gap="$2" flexWrap="wrap">
        <XStack items="center" gap="$1.5" role="tablist" aria-label={t('Command bar mode')}>
          {canReply ? (
            <Box
              render="button"
              {...({ type: 'button', role: 'tab', 'aria-selected': commandMode === 'reply' } as object)}
              data-slot="inbox-mode-reply"
              onClick={() => setCommandMode('reply')}
              px="$2.5"
              py="$1"
              rounded="$2"
              borderWidth={1}
              borderColor={commandMode === 'reply' ? 'var(--border-strong)' : '$edge'}
              bg={commandMode === 'reply' ? '$raised' : 'transparent'}
              cursor="pointer"
              hoverStyle={{ bg: '$hover' }}
              focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
            >
              <Text fontSize="$1" fontWeight="500" color={commandMode === 'reply' ? '$ink' : '$soft'}>
                {t('Reply')}
              </Text>
            </Box>
          ) : null}
          <Box
            render="button"
            {...({ type: 'button', role: 'tab', 'aria-selected': commandMode === 'ask' || !canReply } as object)}
            data-slot="inbox-mode-ask"
            onClick={() => setCommandMode('ask')}
            px="$2.5"
            py="$1"
            rounded="$2"
            borderWidth={1}
            borderColor={commandMode === 'ask' || !canReply ? 'var(--border-strong)' : '$edge'}
            bg={commandMode === 'ask' || !canReply ? '$raised' : 'transparent'}
            cursor="pointer"
            hoverStyle={{ bg: '$hover' }}
            focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
          >
            <XStack items="center" gap="$1">
              <Sparkles size={11} color="var(--foreground)" aria-hidden />
              <Text fontSize="$1" fontWeight="500" color={commandMode === 'ask' || !canReply ? '$ink' : '$soft'}>
                {t('Ask Hanzo')}
              </Text>
            </XStack>
          </Box>
        </XStack>
        <Text fontSize="$1" color="$faint" numberOfLines={1}>
          {t('Tip: @research, @sales, @support, @engineering, @finance')}
        </Text>
      </XStack>

      <Composer
        value={draft}
        onChange={setDraft}
        onSend={() => void send()}
        ready={Boolean(draft.trim()) || hasCarried}
        plus={plus}
        carried={carried}
        busy={sending}
        placeholder={placeholder}
        label={commandMode === 'ask' || !canReply ? t('Ask Hanzo to handle something') : t('Reply')}
      />

      {notice ? (
        <XStack
          data-slot="inbox-command-notice"
          role="status"
          px="$2.5"
          py="$1.5"
          rounded="$2"
          bg="$sunken"
          borderWidth={1}
          borderColor="$edge"
        >
          <Text fontSize="$2" color="$ink">
            {notice}
          </Text>
        </XStack>
      ) : null}

      {error ? (
        <Text role="alert" fontSize="$2" color="var(--state-error)">
          {error}
        </Text>
      ) : null}
    </YStack>
  )
}

function ReadingInbox({ onNavigate }: { onNavigate?: (to: string) => void }) {
  const { t, locale } = useI18n()
  const { channel, openChannel } = useOpen()
  const {
    conversations: transportConversations,
    loading: transportLoading,
    reload: reloadTransport,
  } = useConversations()

  const [filter, setFilter] = useState<InboxFilter>(readInitialFilter)
  const [serverItems, setServerItems] = useState<InboxItem[]>([])
  const [serverCounts, setServerCounts] = useState<InboxCounts | null>(null)
  const [fallbackMode, setFallbackMode] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(() => channel)
  const [recentDelegation, setRecentDelegation] = useState<AgentRunResult | null>(null)
  const [listSpan, setListSpan] = useState<number>(() => {
    if (typeof window === 'undefined') return 340
    try {
      const stored = localStorage.getItem('hanzo.inbox.span')
      return stored ? Math.max(240, Math.min(540, parseInt(stored, 10))) : 340
    } catch {
      return 340
    }
  })

  const refresh = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const [itemsRes, countsRes] = await Promise.all([
        fetchInboxItems({ limit: 100 }),
        fetchInboxCounts(),
      ])
      if (itemsRes.fallback) {
        setFallbackMode(true)
        setServerItems([])
        setServerCounts(null)
      } else {
        setFallbackMode(false)
        setServerItems(itemsRes.items)
        setServerCounts(countsRes.counts)
      }
    } catch (err) {
      setLoadError(plainly(err, t('your inbox'), t))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const allItems = useMemo(() => {
    if (fallbackMode) {
      return mapTransportConversationsToInboxItems(transportConversations)
    }
    return serverItems
  }, [fallbackMode, serverItems, transportConversations])

  const counts = useMemo<InboxCounts>(() => {
    if (!fallbackMode && serverCounts) return serverCounts
    return computeInboxCounts(allItems)
  }, [allItems, fallbackMode, serverCounts])

  const visibleItems = useMemo(() => filterInboxItems(allItems, filter), [allItems, filter])

  const activeId = selectedId ?? channel
  const selectedItem = useMemo(
    () => allItems.find((item) => item.id === activeId) ?? null,
    [allItems, activeId],
  )

  const handleSelect = useCallback(
    (id: string | null) => {
      setSelectedId(id)
      openChannel(id)
    },
    [openChannel],
  )

  const handleApprovalDecided = useCallback(
    (result: ApprovalDecisionResult) => {
      setServerItems((prev) => applyApprovalDecision(prev, result.approval_id, result).items)
      setServerCounts(null)
      void refresh()
    },
    [refresh],
  )

  const handleReload = useCallback(() => {
    if (fallbackMode) reloadTransport()
    void refresh()
  }, [fallbackMode, refresh, reloadTransport])

  const isBusy = (loading && !fallbackMode && serverItems.length === 0) || (fallbackMode && transportLoading && allItems.length === 0)

  if (isBusy) return <InboxSkeleton span={listSpan} />

  return (
    <YStack data-slot="unified-inbox" flex={1} minH={0} minW={0} overflow="hidden">
      {/* Top Header + Filter Bar */}
      <YStack shrink={0} borderBottomWidth={1} borderColor="$edge" bg="$panel">
        <XStack
          minH={48}
          items="center"
          justify="space-between"
          flexWrap="wrap"
          px="$3"
          py="$2"
          gap="$2"
        >
          <XStack items="center" gap="$2" minW={0}>
            <Text render="h1" fontSize="$4" fontWeight="600" color="$ink" numberOfLines={1}>
              {t('Inbox')}
            </Text>
            {counts.approvals > 0 ? (
              <XStack px="$2" py="$0.5" rounded="$2" bg="$raised" borderWidth={1} borderColor="$edge">
                <Text fontSize="$1" fontWeight="600" color="$ink">
                  {t('{count} pending', { count: counts.approvals })}
                </Text>
              </XStack>
            ) : null}
            {fallbackMode ? (
              <XStack
                data-slot="inbox-fallback-badge"
                px="$2"
                py="$0.5"
                rounded="$2"
                bg="$sunken"
                borderWidth={1}
                borderColor="$edge"
              >
                <Text fontSize="$1" color="$soft">
                  {t('Transport sync')}
                </Text>
              </XStack>
            ) : null}
          </XStack>

          <XStack items="center" gap="$2" flexWrap="wrap">
            {onNavigate ? (
              <Box
                render="button"
                {...({ type: 'button' } as object)}
                data-slot="inbox-open-mail"
                onClick={() => onNavigate('/mail')}
                px="$2.5"
                py="$1.5"
                rounded="$3"
                borderWidth={1}
                borderColor="$edge"
                bg="transparent"
                cursor="pointer"
                hoverStyle={{ bg: '$hover', borderColor: 'var(--border-strong)' }}
                focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
              >
                <XStack items="center" gap="$1.5">
                  <MailIcon size={13} color="var(--foreground)" aria-hidden />
                  <Text fontSize="$2" fontWeight="500" color="$ink">
                    {t('Mail')}
                  </Text>
                </XStack>
              </Box>
            ) : null}
            <Box
              render="button"
              {...({ type: 'button' } as object)}
              aria-label={t('Refresh inbox')}
              onClick={handleReload}
              p="$1.5"
              rounded="$3"
              borderWidth={1}
              borderColor="$edge"
              bg="transparent"
              cursor="pointer"
              hoverStyle={{ bg: '$hover' }}
              focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
            >
              <RefreshCw size={14} color="var(--foreground)" aria-hidden />
            </Box>
            <ConnectButton />
          </XStack>
        </XStack>

        {/* Filter bar: Priority, All, Unread, Mail, Approvals, Agents, Team */}
        <XStack
          data-slot="inbox-filters"
          role="tablist"
          aria-label={t('Filter inbox')}
          px="$3"
          pb="$2"
          gap="$1.5"
          overflowX="auto"
          items="center"
        >
          {INBOX_FILTERS.map((tab) => {
            const active = filter === tab.id
            const count = counts[tab.id]
            return (
              <Box
                key={tab.id}
                render="button"
                {...({ type: 'button', role: 'tab', 'aria-selected': active } as object)}
                data-slot={`inbox-filter-${tab.id}`}
                onClick={() => setFilter(tab.id)}
                px="$2.5"
                py="$1"
                $max-sm={{ minH: 36, display: 'flex', items: 'center' }}
                rounded="$3"
                borderWidth={1}
                borderColor={active ? 'var(--border-strong)' : '$edge'}
                bg={active ? '$raised' : 'transparent'}
                shrink={0}
                cursor="pointer"
                transition="quickest"
                hoverStyle={{ bg: active ? '$raised' : '$hover' }}
                focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
              >
                <XStack items="center" gap="$1.5">
                  <Text fontSize="$2" fontWeight={active ? '600' : '400'} color={active ? '$ink' : '$soft'}>
                    {t(tab.label)}
                  </Text>
                  {count > 0 ? (
                    <Text fontSize="$1" fontFamily="$mono" color={active ? '$ink' : '$faint'}>
                      {count}
                    </Text>
                  ) : null}
                </XStack>
              </Box>
            )
          })}
        </XStack>
      </YStack>

      {/* Main split pane: List column + Reader / Approval detail */}
      {loadError && allItems.length === 0 ? (
        <YStack flex={1} minH={0}>
          <StateCard
            kind="error"
            title={t('Could not load inbox')}
            detail={loadError}
            actionLabel={t('Retry')}
            onAction={handleReload}
            dataSlot="inbox-error"
          />
          <UnifiedCommandBar
            selectedItem={null}
            onReplied={handleReload}
            onDelegated={(res) => {
              setRecentDelegation(res)
              handleReload()
            }}
          />
        </YStack>
      ) : allItems.length === 0 ? (
        <YStack flex={1} minH={0}>
          <StateCard
            kind="empty"
            title={t('Your inbox is clear')}
            detail={t(
              'Connect Mail, Slack, Discord, or Telegram — incoming messages, agent updates, and HIP-1452 approval requests will land here.',
            )}
            action={
              <XStack items="center" gap="$2" flexWrap="wrap" justify="center">
                <ConnectButton />
                {onNavigate ? (
                  <Box
                    render="button"
                    {...({ type: 'button' } as object)}
                    onClick={() => onNavigate('/mail')}
                    px="$3"
                    py="$1.5"
                    rounded="$3"
                    borderWidth={1}
                    borderColor="$edge"
                    bg="transparent"
                    cursor="pointer"
                    hoverStyle={{ bg: '$hover' }}
                    focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
                  >
                    <Text fontSize="$2" fontWeight="500" color="$ink">
                      {t('Open Hanzo Mail')}
                    </Text>
                  </Box>
                ) : null}
              </XStack>
            }
            dataSlot="inbox-state"
          />
          {recentDelegation ? (
            <XStack px="$4" pb="$2">
              <Text fontSize="$2" color="$soft">
                {t('Last agent run')}: @{recentDelegation.agent_ref} ({recentDelegation.status})
              </Text>
            </XStack>
          ) : null}
          <UnifiedCommandBar
            selectedItem={null}
            onReplied={handleReload}
            onDelegated={(res) => {
              setRecentDelegation(res)
              handleReload()
            }}
          />
        </YStack>
      ) : (
        <XStack flex={1} minH={0} minW={0} overflow="hidden" position="relative">
          {/* Left column: filtered list */}
          <YStack
            display={selectedItem ? 'none' : 'flex'}
            $md={{ display: 'flex', width: listSpan, shrink: 0, borderInlineEndWidth: 1 }}
            flex={1}
            minW={0}
            minH={0}
            borderColor="$edge"
            position="relative"
          >
            <YStack flex={1} minH={0} overflowY="auto" overflowX="hidden">
              {visibleItems.length === 0 ? (
                <StateCard
                  kind="empty"
                  title={t('Nothing in {filter}', { filter: t(INBOX_FILTERS.find((f) => f.id === filter)?.label ?? 'Inbox') })}
                  detail={t('Switch filters to view other messages or approvals.')}
                  actionLabel={t('Show all')}
                  onAction={() => setFilter('all')}
                  dataSlot="inbox-filter-empty"
                />
              ) : (
                visibleItems.map((item) => {
                  const isOpen = item.id === selectedItem?.id
                  const needsApproval = item.status === 'waiting_approval' || item.approval?.status === 'waiting_approval'
                  return (
                    <Box
                      key={item.id}
                      render="button"
                      {...({ type: 'button' } as object)}
                      data-slot="inbox-row"
                      data-item-id={item.id}
                      onClick={() => handleSelect(item.id)}
                      aria-current={isOpen ? 'true' : undefined}
                      display="block"
                      width="100%"
                      minH={64}
                      cursor="pointer"
                      borderWidth={0}
                      borderBottomWidth={1}
                      borderColor="$edge"
                      bg={isOpen ? '$raised' : 'transparent'}
                      transition="quickest"
                      hoverStyle={{ bg: isOpen ? '$raised' : '$hover' }}
                      focusVisibleStyle={{
                        outlineWidth: 2,
                        outlineStyle: 'solid',
                        outlineColor: 'var(--ring)',
                        outlineOffset: -2,
                      }}
                    >
                      <XStack gap="$3" items="center" p="$3">
                        <Sender source={item.source} name={item.sender || item.title} kind={item.kind} />
                        <YStack flex={1} minW={0} gap="$1" items="flex-start">
                          <XStack width="100%" items="baseline" gap="$2">
                            <Text
                              fontSize="$3"
                              fontWeight={item.unread || needsApproval ? '700' : '500'}
                              color="$ink"
                              numberOfLines={1}
                              flex={1}
                              text="start"
                            >
                              {item.title}
                            </Text>
                            {item.updated_at ? (
                              <Text fontSize="$1" color="$soft">
                                <bdi>{stampMs(item.updated_at, locale)}</bdi>
                              </Text>
                            ) : null}
                          </XStack>

                          <XStack width="100%" items="center" gap="$1.5">
                            {needsApproval ? (
                              <XStack px="$1.5" py="$0.5" rounded="$1" bg="$sunken" borderWidth={1} borderColor="var(--border-strong)">
                                <Text fontSize="$1" fontWeight="600" color="$ink">
                                  {t('Approval')}
                                </Text>
                              </XStack>
                            ) : null}
                            {item.preview ? (
                              <Text fontSize="$2" color="$soft" numberOfLines={1} flex={1} text="start">
                                {item.preview}
                              </Text>
                            ) : null}
                          </XStack>
                        </YStack>
                      </XStack>
                    </Box>
                  )
                })
              )}
            </YStack>
            <InboxGrip span={listSpan} onSpan={setListSpan} />
          </YStack>

          {/* Right column: reading pane + HIP-1452 approval card + unified command bar */}
          <YStack
            display={selectedItem ? 'flex' : 'none'}
            $md={{ display: 'flex' }}
            flex={1}
            minW={0}
            minH={0}
          >
            {selectedItem ? (
              <>
                <XStack items="center" borderBottomWidth={1} borderColor="$edge" minW={0}>
                  <XStack
                    render="button"
                    {...({ type: 'button' } as object)}
                    aria-label={t('Back to inbox')}
                    onClick={() => handleSelect(null)}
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
                  <YStack flex={1} minW={0}>
                    <ChannelHeader name={selectedItem.title}>
                      <XStack items="center" gap="$1.5">
                        <Network transport={selectedItem.source} size={14} />
                        <Text fontSize="$2" color="$soft">
                          {of(selectedItem.source).name}
                        </Text>
                      </XStack>
                    </ChannelHeader>
                  </YStack>
                </XStack>

                <YStack flex={1} minH={0} overflowY="auto" overflowX="hidden" p="$4" $max-sm={{ p: '$3' }} gap="$3.5">
                  {selectedItem.approval ? (
                    <ApprovalCard
                      approval={selectedItem.approval}
                      onDecided={handleApprovalDecided}
                    />
                  ) : null}

                  {[...selectedItem.messages]
                    .sort((a, b) => a.created_at - b.created_at)
                    .map((message) => (
                      <XStack key={message.id} gap="$3" items="flex-start" minW={0}>
                        <Sender
                          source={selectedItem.source}
                          name={message.sender}
                          kind={message.role === 'agent' ? 'agent' : selectedItem.kind}
                          size={32}
                        />
                        <YStack flex={1} minW={0} gap="$1">
                          <XStack gap="$2" items="baseline" flexWrap="wrap">
                            <Text fontSize="$3" fontWeight="500" color="$ink">
                              {message.sender}
                            </Text>
                            {message.created_at ? (
                              <Text fontSize="$1" color="$soft">
                                <bdi>{whenMs(message.created_at, locale)}</bdi>
                              </Text>
                            ) : null}
                          </XStack>
                          <Text fontSize="$3" color="$ink" lineHeight="$4">
                            {message.text}
                          </Text>
                        </YStack>
                      </XStack>
                    ))}
                </YStack>

                <UnifiedCommandBar
                  selectedItem={selectedItem}
                  onReplied={handleReload}
                  onDelegated={(res) => {
                    setRecentDelegation(res)
                    handleReload()
                  }}
                />
              </>
            ) : (
              <>
                <StateCard
                  kind="empty"
                  title={t('Select an item')}
                  detail={t('Pick any message or approval card on the left, or use the command bar below to ask Hanzo to handle something.')}
                  dataSlot="inbox-pick-empty"
                />
                <UnifiedCommandBar
                  selectedItem={null}
                  onReplied={handleReload}
                  onDelegated={(res) => {
                    setRecentDelegation(res)
                    handleReload()
                  }}
                />
              </>
            )}
          </YStack>
        </XStack>
      )}
    </YStack>
  )
}

export function Inbox({ onNavigate }: { onNavigate?: (to: string) => void } = {}) {
  const { isLoading } = useIam()
  if (isLoading) return <InboxSkeleton />
  return <ReadingInbox onNavigate={onNavigate} />
}

export default Inbox
