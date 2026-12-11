'use client'

/**
 * HIP-1452 Approval Card for Unified Inbox (`waiting_approval` items).
 *
 * Displays policy/cost evidence (`kai_decision_id`, `risk_level`,
 * `estimated_cost_micro_usd`, live expiry countdown) and executes idempotent
 * Approve, Reject, and Edit & Approve decisions via
 * `POST /v1/inbox/approvals/{id}/decide` with a stable per-attempt UUID
 * `Idempotency-Key`.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { Box, Separator, Text, Textarea, XStack, YStack } from '@hanzo/ui'
import {
  Check,
  Clock,
  Copy,
  Pencil,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react'
import {
  createIdempotencyKey,
  decideApproval,
  formatExpiryCountdown,
  formatMicroUsd,
  normalizeRiskLevel,
  type ApprovalDecisionAction,
  type ApprovalDecisionResult,
  type ApprovalEvidence,
} from '../lib/inboxMail'
import { plainly } from '../failure'

function serializePayload(payload: ApprovalEvidence['proposed_payload']): string {
  if (payload === null || payload === undefined) return ''
  if (typeof payload === 'string') return payload
  try {
    return JSON.stringify(payload, null, 2)
  } catch {
    return String(payload)
  }
}

function parseEditedPayload(raw: string, original: ApprovalEvidence['proposed_payload']): Record<string, unknown> | string {
  if (original && typeof original === 'object') {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    } catch {
      // Fall through to plain string payload if user edited into freeform text.
    }
  }
  return raw
}

export function ApprovalCard({
  approval,
  onDecided,
}: {
  approval: ApprovalEvidence
  onDecided: (result: ApprovalDecisionResult) => void
}) {
  const { t } = useI18n()
  const [nowMs, setNowMs] = useState<number>(() => Date.now())
  const [busy, setBusy] = useState<ApprovalDecisionAction | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [editedText, setEditedText] = useState(() => serializePayload(approval.proposed_payload))
  const [rejectReason, setRejectReason] = useState('')
  const [copiedId, setCopiedId] = useState(false)

  // Retain one UUID Idempotency-Key per logical decision attempt so transient
  // network retries cannot double-approve (HIP-1452).
  const attemptKeyRef = useRef<{ signature: string; key: string } | null>(null)

  useEffect(() => {
    setEditedText(serializePayload(approval.proposed_payload))
    setEditing(false)
    setRejecting(false)
    setRejectReason('')
    setError(null)
    attemptKeyRef.current = null
  }, [approval.id, approval.proposed_payload])

  const isPending = approval.status === 'waiting_approval'

  useEffect(() => {
    if (!isPending || !approval.expires_at) return
    const timer = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [isPending, approval.expires_at])

  const countdown = useMemo(
    () => formatExpiryCountdown(approval.expires_at, nowMs),
    [approval.expires_at, nowMs],
  )
  const risk = useMemo(() => normalizeRiskLevel(approval.risk_level), [approval.risk_level])
  const effectiveStatus = isPending && countdown.expired ? 'expired' : approval.status
  const canAct = effectiveStatus === 'waiting_approval' && busy === null

  const submitDecision = useCallback(
    async (action: ApprovalDecisionAction) => {
      if (!canAct) return
      setBusy(action)
      setError(null)
      const signature = `${approval.id}:${action}:${action === 'edit_approve' ? editedText : ''}:${action === 'reject' ? rejectReason : ''}`
      if (!attemptKeyRef.current || attemptKeyRef.current.signature !== signature) {
        attemptKeyRef.current = { signature, key: createIdempotencyKey() }
      }
      try {
        const result = await decideApproval(
          approval.id,
          {
            decision: action,
            ...(action === 'reject' && rejectReason.trim() ? { reason: rejectReason.trim() } : null),
            ...(action === 'edit_approve'
              ? { edited_payload: parseEditedPayload(editedText, approval.proposed_payload) }
              : null),
          },
          { idempotencyKey: attemptKeyRef.current.key },
        )
        attemptKeyRef.current = null
        setEditing(false)
        setRejecting(false)
        onDecided(result)
      } catch (err) {
        setError(plainly(err, t('this approval'), t))
      } finally {
        setBusy(null)
      }
    },
    [approval.id, approval.proposed_payload, canAct, editedText, onDecided, rejectReason, t],
  )

  const copyDecisionId = useCallback(() => {
    if (!approval.kai_decision_id) return
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(approval.kai_decision_id)
      setCopiedId(true)
      setTimeout(() => setCopiedId(false), 1600)
    }
  }, [approval.kai_decision_id])

  const statusLabel =
    effectiveStatus === 'approved'
      ? t('Approved')
      : effectiveStatus === 'rejected'
        ? t('Rejected')
        : effectiveStatus === 'expired'
          ? t('Expired')
          : t('Waiting approval')

  return (
    <YStack
      data-slot="approval-card"
      data-approval-id={approval.id}
      data-approval-status={effectiveStatus}
      rounded="$4"
      borderWidth={1}
      borderColor={effectiveStatus === 'waiting_approval' ? 'var(--border-strong)' : '$edge'}
      bg="$panel"
      p="$3.5"
      gap="$3"
    >
      {/* Header row */}
      <XStack items="center" justify="space-between" gap="$2" flexWrap="wrap">
        <XStack items="center" gap="$2" minW={0}>
          {effectiveStatus === 'approved' ? (
            <ShieldCheck size={16} color="var(--foreground)" aria-hidden />
          ) : (
            <ShieldAlert size={16} color="var(--foreground)" aria-hidden />
          )}
          <Text fontSize="$3" fontWeight="600" color="$ink">
            {t('Policy Approval Required')}
          </Text>
          <XStack
            px="$2"
            py="$0.5"
            rounded="$2"
            bg="$raised"
            borderWidth={1}
            borderColor="$edge"
          >
            <Text fontSize="$1" fontWeight="600" color="$ink">
              {statusLabel}
            </Text>
          </XStack>
        </XStack>

        <XStack items="center" gap="$1.5">
          <Clock size={13} color="var(--muted-foreground)" aria-hidden />
          <Text
            data-slot="approval-countdown"
            fontSize="$1"
            fontFamily="$mono"
            color={countdown.expired || countdown.urgent ? 'var(--state-error)' : '$soft'}
          >
            {countdown.label}
          </Text>
        </XStack>
      </XStack>

      {approval.action_summary ? (
        <Text fontSize="$2" color="$ink" lineHeight="$4">
          {approval.action_summary}
        </Text>
      ) : null}

      {approval.rationale ? (
        <Text fontSize="$2" color="$soft" lineHeight="$3">
          {approval.rationale}
        </Text>
      ) : null}

      {/* Policy & cost evidence strip */}
      <XStack
        data-slot="approval-evidence"
        flexWrap="wrap"
        gap="$3"
        p="$2.5"
        rounded="$3"
        bg="$sunken"
        borderWidth={1}
        borderColor="$edge"
      >
        <YStack gap="$0.5" minW={130}>
          <Text fontSize="$1" color="$faint">
            {t('Kai decision')}
          </Text>
          <XStack items="center" gap="$1.5">
            <Text fontSize="$2" fontFamily="$mono" color="$ink" numberOfLines={1}>
              {approval.kai_decision_id ?? t('Pending')}
            </Text>
            {approval.kai_decision_id ? (
              <Box
                render="button"
                {...({ type: 'button' } as object)}
                aria-label={copiedId ? t('Copied decision ID') : t('Copy Kai decision ID')}
                onClick={copyDecisionId}
                p="$1"
                rounded="$2"
                bg="transparent"
                cursor="pointer"
                hoverStyle={{ bg: '$hover' }}
                focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
              >
                {copiedId ? (
                  <Check size={12} color="var(--foreground)" aria-hidden />
                ) : (
                  <Copy size={12} color="var(--muted-foreground)" aria-hidden />
                )}
              </Box>
            ) : null}
          </XStack>
        </YStack>

        <YStack gap="$0.5" minW={96}>
          <Text fontSize="$1" color="$faint">
            {t('Risk level')}
          </Text>
          <Text
            fontSize="$2"
            fontWeight="600"
            color={risk.elevated ? 'var(--state-error)' : '$ink'}
          >
            {t(risk.label)}
          </Text>
        </YStack>

        <YStack gap="$0.5" minW={108}>
          <Text fontSize="$1" color="$faint">
            {t('Estimated cost')}
          </Text>
          <Text fontSize="$2" fontFamily="$mono" fontWeight="600" color="$ink">
            {formatMicroUsd(approval.estimated_cost_micro_usd)}
          </Text>
        </YStack>

        {approval.policy_name ? (
          <YStack gap="$0.5" minW={120}>
            <Text fontSize="$1" color="$faint">
              {t('Policy')}
            </Text>
            <Text fontSize="$2" color="$ink" numberOfLines={1}>
              {approval.policy_name}
            </Text>
          </YStack>
        ) : null}
      </XStack>

      {/* Proposed payload preview or inline editor */}
      {editing ? (
        <YStack gap="$2">
          <Text fontSize="$2" fontWeight="500" color="$ink">
            {t('Edit action payload before approving')}
          </Text>
          <Textarea
            aria-label={t('Edited approval payload')}
            value={editedText}
            onChangeText={setEditedText}
            rows={5}
            fontFamily="$mono"
            fontSize="$2"
            placeholder={t('Edit message or JSON parameters…')}
          />
          <XStack gap="$2" flexWrap="wrap">
            <Box
              render="button"
              {...({ type: 'button', disabled: !canAct } as object)}
              data-slot="approval-confirm-edit"
              onClick={() => void submitDecision('edit_approve')}
              px="$3"
              py="$2"
              rounded="$3"
              bg="var(--accent)"
              borderWidth={1}
              borderColor="var(--border-strong)"
              cursor={canAct ? 'pointer' : 'not-allowed'}
              opacity={canAct ? 1 : 0.6}
              focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
            >
              <XStack items="center" gap="$1.5">
                <Check size={14} color="var(--accent-foreground)" aria-hidden />
                <Text fontSize="$2" fontWeight="600" color="var(--accent-foreground)">
                  {busy === 'edit_approve' ? t('Approving…') : t('Save & Approve')}
                </Text>
              </XStack>
            </Box>
            <Box
              render="button"
              {...({ type: 'button' } as object)}
              onClick={() => setEditing(false)}
              px="$3"
              py="$2"
              rounded="$3"
              bg="transparent"
              borderWidth={1}
              borderColor="$edge"
              cursor="pointer"
              hoverStyle={{ bg: '$hover' }}
              focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
            >
              <Text fontSize="$2" color="$soft">
                {t('Cancel')}
              </Text>
            </Box>
          </XStack>
        </YStack>
      ) : approval.proposed_payload ? (
        <YStack
          p="$2.5"
          rounded="$3"
          bg="$sunken"
          borderWidth={1}
          borderColor="$edge"
          gap="$1"
        >
          <Text fontSize="$1" color="$faint">
            {t('Proposed payload')}
          </Text>
          <Text fontSize="$2" fontFamily="$mono" color="$soft">
            {serializePayload(approval.proposed_payload)}
          </Text>
        </YStack>
      ) : null}

      {/* Optional rejection reason form */}
      {rejecting && effectiveStatus === 'waiting_approval' ? (
        <YStack gap="$2">
          <Text fontSize="$2" fontWeight="500" color="$ink">
            {t('Rejection reason (optional)')}
          </Text>
          <Textarea
            aria-label={t('Rejection reason')}
            value={rejectReason}
            onChangeText={setRejectReason}
            rows={2}
            fontSize="$2"
            placeholder={t('Explain why this action was rejected…')}
          />
          <XStack gap="$2" flexWrap="wrap">
            <Box
              render="button"
              {...({ type: 'button', disabled: !canAct } as object)}
              data-slot="approval-confirm-reject"
              onClick={() => void submitDecision('reject')}
              px="$3"
              py="$2"
              rounded="$3"
              bg="$raised"
              borderWidth={1}
              borderColor="var(--state-error)"
              cursor={canAct ? 'pointer' : 'not-allowed'}
              opacity={canAct ? 1 : 0.6}
              focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
            >
              <XStack items="center" gap="$1.5">
                <X size={14} color="var(--state-error)" aria-hidden />
                <Text fontSize="$2" fontWeight="600" color="var(--state-error)">
                  {busy === 'reject' ? t('Rejecting…') : t('Confirm Reject')}
                </Text>
              </XStack>
            </Box>
            <Box
              render="button"
              {...({ type: 'button' } as object)}
              onClick={() => setRejecting(false)}
              px="$3"
              py="$2"
              rounded="$3"
              bg="transparent"
              borderWidth={1}
              borderColor="$edge"
              cursor="pointer"
              hoverStyle={{ bg: '$hover' }}
              focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
            >
              <Text fontSize="$2" color="$soft">
                {t('Cancel')}
              </Text>
            </Box>
          </XStack>
        </YStack>
      ) : null}

      {/* Action buttons for pending approvals */}
      {effectiveStatus === 'waiting_approval' && !editing && !rejecting ? (
        <>
          <Separator />
          <XStack items="center" gap="$2" flexWrap="wrap">
            <Box
              render="button"
              {...({ type: 'button', disabled: !canAct } as object)}
              data-slot="approval-approve"
              onClick={() => void submitDecision('approve')}
              px="$3"
              py="$2"
              $max-sm={{ minH: 44, display: 'flex', items: 'center' }}
              rounded="$3"
              bg="var(--accent)"
              borderWidth={1}
              borderColor="var(--border-strong)"
              cursor={canAct ? 'pointer' : 'not-allowed'}
              opacity={canAct ? 1 : 0.6}
              hoverStyle={{ opacity: 0.92 }}
              focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
            >
              <XStack items="center" gap="$1.5">
                <Check size={14} color="var(--accent-foreground)" aria-hidden />
                <Text fontSize="$2" fontWeight="600" color="var(--accent-foreground)">
                  {busy === 'approve' ? t('Approving…') : t('Approve')}
                </Text>
              </XStack>
            </Box>

            <Box
              render="button"
              {...({ type: 'button', disabled: !canAct } as object)}
              data-slot="approval-edit-approve"
              onClick={() => {
                setRejecting(false)
                setEditing(true)
              }}
              px="$3"
              py="$2"
              $max-sm={{ minH: 44, display: 'flex', items: 'center' }}
              rounded="$3"
              bg="transparent"
              borderWidth={1}
              borderColor="var(--border-strong)"
              cursor={canAct ? 'pointer' : 'not-allowed'}
              opacity={canAct ? 1 : 0.6}
              hoverStyle={{ bg: '$hover' }}
              focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
            >
              <XStack items="center" gap="$1.5">
                <Pencil size={13} color="var(--foreground)" aria-hidden />
                <Text fontSize="$2" fontWeight="500" color="$ink">
                  {t('Edit & Approve')}
                </Text>
              </XStack>
            </Box>

            <Box
              render="button"
              {...({ type: 'button', disabled: !canAct } as object)}
              data-slot="approval-reject"
              onClick={() => {
                setEditing(false)
                setRejecting(true)
              }}
              px="$3"
              py="$2"
              $max-sm={{ minH: 44, display: 'flex', items: 'center' }}
              rounded="$3"
              bg="transparent"
              borderWidth={1}
              borderColor="$edge"
              cursor={canAct ? 'pointer' : 'not-allowed'}
              opacity={canAct ? 1 : 0.6}
              hoverStyle={{ bg: '$hover', borderColor: 'var(--state-error)' }}
              focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
            >
              <XStack items="center" gap="$1.5">
                <X size={14} color="var(--state-error)" aria-hidden />
                <Text fontSize="$2" fontWeight="500" color="var(--state-error)">
                  {t('Reject')}
                </Text>
              </XStack>
            </Box>
          </XStack>
        </>
      ) : null}

      {/* Durable decision receipt */}
      {effectiveStatus !== 'waiting_approval' ? (
        <XStack
          data-slot="approval-receipt"
          items="center"
          justify="space-between"
          flexWrap="wrap"
          gap="$2"
          pt="$1"
        >
          <Text fontSize="$2" color="$soft">
            {effectiveStatus === 'expired'
              ? t('This approval window expired and can no longer be approved.')
              : t('Decision recorded ({status}).', { status: statusLabel })}
          </Text>
          {approval.decision_id ? (
            <Text fontSize="$1" fontFamily="$mono" color="$faint">
              {t('Receipt')}: {approval.decision_id}
            </Text>
          ) : null}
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
