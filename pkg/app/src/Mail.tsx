'use client'

/**
 * Hanzo Mail (`/mail`) — HIP-1430 unified email workspace with mailboxes,
 * Agent Mailboxes (`research@`, `sales@`, `support@`, `engineering@`,
 * `assistant@`, `finance@`), thread list, sanitized message reader, and
 * Compose/Reply drawer with HIP-1452 `202 Pending Approval` handling.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { useIam } from '@hanzo/iam/react'
import { Box, Input, Separator, Skeleton, Text, XStack, YStack } from '@hanzo/ui'
import {
  Archive,
  ArrowLeft,
  Bot,
  FileEdit,
  Inbox as InboxIcon,
  Mail as MailIcon,
  Paperclip,
  PenSquare,
  Plus,
  RefreshCw,
  Reply,
  ReplyAll,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react'
import { Directory } from './Directory'
import { StateCard } from './StateCard'
import { plainly } from './failure'
import { ComposeDrawer, type ComposeInitial } from './mail/ComposeDrawer'
import { AgentMailboxModal } from './mail/AgentMailboxModal'
import {
  AGENT_MAILBOX_PRESETS,
  extractSafeMailBody,
  fetchAgentAddresses,
  fetchMailAccounts,
  fetchMailThread,
  fetchMailThreads,
  formatAgentPreset,
  formatAutonomyBadge,
  MAIL_FOLDERS,
  type AgentMailboxAddress,
  type AgentMailboxPreset,
  type MailAccount,
  type MailFolder,
  type MailMessage,
  type MailThread,
} from './lib/inboxMail'

const FOLDER_ICONS: Record<MailFolder, typeof InboxIcon> = {
  inbox: InboxIcon,
  drafts: FileEdit,
  sent: Send,
  archive: Archive,
  spam: ShieldAlert,
}

function formatMailStamp(ms: number, locale: string): string {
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

function formatFullDate(ms: number, locale: string): string {
  if (!ms) return ''
  return new Date(ms).toLocaleString(locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function SanitizedMessageCard({
  message,
  locale,
}: {
  message: MailMessage
  locale: string
}) {
  const { t } = useI18n()
  const [showQuoted, setShowQuoted] = useState(false)
  const safe = useMemo(() => extractSafeMailBody(message), [message])

  return (
    <YStack
      data-slot="mail-message"
      data-message-id={message.id}
      p="$3.5"
      rounded="$3"
      bg="$panel"
      borderWidth={1}
      borderColor="$edge"
      gap="$2.5"
    >
      <XStack items="flex-start" justify="space-between" gap="$2" flexWrap="wrap">
        <YStack gap="$0.5" minW={0} flex={1}>
          <XStack items="center" gap="$2" flexWrap="wrap">
            <Text fontSize="$3" fontWeight="600" color="$ink">
              {message.from_name || message.from}
            </Text>
            {message.from_name && message.from_name !== message.from ? (
              <Text fontSize="$1" fontFamily="$mono" color="$soft">
                {message.from}
              </Text>
            ) : null}
            {safe.hadSanitizedHtml ? (
              <XStack items="center" gap="$1" px="$1.5" py="$0.5" rounded="$2" bg="$sunken" borderWidth={1} borderColor="$edge">
                <ShieldCheck size={11} color="var(--muted-foreground)" aria-hidden />
                <Text fontSize="$1" color="$faint">
                  {t('Sanitized')}
                </Text>
              </XStack>
            ) : null}
          </XStack>
          {message.to.length > 0 ? (
            <Text fontSize="$1" color="$faint" numberOfLines={2}>
              {t('To')}: {message.to.join(', ')}
              {message.cc && message.cc.length > 0 ? ` · ${t('Cc')}: ${message.cc.join(', ')}` : ''}
            </Text>
          ) : null}
        </YStack>
        {message.created_at ? (
          <Text fontSize="$1" color="$soft" shrink={0}>
            <bdi>{formatFullDate(message.created_at, locale)}</bdi>
          </Text>
        ) : null}
      </XStack>

      <Separator />

      <YStack gap="$2">
        {(safe.body || t('(Empty message)')).split('\n\n').map((para, idx) => (
          <Text key={idx} fontSize="$3" color="$ink" lineHeight="$4">
            {para}
          </Text>
        ))}
      </YStack>

      {safe.quoted ? (
        <YStack gap="$1.5">
          <Box
            render="button"
            {...({ type: 'button' } as object)}
            onClick={() => setShowQuoted((prev) => !prev)}
            self="flex-start"
            px="$2"
            py="$1"
            rounded="$2"
            borderWidth={1}
            borderColor="$edge"
            bg="$sunken"
            cursor="pointer"
            hoverStyle={{ bg: '$hover' }}
          >
            <Text fontSize="$1" color="$soft">
              {showQuoted ? t('Hide quoted text') : t('Show quoted text')}
            </Text>
          </Box>
          {showQuoted ? (
            <YStack
              pl="$3"
              py="$1.5"
              borderInlineStartWidth={2}
              borderColor="$edge"
            >
              <Text fontSize="$2" color="$soft" lineHeight="$3">
                {safe.quoted}
              </Text>
            </YStack>
          ) : null}
        </YStack>
      ) : null}

      {message.attachments && message.attachments.length > 0 ? (
        <XStack gap="$2" flexWrap="wrap" pt="$1">
          {message.attachments.map((att) => (
            <XStack
              key={att.id}
              items="center"
              gap="$1.5"
              px="$2.5"
              py="$1"
              rounded="$2"
              bg="$sunken"
              borderWidth={1}
              borderColor="$edge"
            >
              <Paperclip size={12} color="var(--muted-foreground)" aria-hidden />
              <Text fontSize="$1" color="$ink" numberOfLines={1}>
                {att.filename}
              </Text>
              {att.size_bytes ? (
                <Text fontSize="$1" fontFamily="$mono" color="$faint">
                  {formatBytes(att.size_bytes)}
                </Text>
              ) : null}
            </XStack>
          ))}
        </XStack>
      ) : null}
    </YStack>
  )
}

function MailSkeleton() {
  const { t } = useI18n()
  return (
    <XStack
      role="status"
      aria-busy={true}
      aria-label={t('Loading mail')}
      flex={1}
      minH={0}
      minW={0}
      overflow="hidden"
    >
      <YStack
        display="none"
        $md={{ display: 'flex', width: 240, shrink: 0, borderInlineEndWidth: 1 }}
        borderColor="$edge"
        p="$3"
        gap="$3"
      >
        <Text render="h1" fontSize="$4" fontWeight="600" color="$ink">
          {t('Mail')}
        </Text>
        <Skeleton layout="block" width="100%" height={36} rounded="$3" />
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} layout="block" width="85%" height={24} rounded="$2" />
        ))}
      </YStack>
      <YStack flex={1} minW={0} p="$3" gap="$3">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} layout="block" width="100%" height={56} rounded="$3" />
        ))}
      </YStack>
    </XStack>
  )
}

function ReadingMail({ onNavigate }: { onNavigate?: (to: string) => void }) {
  const { t, locale } = useI18n()
  const [folder, setFolder] = useState<MailFolder>('inbox')
  const [selectedAccount, setSelectedAccount] = useState<string | null>(null)
  const [selectedAgentAddress, setSelectedAgentAddress] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [accounts, setAccounts] = useState<MailAccount[]>([])
  const [agentAddresses, setAgentAddresses] = useState<AgentMailboxAddress[]>([])
  const [threads, setThreads] = useState<MailThread[]>([])
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null)
  const [loadedThread, setLoadedThread] = useState<MailThread | null>(null)
  const [loading, setLoading] = useState(true)
  const [threadLoading, setThreadLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [backendUnavailable, setBackendUnavailable] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [connectOpen, setConnectOpen] = useState(false)
  const [composeOpen, setComposeOpen] = useState(false)
  const [composeInitial, setComposeInitial] = useState<ComposeInitial | null>(null)
  const [agentModalOpen, setAgentModalOpen] = useState(false)
  const [agentModalPreset, setAgentModalPreset] = useState<AgentMailboxPreset | null>(null)
  const [statusBanner, setStatusBanner] = useState<string | null>(null)

  const refreshSidebar = useCallback(async () => {
    try {
      const [accRes, agentRes] = await Promise.all([
        fetchMailAccounts(),
        fetchAgentAddresses(),
      ])
      setAccounts(accRes.accounts)
      setAgentAddresses(agentRes.addresses)
    } catch {
      // Non-fatal sidebar metadata error
    }
  }, [])

  const refreshThreads = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetchMailThreads({
        folder,
        account: selectedAccount,
        agentAddress: selectedAgentAddress,
        query: searchQuery,
      })
      setThreads(res.threads)
      setBackendUnavailable(res.unavailable)
    } catch (err) {
      setError(plainly(err, t('your mail'), t))
    } finally {
      setLoading(false)
    }
  }, [folder, searchQuery, selectedAccount, selectedAgentAddress, t])

  useEffect(() => {
    void refreshSidebar()
  }, [refreshSidebar])

  useEffect(() => {
    void refreshThreads()
  }, [refreshThreads])

  useEffect(() => {
    if (!selectedThreadId) {
      setLoadedThread(null)
      return
    }
    const existing = threads.find((item) => item.id === selectedThreadId) ?? null
    if (existing?.messages && existing.messages.length > 0) {
      setLoadedThread(existing)
      return
    }
    let cancelled = false
    setThreadLoading(true)
    void fetchMailThread(selectedThreadId)
      .then((full) => {
        if (!cancelled) setLoadedThread(full ?? existing)
      })
      .catch(() => {
        if (!cancelled) setLoadedThread(existing)
      })
      .finally(() => {
        if (!cancelled) setThreadLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedThreadId, threads])

  const defaultDomain = useMemo(() => {
    const first = accounts[0]?.address ?? agentAddresses[0]?.address ?? ''
    const at = first.indexOf('@')
    return at > 0 ? first.slice(at + 1) : ''
  }, [accounts, agentAddresses])

  const configuredHandles = useMemo(
    () => new Set(agentAddresses.map((a) => a.handle.toLowerCase())),
    [agentAddresses],
  )

  const openCompose = useCallback((initial?: ComposeInitial) => {
    setComposeInitial(initial ?? null)
    setComposeOpen(true)
  }, [])

  const openReply = useCallback(
    (thread: MailThread, replyAll: boolean) => {
      const lastMsg = thread.messages?.[thread.messages.length - 1]
      const to = lastMsg?.from || thread.participants[0] || ''
      const cc = replyAll && lastMsg?.cc?.length ? lastMsg.cc.join(', ') : ''
      const subject = thread.subject.toLowerCase().startsWith('re:') ? thread.subject : `Re: ${thread.subject}`
      openCompose({
        fromAddress: thread.agent_address ?? thread.account_address ?? undefined,
        to,
        cc,
        subject,
        threadId: thread.id,
        inReplyTo: lastMsg?.id,
      })
    },
    [openCompose],
  )

  const sidebarContent = (
    <YStack flex={1} minH={0} overflowY="auto" overflowX="hidden" p="$2.5" gap="$3">
      <Box
        render="button"
        {...({ type: 'button' } as object)}
        data-slot="mail-compose-button"
        onClick={() => {
          setMobileMenuOpen(false)
          openCompose({
            fromAddress: selectedAgentAddress ?? selectedAccount ?? undefined,
          })
        }}
        width="100%"
        px="$3"
        py="$2"
        $max-sm={{ minH: 44 }}
        rounded="$3"
        bg="var(--accent)"
        borderWidth={1}
        borderColor="var(--border-strong)"
        cursor="pointer"
        hoverStyle={{ opacity: 0.92 }}
        focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
      >
        <XStack items="center" justify="center" gap="$2">
          <PenSquare size={14} color="var(--accent-foreground)" aria-hidden />
          <Text fontSize="$2" fontWeight="600" color="var(--accent-foreground)">
            {t('Compose')}
          </Text>
        </XStack>
      </Box>

      {/* Mailboxes */}
      <YStack gap="$1" role="navigation" aria-label={t('Mailboxes')}>
        <Text fontSize="$1" fontWeight="600" color="$faint" px="$2">
          {t('Mailboxes')}
        </Text>
        {MAIL_FOLDERS.map((item) => {
          const Icon = FOLDER_ICONS[item.id]
          const active = folder === item.id && !selectedAgentAddress
          return (
            <Box
              key={item.id}
              render="button"
              {...({ type: 'button', 'aria-current': active ? 'page' : undefined } as object)}
              data-slot={`mail-folder-${item.id}`}
              onClick={() => {
                setFolder(item.id)
                setSelectedAgentAddress(null)
                setSelectedThreadId(null)
                setMobileMenuOpen(false)
              }}
              width="100%"
              px="$2.5"
              py="$1.5"
              $max-sm={{ minH: 40 }}
              rounded="$2"
              borderWidth={0}
              bg={active ? '$raised' : 'transparent'}
              cursor="pointer"
              hoverStyle={{ bg: active ? '$raised' : '$hover' }}
              focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
            >
              <XStack items="center" gap="$2">
                <Icon size={14} color={active ? 'var(--foreground)' : 'var(--muted-foreground)'} aria-hidden />
                <Text fontSize="$2" fontWeight={active ? '600' : '400'} color={active ? '$ink' : '$soft'} flex={1} text="start">
                  {t(item.label)}
                </Text>
              </XStack>
            </Box>
          )
        })}
      </YStack>

      <Separator />

      {/* Accounts */}
      <YStack gap="$1.5">
        <XStack items="center" justify="space-between" px="$2">
          <Text fontSize="$1" fontWeight="600" color="$faint">
            {t('Accounts')}
          </Text>
          <Box
            render="button"
            {...({ type: 'button' } as object)}
            aria-label={t('Connect mail account')}
            onClick={() => setConnectOpen(true)}
            p="$1"
            rounded="$2"
            bg="transparent"
            cursor="pointer"
            hoverStyle={{ bg: '$hover' }}
          >
            <Plus size={13} color="var(--muted-foreground)" aria-hidden />
          </Box>
        </XStack>
        {accounts.length === 0 ? (
          <Box
            render="button"
            {...({ type: 'button' } as object)}
            onClick={() => setConnectOpen(true)}
            width="100%"
            px="$2.5"
            py="$1.5"
            rounded="$2"
            borderWidth={1}
            borderColor="$edge"
            bg="transparent"
            cursor="pointer"
            hoverStyle={{ bg: '$hover' }}
          >
            <XStack items="center" gap="$1.5">
              <MailIcon size={13} color="var(--muted-foreground)" aria-hidden />
              <Text fontSize="$2" color="$soft" text="start">
                {t('Connect account')}
              </Text>
            </XStack>
          </Box>
        ) : (
          accounts.map((acc) => {
            const active = selectedAccount === acc.address
            return (
              <Box
                key={acc.id}
                render="button"
                {...({ type: 'button' } as object)}
                onClick={() => {
                  setSelectedAccount(active ? null : acc.address)
                  setSelectedAgentAddress(null)
                  setMobileMenuOpen(false)
                }}
                width="100%"
                px="$2.5"
                py="$1.5"
                rounded="$2"
                bg={active ? '$raised' : 'transparent'}
                cursor="pointer"
                hoverStyle={{ bg: active ? '$raised' : '$hover' }}
              >
                <YStack items="flex-start" gap="$0.5">
                  <Text fontSize="$2" fontWeight={active ? '600' : '400'} color={active ? '$ink' : '$soft'} numberOfLines={1}>
                    {acc.display_name || acc.address}
                  </Text>
                  <Text fontSize="$1" fontFamily="$mono" color="$faint" numberOfLines={1}>
                    {acc.address}
                  </Text>
                </YStack>
              </Box>
            )
          })
        )}
      </YStack>

      <Separator />

      {/* Agent Mailboxes (/v1/notify/mail/agent-addresses + presets) */}
      <YStack data-slot="mail-agent-mailboxes" gap="$1.5">
        <XStack items="center" justify="space-between" px="$2">
          <XStack items="center" gap="$1.5">
            <Bot size={13} color="var(--muted-foreground)" aria-hidden />
            <Text fontSize="$1" fontWeight="600" color="$faint">
              {t('Agent Mailboxes')}
            </Text>
          </XStack>
          <Box
            render="button"
            {...({ type: 'button' } as object)}
            data-slot="mail-add-agent-address"
            aria-label={t('Add agent mailbox')}
            onClick={() => {
              setAgentModalPreset(null)
              setAgentModalOpen(true)
            }}
            p="$1"
            rounded="$2"
            bg="transparent"
            cursor="pointer"
            hoverStyle={{ bg: '$hover' }}
          >
            <Plus size={13} color="var(--foreground)" aria-hidden />
          </Box>
        </XStack>

        {/* Active configured agent addresses from backend */}
        {agentAddresses.map((addr) => {
          const active = selectedAgentAddress === addr.address
          return (
            <Box
              key={addr.id}
              render="button"
              {...({ type: 'button' } as object)}
              data-slot={`mail-agent-active-${addr.handle}`}
              onClick={() => {
                setSelectedAgentAddress(active ? null : addr.address)
                setSelectedAccount(null)
                setSelectedThreadId(null)
                setMobileMenuOpen(false)
              }}
              width="100%"
              px="$2.5"
              py="$2"
              rounded="$2"
              borderWidth={1}
              borderColor={active ? 'var(--border-strong)' : '$edge'}
              bg={active ? '$raised' : 'transparent'}
              cursor="pointer"
              hoverStyle={{ bg: active ? '$raised' : '$hover' }}
            >
              <YStack items="flex-start" gap="$1" width="100%">
                <XStack width="100%" items="center" justify="space-between" gap="$1">
                  <Text fontSize="$2" fontFamily="$mono" fontWeight="600" color="$ink" numberOfLines={1}>
                    {addr.address}
                  </Text>
                  {addr.unread_count && addr.unread_count > 0 ? (
                    <Text fontSize="$1" fontFamily="$mono" color="$ink">
                      {addr.unread_count}
                    </Text>
                  ) : null}
                </XStack>
                <XStack px="$1.5" py="$0.5" rounded="$1" bg="$sunken" borderWidth={1} borderColor="$edge">
                  <Text fontSize="$1" color="$soft" numberOfLines={1}>
                    {formatAutonomyBadge(addr.autonomy_policy)}
                  </Text>
                </XStack>
              </YStack>
            </Box>
          )
        })}

        {/* Remaining canonical presets available for one-click provisioning */}
        {AGENT_MAILBOX_PRESETS.filter((p) => !configuredHandles.has(p.handle)).map((preset) => {
          const formatted = formatAgentPreset(preset, defaultDomain)
          return (
            <Box
              key={preset.handle}
              render="button"
              {...({ type: 'button' } as object)}
              data-slot={`mail-agent-preset-${preset.handle}`}
              onClick={() => {
                setAgentModalPreset(preset)
                setAgentModalOpen(true)
              }}
              width="100%"
              px="$2.5"
              py="$2"
              rounded="$2"
              borderWidth={1}
              borderColor="$edge"
              bg="transparent"
              cursor="pointer"
              hoverStyle={{ bg: '$hover', borderColor: 'var(--border-strong)' }}
            >
              <YStack items="flex-start" gap="$1" width="100%">
                <XStack width="100%" items="center" justify="space-between" gap="$1">
                  <Text fontSize="$2" fontFamily="$mono" color="$soft" numberOfLines={1}>
                    {formatted.addressLabel}
                  </Text>
                  <Text fontSize="$1" color="$faint">
                    {t('Setup')}
                  </Text>
                </XStack>
                <Text fontSize="$1" color="$faint" numberOfLines={1} text="start">
                  {formatted.autonomyBadge}
                </Text>
              </YStack>
            </Box>
          )
        })}
      </YStack>
    </YStack>
  )

  return (
    <YStack data-slot="hanzo-mail" flex={1} minH={0} minW={0} overflow="hidden" position="relative">
      {/* Top header */}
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
        bg="$panel"
      >
        <XStack items="center" gap="$2" minW={0}>
          <Box
            render="button"
            {...({ type: 'button' } as object)}
            aria-label={t('Toggle mailboxes')}
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            display="flex"
            $md={{ display: 'none' }}
            p="$1.5"
            rounded="$2"
            borderWidth={1}
            borderColor="$edge"
            bg="transparent"
            cursor="pointer"
          >
            <SlidersHorizontal size={14} color="var(--foreground)" aria-hidden />
          </Box>
          <Text render="h1" fontSize="$4" fontWeight="600" color="$ink" numberOfLines={1}>
            {t('Mail')}
          </Text>
          {selectedAgentAddress ? (
            <XStack px="$2" py="$0.5" rounded="$2" bg="$raised" borderWidth={1} borderColor="$edge">
              <Text fontSize="$1" fontFamily="$mono" color="$ink">
                {selectedAgentAddress}
              </Text>
            </XStack>
          ) : null}
        </XStack>

        <XStack items="center" gap="$2" flex={1} maxW={420} minW={160}>
          <XStack flex={1} items="center" gap="$1.5" px="$2.5" rounded="$3" borderWidth={1} borderColor="$edge" bg="$sunken">
            <Search size={13} color="var(--muted-foreground)" aria-hidden />
            <Input
              aria-label={t('Search mail')}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder={t('Search mail…')}
              borderWidth={0}
              bg="transparent"
              flex={1}
              fontSize="$2"
              py="$1.5"
            />
          </XStack>
          <Box
            render="button"
            {...({ type: 'button' } as object)}
            aria-label={t('Refresh mail')}
            onClick={() => void refreshThreads()}
            p="$1.5"
            rounded="$3"
            borderWidth={1}
            borderColor="$edge"
            bg="transparent"
            cursor="pointer"
            hoverStyle={{ bg: '$hover' }}
          >
            <RefreshCw size={14} color="var(--foreground)" aria-hidden />
          </Box>
          {onNavigate ? (
            <Box
              render="button"
              {...({ type: 'button' } as object)}
              data-slot="mail-open-inbox"
              onClick={() => onNavigate('/inbox')}
              px="$2.5"
              py="$1.5"
              rounded="$3"
              borderWidth={1}
              borderColor="$edge"
              bg="transparent"
              cursor="pointer"
              hoverStyle={{ bg: '$hover' }}
            >
              <Text fontSize="$2" fontWeight="500" color="$ink">
                {t('Inbox')}
              </Text>
            </Box>
          ) : null}
        </XStack>
      </XStack>

      {statusBanner ? (
        <XStack
          role="status"
          px="$3"
          py="$2"
          items="center"
          justify="space-between"
          gap="$2"
          borderBottomWidth={1}
          borderColor="$edge"
          bg="$sunken"
        >
          <Text fontSize="$2" color="$ink">
            {statusBanner}
          </Text>
          <Box
            render="button"
            {...({ type: 'button' } as object)}
            onClick={() => setStatusBanner(null)}
            px="$2"
            py="$0.5"
            rounded="$2"
            bg="transparent"
            cursor="pointer"
            hoverStyle={{ bg: '$hover' }}
          >
            <Text fontSize="$1" color="$soft">
              {t('Dismiss')}
            </Text>
          </Box>
        </XStack>
      ) : null}

      {/* Mobile mailboxes panel */}
      {mobileMenuOpen ? (
        <YStack
          display="flex"
          $md={{ display: 'none' }}
          maxH={340}
          borderBottomWidth={1}
          borderColor="$edge"
          bg="$panel"
        >
          {sidebarContent}
        </YStack>
      ) : null}

      {/* Main three-column layout */}
      <XStack flex={1} minH={0} minW={0} overflow="hidden">
        {/* Left Mailboxes & Agent Mailboxes sidebar (tablet/desktop) */}
        <YStack
          display="none"
          $md={{ display: 'flex', width: 244, shrink: 0, borderInlineEndWidth: 1 }}
          minH={0}
          borderColor="$edge"
          bg="$panel"
        >
          {sidebarContent}
        </YStack>

        {/* Middle Thread List */}
        <YStack
          display={loadedThread ? 'none' : 'flex'}
          $lg={{ display: 'flex', width: 340, flex: 0, shrink: 0, borderInlineEndWidth: 1 }}
          flex={1}
          minW={0}
          minH={0}
          borderColor="$edge"
        >
          {loading && threads.length === 0 ? (
            <YStack p="$3" gap="$2.5">
              {[0, 1, 2, 3, 4].map((i) => (
                <Skeleton key={i} layout="block" width="100%" height={58} rounded="$3" />
              ))}
            </YStack>
          ) : error ? (
            <StateCard
              kind="error"
              title={t('Could not load mail')}
              detail={error}
              actionLabel={t('Retry')}
              onAction={() => void refreshThreads()}
              dataSlot="mail-error"
            />
          ) : threads.length === 0 ? (
            <StateCard
              kind="empty"
              title={backendUnavailable ? t('Mail server not connected') : t('No messages in {folder}', { folder: t(MAIL_FOLDERS.find((f) => f.id === folder)?.label ?? folder) })}
              detail={
                backendUnavailable
                  ? t('Connect a Hanzo Mail backend or external mail account to sync threads, drafts, and agent mailboxes.')
                  : t('Compose a message, configure an Agent Mailbox preset, or connect an existing account.')
              }
              action={
                <XStack gap="$2" flexWrap="wrap" justify="center">
                  <Box
                    render="button"
                    {...({ type: 'button' } as object)}
                    onClick={() => openCompose()}
                    px="$3"
                    py="$1.5"
                    rounded="$3"
                    bg="var(--accent)"
                    borderWidth={1}
                    borderColor="var(--border-strong)"
                    cursor="pointer"
                  >
                    <Text fontSize="$2" fontWeight="600" color="var(--accent-foreground)">
                      {t('Compose')}
                    </Text>
                  </Box>
                  <Box
                    render="button"
                    {...({ type: 'button' } as object)}
                    onClick={() => setConnectOpen(true)}
                    px="$3"
                    py="$1.5"
                    rounded="$3"
                    borderWidth={1}
                    borderColor="$edge"
                    bg="transparent"
                    cursor="pointer"
                    hoverStyle={{ bg: '$hover' }}
                  >
                    <Text fontSize="$2" color="$ink">
                      {t('Connect account')}
                    </Text>
                  </Box>
                </XStack>
              }
              dataSlot="mail-empty"
            />
          ) : (
            <YStack flex={1} minH={0} overflowY="auto" overflowX="hidden">
              {threads.map((thread) => {
                const active = thread.id === selectedThreadId
                return (
                  <Box
                    key={thread.id}
                    render="button"
                    {...({ type: 'button', 'aria-current': active ? 'true' : undefined } as object)}
                    data-slot="mail-thread-row"
                    data-thread-id={thread.id}
                    onClick={() => setSelectedThreadId(thread.id)}
                    display="block"
                    width="100%"
                    minH={68}
                    borderWidth={0}
                    borderBottomWidth={1}
                    borderColor="$edge"
                    bg={active ? '$raised' : 'transparent'}
                    cursor="pointer"
                    hoverStyle={{ bg: active ? '$raised' : '$hover' }}
                    focusVisibleStyle={{
                      outlineWidth: 2,
                      outlineStyle: 'solid',
                      outlineColor: 'var(--ring)',
                      outlineOffset: -2,
                    }}
                  >
                    <YStack p="$3" gap="$1" items="flex-start" width="100%">
                      <XStack width="100%" items="baseline" justify="space-between" gap="$2">
                        <Text
                          fontSize="$2"
                          fontWeight={thread.unread ? '700' : '500'}
                          color="$ink"
                          numberOfLines={1}
                          flex={1}
                          text="start"
                        >
                          {thread.participants.join(', ') || t('Unknown sender')}
                        </Text>
                        <Text fontSize="$1" color="$soft" shrink={0}>
                          <bdi>{formatMailStamp(thread.updated_at, locale)}</bdi>
                        </Text>
                      </XStack>
                      <Text
                        fontSize="$3"
                        fontWeight={thread.unread ? '600' : '500'}
                        color="$ink"
                        numberOfLines={1}
                        text="start"
                      >
                        {thread.subject}
                      </Text>
                      <XStack width="100%" items="center" gap="$1.5">
                        {thread.pending_approval_id ? (
                          <XStack px="$1.5" py="$0.5" rounded="$1" bg="$sunken" borderWidth={1} borderColor="var(--border-strong)">
                            <Text fontSize="$1" fontWeight="600" color="$ink">
                              {t('Pending approval')}
                            </Text>
                          </XStack>
                        ) : null}
                        <Text fontSize="$2" color="$soft" numberOfLines={1} flex={1} text="start">
                          {thread.snippet}
                        </Text>
                      </XStack>
                    </YStack>
                  </Box>
                )
              })}
            </YStack>
          )}
        </YStack>

        {/* Right Sanitized Message Reader */}
        <YStack
          display={loadedThread ? 'flex' : 'none'}
          $lg={{ display: 'flex' }}
          flex={1}
          minW={0}
          minH={0}
        >
          {loadedThread ? (
            <>
              <XStack
                minH={52}
                px="$4"
                $max-sm={{ px: '$3' }}
                py="$2.5"
                items="center"
                justify="space-between"
                gap="$2"
                borderBottomWidth={1}
                borderColor="$edge"
                bg="$panel"
              >
                <XStack items="center" gap="$2" minW={0} flex={1}>
                  <Box
                    render="button"
                    {...({ type: 'button' } as object)}
                    aria-label={t('Back to threads')}
                    onClick={() => setSelectedThreadId(null)}
                    display="flex"
                    $lg={{ display: 'none' }}
                    p="$1.5"
                    rounded="$2"
                    bg="transparent"
                    cursor="pointer"
                    hoverStyle={{ bg: '$hover' }}
                  >
                    <ArrowLeft size={15} color="var(--foreground)" aria-hidden />
                  </Box>
                  <YStack minW={0} flex={1}>
                    <Text fontSize="$4" fontWeight="600" color="$ink" numberOfLines={1}>
                      {loadedThread.subject}
                    </Text>
                    <Text fontSize="$1" color="$soft" numberOfLines={1}>
                      {loadedThread.participants.join(', ')}
                    </Text>
                  </YStack>
                </XStack>

                <XStack items="center" gap="$1.5" shrink={0}>
                  <Box
                    render="button"
                    {...({ type: 'button' } as object)}
                    data-slot="mail-reply"
                    onClick={() => openReply(loadedThread, false)}
                    px="$2.5"
                    py="$1.5"
                    rounded="$3"
                    borderWidth={1}
                    borderColor="var(--border-strong)"
                    bg="transparent"
                    cursor="pointer"
                    hoverStyle={{ bg: '$hover' }}
                  >
                    <XStack items="center" gap="$1.5">
                      <Reply size={13} color="var(--foreground)" aria-hidden />
                      <Text fontSize="$2" fontWeight="500" color="$ink">
                        {t('Reply')}
                      </Text>
                    </XStack>
                  </Box>
                  <Box
                    render="button"
                    {...({ type: 'button' } as object)}
                    data-slot="mail-reply-all"
                    onClick={() => openReply(loadedThread, true)}
                    px="$2.5"
                    py="$1.5"
                    rounded="$3"
                    borderWidth={1}
                    borderColor="$edge"
                    bg="transparent"
                    cursor="pointer"
                    hoverStyle={{ bg: '$hover' }}
                  >
                    <XStack items="center" gap="$1.5">
                      <ReplyAll size={13} color="var(--foreground)" aria-hidden />
                      <Text fontSize="$2" color="$ink">
                        {t('Reply all')}
                      </Text>
                    </XStack>
                  </Box>
                </XStack>
              </XStack>

              <YStack flex={1} minH={0} overflowY="auto" overflowX="hidden" p="$4" $max-sm={{ p: '$3' }} gap="$3">
                {threadLoading ? (
                  <YStack gap="$3">
                    <Skeleton layout="block" width="100%" height={120} rounded="$3" />
                    <Skeleton layout="block" width="100%" height={90} rounded="$3" />
                  </YStack>
                ) : loadedThread.messages && loadedThread.messages.length > 0 ? (
                  loadedThread.messages.map((msg) => (
                    <SanitizedMessageCard key={msg.id} message={msg} locale={locale} />
                  ))
                ) : (
                  <SanitizedMessageCard
                    message={{
                      id: `${loadedThread.id}-summary`,
                      thread_id: loadedThread.id,
                      from: loadedThread.participants[0] || t('Unknown sender'),
                      to: [],
                      subject: loadedThread.subject,
                      text_body: loadedThread.snippet,
                      created_at: loadedThread.updated_at,
                    }}
                    locale={locale}
                  />
                )}
              </YStack>
            </>
          ) : (
            <StateCard
              kind="empty"
              title={t('Select a thread')}
              detail={t('Choose a conversation to read sanitized messages, or press Compose to draft a new email.')}
              actionLabel={t('Compose')}
              onAction={() => openCompose()}
              dataSlot="mail-reader-empty"
            />
          )}
        </YStack>
      </XStack>

      {/* Compose / Reply Drawer */}
      <ComposeDrawer
        open={composeOpen}
        initial={composeInitial}
        accounts={accounts}
        agentAddresses={agentAddresses}
        onClose={() => setComposeOpen(false)}
        onSavedDraft={() => {
          if (folder === 'drafts') void refreshThreads()
        }}
        onSent={(res) => {
          if (res.status === 'pending_approval') {
            setStatusBanner(t('Outbound message queued for HIP-1452 approval (ID: {id}).', { id: res.approval_id }))
          } else {
            setStatusBanner(t('Message sent.'))
          }
          void refreshThreads()
        }}
        onOpenApprovals={onNavigate ? () => {
          setComposeOpen(false)
          onNavigate('/inbox?filter=approvals')
        } : undefined}
      />

      {/* Agent Mailbox modal */}
      <AgentMailboxModal
        open={agentModalOpen}
        initialPreset={agentModalPreset}
        defaultDomain={defaultDomain}
        onClose={() => setAgentModalOpen(false)}
        onCreated={(created) => {
          setAgentAddresses((prev) => [...prev.filter((a) => a.handle !== created.handle), created])
          setStatusBanner(t('Provisioned agent mailbox {address}.', { address: created.address }))
        }}
      />

      <Directory open={connectOpen} onClose={() => setConnectOpen(false)} tab="channels" />
    </YStack>
  )
}

export function Mail({ onNavigate }: { onNavigate?: (to: string) => void } = {}) {
  const { isLoading } = useIam()
  if (isLoading) return <MailSkeleton />
  return <ReadingMail onNavigate={onNavigate} />
}

export default Mail
