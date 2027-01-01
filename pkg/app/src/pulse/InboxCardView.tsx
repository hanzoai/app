'use client'

import { useState, type ReactNode } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { Box, Text, XStack, YStack } from '@hanzo/ui'
import {
  Bot,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  PauseCircle,
  Pencil,
  ShieldAlert,
  User,
  XCircle,
} from 'lucide-react'
import { toApprovalEvidence, type InboxAction, type InboxCard } from '../lib/pulse'
import type { ApprovalDecisionResult, ApprovalRevisionResult } from '../lib/inboxMail'
import { ApprovalCard } from '../inbox/ApprovalCard'
import { BAD } from '../lib/mix'

function formatTimestamp(ms: number, locale: string): string {
  if (!ms) return ''
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  return d.toLocaleString(
    locale,
    sameDay ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
  )
}

function kindLabel(kind: InboxCard['kind'], t: (k: string) => string): string {
  if (kind === 'decision') return t('Decision')
  if (kind === 'todo') return t('To-do')
  return t('Read')
}

function stateLabel(card: InboxCard, t: (k: string) => string): string {
  if (card.kind === 'read') {
    return card.unread ? t('Unread') : t('Read')
  }
  switch (card.state) {
    case 'approved':
      return t('Approved')
    case 'denied':
      return t('Denied')
    case 'superseded':
      return t('Superseded')
    case 'completed':
      return t('Completed')
    case 'expired':
      return t('Expired')
    default:
      return card.bucket === 'held' ? t('Held') : t('Needs you')
  }
}

function ActionButton({
  slot,
  variant = 'outline',
  disabled = false,
  busy = false,
  onClick,
  children,
}: {
  slot: string
  variant?: 'primary' | 'outline'
  disabled?: boolean
  busy?: boolean
  onClick: () => void
  children: ReactNode
}) {
  const isPrimary = variant === 'primary'
  return (
    <Box
      render={<button type="button" disabled={disabled} />}
      data-slot={slot}
      aria-busy={busy || undefined}
      onClick={onClick}
      display="inline-flex"
      items="center"
      justify="center"
      gap="$1.5"
      minH={32}
      $max-sm={{ minH: 40 }}
      px="$3"
      py="$1.5"
      rounded="$3"
      borderWidth={1}
      borderColor={isPrimary ? '$ink' : 'var(--border-strong)'}
      bg={isPrimary ? '$ink' : 'transparent'}
      opacity={disabled ? 0.55 : 1}
      cursor={disabled ? 'default' : 'pointer'}
      transition="quickest"
      hoverStyle={disabled ? undefined : { bg: isPrimary ? '$ink' : '$hover', opacity: isPrimary ? 0.9 : 1 }}
      focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
    >
      <Text fontSize="$2" fontWeight="500" color={isPrimary ? '$background' : '$ink'} display="inline-flex" items="center" gap="$1.5">
        {children}
      </Text>
    </Box>
  )
}

export interface InboxCardViewProps {
  card: InboxCard
  busy?: boolean
  error?: string
  highlighted?: boolean
  compact?: boolean
  onAction: (card: InboxCard, action: InboxAction) => void | Promise<unknown>
  onRevised?: (originalId: string, revision: ApprovalRevisionResult) => void
  onDecided?: (card: InboxCard, result: ApprovalDecisionResult) => void
  onNavigate?: (href: string) => void
}

/**
 * Shared Decision / To-do / Read card rendered inside Home (Pulse), Inbox (`/inbox`),
 * Approvals (`/approvals`), and Briefing (`/briefing`).
 *
 * Keeps `Unread` strictly distinct from `Unapproved` and disables controls while
 * an idempotent action is in flight or after expiration/resolution.
 * Decision cards with proposed payloads expand the converged HIP-1452 `ApprovalCard`
 * so payload edits always submit a new policy-reviewed revision (`POST /v1/autopilot/inbox`)
 * rather than approving an unseen mutation in place.
 */
export function InboxCardView({
  card,
  busy = false,
  error,
  highlighted = false,
  compact = false,
  onAction,
  onRevised,
  onDecided,
  onNavigate,
}: InboxCardViewProps) {
  const { t, locale } = useI18n()
  const [inspectApproval, setInspectApproval] = useState(false)
  const isPendingDecision = card.kind === 'decision' && card.state === 'pending'
  const isPendingTodo = card.kind === 'todo' && card.state === 'pending'
  const isUnreadRead = card.kind === 'read' && Boolean(card.unread)
  const canInspectApproval = !compact && card.kind === 'decision' && card.source === 'approval' && isPendingDecision

  const KindIcon = card.kind === 'decision' ? ShieldAlert : card.kind === 'todo' ? CheckCircle2 : FileText
  const OriginIcon = card.origin.kind === 'human' ? User : Bot

  const openLink = (href: string) => {
    if (/^https?:\/\//.test(href)) {
      if (typeof window !== 'undefined') window.open(href, '_blank', 'noopener,noreferrer')
      return
    }
    if (onNavigate) onNavigate(href)
    else if (typeof window !== 'undefined') window.location.assign(href)
  }

  return (
    <YStack
      data-slot="inbox-card"
      data-card-id={card.id}
      data-card-kind={card.kind}
      data-card-bucket={card.bucket}
      data-card-state={card.state}
      gap={compact ? '$2' : '$2.5'}
      p={compact ? '$3' : '$4'}
      rounded="$4"
      borderWidth={1}
      borderColor={highlighted ? 'var(--ring)' : '$edge'}
      bg="var(--surface-card)"
      minW={0}
      transition="quickest"
      hoverStyle={{ borderColor: 'var(--border-strong)' }}
    >
      {/* Header: kind badge, status badge, timestamp */}
      <XStack items="center" justify="space-between" gap="$2" flexWrap="wrap">
        <XStack items="center" gap="$1.5" flexWrap="wrap" minW={0}>
          <XStack
            data-slot="inbox-card-kind"
            items="center"
            gap="$1"
            px="$2"
            py="$0.5"
            rounded="$10"
            bg="$raised"
            borderWidth={1}
            borderColor="$edge"
          >
            <KindIcon size={12} color="var(--foreground)" aria-hidden />
            <Text fontSize="$1" fontWeight="600" color="$ink">
              {kindLabel(card.kind, t)}
            </Text>
          </XStack>
          <XStack
            data-slot="inbox-card-status"
            items="center"
            px="$2"
            py="$0.5"
            rounded="$10"
            bg="transparent"
            borderWidth={1}
            borderColor="$edge"
          >
            <Text fontSize="$1" fontWeight="500" color={card.state === 'expired' || card.state === 'denied' ? BAD : '$soft'}>
              {stateLabel(card, t)}
            </Text>
          </XStack>
          {card.clause ? (
            <Text data-i18n-ltr fontSize="$1" color="$soft" numberOfLines={1}>
              {card.clause}
            </Text>
          ) : null}
        </XStack>

        {card.updatedAt || card.createdAt ? (
          <Text fontSize="$1" color="$soft">
            <bdi>{formatTimestamp(card.updatedAt || card.createdAt, locale)}</bdi>
          </Text>
        ) : null}
      </XStack>

      {/* Title & summary */}
      <YStack gap="$1" minW={0}>
        <Text fontSize={compact ? '$3' : '$4'} fontWeight="600" color="$ink" lineHeight="$4">
          {card.title}
        </Text>
        {card.summary ? (
          <Text fontSize="$2" color="$soft" lineHeight="$3" numberOfLines={compact ? 2 : 4}>
            {card.summary}
          </Text>
        ) : null}
        {card.why ? (
          <Text fontSize="$2" color="$ink" lineHeight="$3">
            {card.why}
          </Text>
        ) : null}
      </YStack>

      {/* Metadata strip: origin agent/human, org, session/task/run IDs */}
      <XStack data-slot="inbox-card-meta" items="center" gap="$2.5" flexWrap="wrap">
        <XStack items="center" gap="$1">
          <OriginIcon size={12} color="var(--muted-foreground)" aria-hidden />
          <Text fontSize="$1" color="$soft">
            {card.origin.name}
          </Text>
        </XStack>
        {card.org ? (
          <Text data-i18n-ltr fontSize="$1" color="$soft">
            {t('Org: {org}', { org: card.org })}
          </Text>
        ) : null}
        {card.sessionId ? (
          <Text data-i18n-ltr fontSize="$1" color="$soft">
            {t('Session: {id}', { id: card.sessionId })}
          </Text>
        ) : null}
        {card.taskId ? (
          <Text data-i18n-ltr fontSize="$1" color="$soft">
            {t('Task: {id}', { id: card.taskId })}
          </Text>
        ) : null}
        {card.runId ? (
          <Text data-i18n-ltr fontSize="$1" color="$soft">
            {t('Run: {id}', { id: card.runId })}
          </Text>
        ) : null}
        {card.expiresAt ? (
          <XStack items="center" gap="$1">
            <Clock size={11} color="var(--muted-foreground)" aria-hidden />
            <Text fontSize="$1" color="$soft">
              {t('Expires {when}', { when: formatTimestamp(card.expiresAt, locale) })}
            </Text>
          </XStack>
        ) : null}
      </XStack>

      {/* Scope / Risk / Cost / Policy / Revision disclosure for Decision cards */}
      {!compact && (card.scope || card.risk || card.cost || card.revision || card.policyVersion) ? (
        <XStack
          data-slot="inbox-card-scope"
          gap="$3"
          flexWrap="wrap"
          px="$2.5"
          py="$2"
          rounded="$3"
          bg="$panel"
          borderWidth={1}
          borderColor="$edge"
        >
          {card.scope ? (
            <Text fontSize="$1" color="$ink">
              {t('Scope: {value}', { value: card.scope })}
            </Text>
          ) : null}
          {card.risk ? (
            <Text fontSize="$1" color="$ink">
              {t('Risk: {value}', { value: card.risk })}
            </Text>
          ) : null}
          {card.cost ? (
            <Text fontSize="$1" color="$ink">
              {t('Cost: {value}', { value: card.cost })}
            </Text>
          ) : null}
          {card.policyVersion ? (
            <Text data-i18n-ltr fontSize="$1" color="$soft">
              {t('Policy: v{v}', { v: card.policyVersion })}
            </Text>
          ) : null}
          {card.revision ? (
            <Text data-i18n-ltr fontSize="$1" color="$soft">
              {t('Rev: {rev}', { rev: card.revision.slice(0, 12) })}
            </Text>
          ) : null}
        </XStack>
      ) : null}

      {/* Recommended action (advisory only) */}
      {card.recommendedAction ? (
        <Text data-slot="inbox-card-recommended" fontSize="$2" color="$soft">
          {t('Recommended: {action}', { action: card.recommendedAction })}
        </Text>
      ) : null}

      {/* Evidence links */}
      {card.evidence.length > 0 ? (
        <XStack data-slot="inbox-card-evidence" items="center" gap="$2" flexWrap="wrap">
          {card.evidence.map((ev) => (
            <Box
              key={ev.href}
              render={<button type="button" />}
              data-slot="inbox-evidence-link"
              aria-label={ev.label}
              onClick={() => openLink(ev.href)}
              display="inline-flex"
              items="center"
              gap="$1"
              px="$2"
              py="$1"
              rounded="$2"
              borderWidth={1}
              borderColor="$edge"
              bg="transparent"
              cursor="pointer"
              hoverStyle={{ bg: '$hover', borderColor: 'var(--border-strong)' }}
              focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
            >
              <ExternalLink size={11} color="var(--muted-foreground)" aria-hidden />
              <Text fontSize="$1" color="$ink">
                {ev.label}
              </Text>
            </Box>
          ))}
        </XStack>
      ) : null}

      {/* Inline HIP-1452 ApprovalCard panel when inspecting or revising payload */}
      {inspectApproval && canInspectApproval ? (
        <ApprovalCard
          approval={toApprovalEvidence(card)}
          onDecided={(result) => {
            setInspectApproval(false)
            onDecided?.(card, result)
          }}
          onRevised={(revision) => {
            setInspectApproval(false)
            onRevised?.(card.id, revision)
          }}
        />
      ) : null}

      {/* Action bar: scoped, idempotent mutations */}
      {(isPendingDecision && !inspectApproval) || isPendingTodo || isUnreadRead ? (
        <XStack data-slot="inbox-card-actions" items="center" gap="$2" flexWrap="wrap" pt="$1">
          {isPendingDecision && !inspectApproval ? (
            <>
              <ActionButton
                slot="action-approve"
                variant="primary"
                disabled={busy}
                busy={busy}
                onClick={() => void onAction(card, 'approve')}
              >
                <Check size={13} aria-hidden />
                {busy ? t('Submitting…') : t('Approve')}
              </ActionButton>
              {canInspectApproval ? (
                <ActionButton
                  slot="action-revise"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setInspectApproval(true)}
                >
                  <Pencil size={13} aria-hidden />
                  {t('Edit & Resubmit')}
                </ActionButton>
              ) : null}
              <ActionButton
                slot="action-deny"
                variant="outline"
                disabled={busy}
                busy={busy}
                onClick={() => void onAction(card, 'deny')}
              >
                <XCircle size={13} aria-hidden />
                {t('Deny')}
              </ActionButton>
            </>
          ) : null}

          {isPendingTodo ? (
            <>
              <ActionButton
                slot="action-complete"
                variant="primary"
                disabled={busy}
                busy={busy}
                onClick={() => void onAction(card, 'complete')}
              >
                <Check size={13} aria-hidden />
                {busy ? t('Updating…') : t('Complete')}
              </ActionButton>
              {card.bucket !== 'held' ? (
                <ActionButton
                  slot="action-hold"
                  variant="outline"
                  disabled={busy}
                  busy={busy}
                  onClick={() => void onAction(card, 'hold')}
                >
                  <PauseCircle size={13} aria-hidden />
                  {t('Hold')}
                </ActionButton>
              ) : null}
            </>
          ) : null}

          {isUnreadRead ? (
            <ActionButton
              slot="action-acknowledge"
              variant="outline"
              disabled={busy}
              busy={busy}
              onClick={() => void onAction(card, 'acknowledge')}
            >
              <Check size={13} aria-hidden />
              {t('Mark read')}
            </ActionButton>
          ) : null}
        </XStack>
      ) : null}

      {card.decidedBy ? (
        <Text fontSize="$1" color="$soft">
          {t('Decided by {who}', { who: card.decidedBy })}
        </Text>
      ) : null}

      {error ? (
        <Text role="alert" data-slot="inbox-card-error" fontSize="$2" color={BAD}>
          {error}
        </Text>
      ) : null}
    </YStack>
  )
}
