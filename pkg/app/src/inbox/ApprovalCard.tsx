'use client'

/**
 * HIP-1452 Approval Card for Unified Inbox (`waiting_approval` items).
 *
 * Displays policy/cost evidence (`policy_version`, `params_digest`,
 * `kai_decision_id`, `risk_level`, `estimated_cost_micro_usd`, `scope`, live
 * expiry countdown) and executes idempotent Approve and Deny decisions strictly
 * against:
 *   - `POST /v1/autopilot/inbox/{id}/approve`
 *   - `POST /v1/autopilot/inbox/{id}/deny`
 * passing reviewed `policy_version` + `params_digest` + a stable per-attempt
 * RFC 4122 v4 UUID `Idempotency-Key`.
 *
 * Security invariant (Edit creates a new revision):
 * Editing a proposed payload NEVER approves an unseen mutation in place. It
 * submits a new policy-reviewed revision via `POST /v1/autopilot/inbox`, superseding
 * the current approval until the revised payload passes fresh policy review.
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
  submitApprovalRevision,
  type ApprovalDecisionAction,
  type ApprovalDecisionResult,
  type ApprovalEvidence,
  type ApprovalRevisionResult,
  type RequestContext,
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
  onRevised,
  requestContext,
}: {
  approval: ApprovalEvidence
  onDecided: (result: ApprovalDecisionResult) => void
  onRevised?: (revision: ApprovalRevisionResult) => void
  requestContext?: RequestContext
}) {
  const { t } = useI18n()
  const [nowMs, setNowMs] = useState<number>(() => Date.now())
  const [busy, setBusy] = useState<ApprovalDecisionAction | 'revise' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [denying, setDenying] = useState(false)
  const [editedText, setEditedText] = useState(() => serializePayload(approval.proposed_payload))
  const [denyReason, setDenyReason] = useState('')
  const [copiedId, setCopiedId] = useState(false)

  // Retain one RFC 4122 v4 UUID Idempotency-Key per logical attempt so transient
  // network retries cannot double-approve or create duplicate revisions (HIP-1452).
  const attemptKeyRef = useRef<{ signature: string; key: string } | null>(null)

  const originalSerialized = useMemo(
    () => serializePayload(approval.proposed_payload),
    [approval.proposed_payload],
  )

  useEffect(() => {
    setEditedText(originalSerialized)
    setEditing(false)
    setDenying(false)
    setDenyReason('')
    setError(null)
    attemptKeyRef.current = null
  }, [approval.id, originalSerialized])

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
  const hasReviewedBinding =
    typeof approval.policy_version === 'number' &&
    Number.isInteger(approval.policy_version) &&
    approval.policy_version > 0 &&
    Boolean(approval.params_digest?.trim())
  const canAct = effectiveStatus === 'waiting_approval' && busy === null
  const canDecide = canAct && hasReviewedBinding
  const hasEdits = editedText.trim() !== originalSerialized.trim() && editedText.trim().length > 0

  const submitDecision = useCallback(
    async (action: ApprovalDecisionAction) => {
      if (!canAct) return
      if (!hasReviewedBinding || !approval.policy_version || !approval.params_digest?.trim()) {
        setError(t('This approval is missing reviewed policy version or payload digest bindings and cannot be decided.'))
        return
      }
      setBusy(action)
      setError(null)
      const digest = approval.params_digest.trim()
      const signature = `${approval.id}:${action}:${approval.policy_version}:${digest}:${action === 'deny' ? denyReason : ''}`
      if (!attemptKeyRef.current || attemptKeyRef.current.signature !== signature) {
        attemptKeyRef.current = { signature, key: createIdempotencyKey() }
      }
      try {
        const result = await decideApproval(
          approval.id,
          {
            decision: action,
            policy_version: approval.policy_version,
            params_digest: digest,
            ...(approval.scope ? { scope: approval.scope } : null),
            ...(action === 'deny' && denyReason.trim() ? { reason: denyReason.trim() } : null),
          },
          { idempotencyKey: attemptKeyRef.current.key },
          requestContext,
        )
        attemptKeyRef.current = null
        setEditing(false)
        setDenying(false)
        onDecided(result)
      } catch (err) {
        setError(plainly(err, t('this approval'), t))
      } finally {
        setBusy(null)
      }
    },
    [approval.id, approval.params_digest, approval.policy_version, approval.scope, canAct, denyReason, hasReviewedBinding, onDecided, requestContext, t],
  )

  const submitRevision = useCallback(async () => {
    if (!canAct || !hasEdits) return
    setBusy('revise')
    setError(null)
    const signature = `${approval.id}:revise:${editedText}`
    if (!attemptKeyRef.current || attemptKeyRef.current.signature !== signature) {
      attemptKeyRef.current = { signature, key: createIdempotencyKey() }
    }
    try {
      const revisedPayload = parseEditedPayload(editedText, approval.proposed_payload)
      const revision = await submitApprovalRevision(
        approval,
        revisedPayload,
        { idempotencyKey: attemptKeyRef.current.key },
        requestContext,
      )
      attemptKeyRef.current = null
      setEditing(false)
      setDenying(false)
      onRevised?.(revision)
    } catch (err) {
      setError(plainly(err, t('this revision'), t))
    } finally {
      setBusy(null)
    }
  }, [approval, canAct, editedText, hasEdits, onRevised, requestContext, t])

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
      : effectiveStatus === 'denied' || effectiveStatus === 'rejected'
        ? t('Denied')
        : effectiveStatus === 'superseded'
          ? t('Superseded')
          : effectiveStatus === 'expired'
            ? t('Expired')
            : t('Waiting approval')

  return (
    <YStack
      data-slot="approval-card"
      data-approval-id={approval.id}
      data-approval-status={effectiveStatus}
      data-policy-version={approval.policy_version ?? undefined}
      data-params-digest={approval.params_digest ?? undefined}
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

      {/* Policy, digest & cost evidence strip */}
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
        <YStack gap="$0.5" minW={100}>
          <Text fontSize="$1" color="$faint">
            {t('Policy version')}
          </Text>
          <Text data-slot="approval-policy-version" fontSize="$2" fontFamily="$mono" fontWeight="600" color="$ink">
            {approval.policy_version ? `v${approval.policy_version}` : t('Unbound')}
          </Text>
        </YStack>

        <YStack gap="$0.5" minW={132}>
          <Text fontSize="$1" color="$faint">
            {t('Params digest')}
          </Text>
          <Text data-slot="approval-params-digest" fontSize="$2" fontFamily="$mono" color="$ink" numberOfLines={1}>
            {approval.params_digest ? approval.params_digest.slice(0, 18) : t('Unbound')}
          </Text>
        </YStack>

        {approval.scope ? (
          <YStack gap="$0.5" minW={120}>
            <Text fontSize="$1" color="$faint">
              {t('Scope')}
            </Text>
            <Text fontSize="$2" fontFamily="$mono" color="$ink" numberOfLines={1}>
              {approval.scope}
            </Text>
          </YStack>
        ) : null}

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

      {/* Proposed payload preview or revision editor (NEVER approves mutated payload in place) */}
      {editing ? (
        <YStack data-slot="approval-revision-editor" gap="$2">
          <Text fontSize="$2" fontWeight="600" color="$ink">
            {t('Propose a revised payload for fresh policy review')}
          </Text>
          <Text fontSize="$1" color="$soft" lineHeight="$3">
            {t('Editing creates a new policy-reviewed revision. The current approval will be superseded and the revised payload must be reviewed before approval.')}
          </Text>
          <Textarea
            aria-label={t('Revised approval payload')}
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
              {...({ type: 'button', disabled: !canAct || !hasEdits } as object)}
              data-slot="approval-submit-revision"
              onClick={() => void submitRevision()}
              px="$3"
              py="$2"
              rounded="$3"
              bg="var(--accent)"
              borderWidth={1}
              borderColor="var(--border-strong)"
              cursor={canAct && hasEdits ? 'pointer' : 'not-allowed'}
              opacity={canAct && hasEdits ? 1 : 0.6}
              focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
            >
              <XStack items="center" gap="$1.5">
                <Pencil size={13} color="var(--accent-foreground)" aria-hidden />
                <Text fontSize="$2" fontWeight="600" color="var(--accent-foreground)">
                  {busy === 'revise' ? t('Submitting revision…') : t('Submit Revision for Review')}
                </Text>
              </XStack>
            </Box>
            <Box
              render="button"
              {...({ type: 'button' } as object)}
              onClick={() => {
                setEditing(false)
                setEditedText(originalSerialized)
              }}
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

      {/* Optional denial reason form */}
      {denying && effectiveStatus === 'waiting_approval' ? (
        <YStack gap="$2">
          <Text fontSize="$2" fontWeight="500" color="$ink">
            {t('Denial reason (optional)')}
          </Text>
          <Textarea
            aria-label={t('Denial reason')}
            value={denyReason}
            onChangeText={setDenyReason}
            rows={2}
            fontSize="$2"
            placeholder={t('Explain why this action was denied…')}
          />
          <XStack gap="$2" flexWrap="wrap">
            <Box
              render="button"
              {...({ type: 'button', disabled: !canDecide } as object)}
              data-slot="approval-confirm-deny"
              onClick={() => void submitDecision('deny')}
              px="$3"
              py="$2"
              rounded="$3"
              bg="$raised"
              borderWidth={1}
              borderColor="var(--state-error)"
              cursor={canDecide ? 'pointer' : 'not-allowed'}
              opacity={canDecide ? 1 : 0.6}
              focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
            >
              <XStack items="center" gap="$1.5">
                <X size={14} color="var(--state-error)" aria-hidden />
                <Text fontSize="$2" fontWeight="600" color="var(--state-error)">
                  {busy === 'deny' ? t('Denying…') : t('Confirm Deny')}
                </Text>
              </XStack>
            </Box>
            <Box
              render="button"
              {...({ type: 'button' } as object)}
              onClick={() => setDenying(false)}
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
      {effectiveStatus === 'waiting_approval' && !editing && !denying ? (
        <>
          <Separator />
          <XStack items="center" gap="$2" flexWrap="wrap">
            <Box
              render="button"
              {...({ type: 'button', disabled: !canDecide } as object)}
              data-slot="approval-approve"
              onClick={() => void submitDecision('approve')}
              px="$3"
              py="$2"
              $max-sm={{ minH: 44, display: 'flex', items: 'center' }}
              rounded="$3"
              bg="var(--accent)"
              borderWidth={1}
              borderColor="var(--border-strong)"
              cursor={canDecide ? 'pointer' : 'not-allowed'}
              opacity={canDecide ? 1 : 0.6}
              hoverStyle={canDecide ? { opacity: 0.92 } : undefined}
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
              data-slot="approval-revise"
              onClick={() => {
                setDenying(false)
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
                  {t('Edit & Resubmit')}
                </Text>
              </XStack>
            </Box>

            <Box
              render="button"
              {...({ type: 'button', disabled: !canDecide } as object)}
              data-slot="approval-deny"
              onClick={() => {
                setEditing(false)
                setDenying(true)
              }}
              px="$3"
              py="$2"
              $max-sm={{ minH: 44, display: 'flex', items: 'center' }}
              rounded="$3"
              bg="transparent"
              borderWidth={1}
              borderColor="$edge"
              cursor={canDecide ? 'pointer' : 'not-allowed'}
              opacity={canDecide ? 1 : 0.6}
              hoverStyle={canDecide ? { bg: '$hover', borderColor: 'var(--state-error)' } : undefined}
              focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
            >
              <XStack items="center" gap="$1.5">
                <X size={14} color="var(--state-error)" aria-hidden />
                <Text fontSize="$2" fontWeight="500" color="var(--state-error)">
                  {t('Deny')}
                </Text>
              </XStack>
            </Box>
          </XStack>
          {!hasReviewedBinding ? (
            <Text data-slot="approval-binding-warning" fontSize="$1" color="var(--state-error)">
              {t('Awaiting policy version and payload digest binding before decision can be recorded.')}
            </Text>
          ) : null}
        </>
      ) : null}

      {/* Durable decision or revision receipt */}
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
              : effectiveStatus === 'superseded'
                ? t('Superseded by a revised proposal awaiting fresh policy review.')
                : t('Decision recorded ({status}).', { status: statusLabel })}
          </Text>
          {approval.superseded_by_id ? (
            <Text fontSize="$1" fontFamily="$mono" color="$faint">
              {t('Revision')}: {approval.superseded_by_id}
            </Text>
          ) : approval.decision_id ? (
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
