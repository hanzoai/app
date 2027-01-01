'use client'

/**
 * Hanzo Mail Compose / Reply Drawer (HIP-1430).
 *
 * Saves drafts via `POST /v1/notify/mail/drafts` and sends via
 * `POST /v1/notify/mail/drafts/{id}/send` with a stable per-attempt UUID
 * `Idempotency-Key` header. Explicitly handles HTTP 202 Pending Approval
 * responses with a direct link to the Inbox Approvals queue.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { Box, Input, Separator, Text, Textarea, XStack, YStack } from '@hanzo/ui'
import { Check, Save, Send, ShieldAlert, X } from 'lucide-react'
import {
  createIdempotencyKey,
  saveMailDraft,
  sendMailDraft,
  type AgentMailboxAddress,
  type MailAccount,
  type MailSendResult,
} from '../lib/inboxMail'
import { plainly } from '../failure'

export interface ComposeInitial {
  fromAddress?: string
  to?: string
  cc?: string
  subject?: string
  body?: string
  threadId?: string
  inReplyTo?: string
  draftId?: string
}

function splitAddresses(raw: string): string[] {
  return raw
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

export function ComposeDrawer({
  open,
  initial,
  accounts,
  agentAddresses,
  onClose,
  onSent,
  onSavedDraft,
  onOpenApprovals,
}: {
  open: boolean
  initial?: ComposeInitial | null
  accounts: readonly MailAccount[]
  agentAddresses: readonly AgentMailboxAddress[]
  onClose: () => void
  onSent: (result: MailSendResult) => void
  onSavedDraft: () => void
  onOpenApprovals?: () => void
}) {
  const { t } = useI18n()
  const [draftId, setDraftId] = useState<string | undefined>(initial?.draftId)
  const [fromAddress, setFromAddress] = useState(initial?.fromAddress ?? '')
  const [toText, setToText] = useState(initial?.to ?? '')
  const [ccText, setCcText] = useState(initial?.cc ?? '')
  const [showCc, setShowCc] = useState(Boolean(initial?.cc))
  const [subject, setSubject] = useState(initial?.subject ?? '')
  const [body, setBody] = useState(initial?.body ?? '')
  const [saving, setSaving] = useState(false)
  const [sending, setSending] = useState(false)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pendingApproval, setPendingApproval] = useState<Extract<MailSendResult, { status: 'pending_approval' }> | null>(null)

  // Keep one UUID Idempotency-Key per composed message snapshot so retrying
  // after a transient network error cannot send the same message twice.
  const sendAttemptRef = useRef<{ signature: string; key: string } | null>(null)

  useEffect(() => {
    if (!open) return
    setDraftId(initial?.draftId)
    setFromAddress(initial?.fromAddress ?? accounts[0]?.address ?? agentAddresses[0]?.address ?? '')
    setToText(initial?.to ?? '')
    setCcText(initial?.cc ?? '')
    setShowCc(Boolean(initial?.cc))
    setSubject(initial?.subject ?? '')
    setBody(initial?.body ?? '')
    setSavedAt(null)
    setError(null)
    setPendingApproval(null)
    sendAttemptRef.current = null
  }, [open, initial, accounts, agentAddresses])

  const senderOptions = [
    ...accounts.map((a) => ({ value: a.address, label: a.display_name ? `${a.display_name} <${a.address}>` : a.address })),
    ...agentAddresses.map((a) => ({ value: a.address, label: `${a.display_name} (${a.address})` })),
  ]

  const handleSaveDraft = useCallback(async () => {
    if (saving || sending) return
    setSaving(true)
    setError(null)
    try {
      const saved = await saveMailDraft({
        id: draftId,
        from_address: fromAddress || undefined,
        to: splitAddresses(toText),
        cc: splitAddresses(ccText),
        subject: subject.trim() || '(No subject)',
        body,
        thread_id: initial?.threadId,
        in_reply_to: initial?.inReplyTo,
      })
      setDraftId(saved.id)
      setSavedAt(new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))
      onSavedDraft()
    } catch (err) {
      setError(plainly(err, t('this draft'), t))
    } finally {
      setSaving(false)
    }
  }, [body, ccText, draftId, fromAddress, initial?.inReplyTo, initial?.threadId, onSavedDraft, saving, sending, subject, t, toText])

  const handleSend = useCallback(async () => {
    const recipients = splitAddresses(toText)
    if (recipients.length === 0) {
      setError(t('Add at least one recipient in To.'))
      return
    }
    if (sending || saving) return
    setSending(true)
    setError(null)
    setPendingApproval(null)

    const signature = `${draftId ?? 'new'}|${fromAddress}|${recipients.join(',')}|${ccText}|${subject}|${body}`
    if (!sendAttemptRef.current || sendAttemptRef.current.signature !== signature) {
      sendAttemptRef.current = { signature, key: createIdempotencyKey() }
    }

    try {
      const saved = await saveMailDraft({
        id: draftId,
        from_address: fromAddress || undefined,
        to: recipients,
        cc: splitAddresses(ccText),
        subject: subject.trim() || '(No subject)',
        body,
        thread_id: initial?.threadId,
        in_reply_to: initial?.inReplyTo,
      })
      setDraftId(saved.id)

      const result = await sendMailDraft(saved.id, {
        idempotencyKey: sendAttemptRef.current.key,
      })
      sendAttemptRef.current = null

      if (result.status === 'pending_approval') {
        setPendingApproval(result)
        onSent(result)
      } else {
        onSent(result)
        onClose()
      }
    } catch (err) {
      setError(plainly(err, t('this message'), t))
    } finally {
      setSending(false)
    }
  }, [body, ccText, draftId, fromAddress, initial?.inReplyTo, initial?.threadId, onClose, onSent, saving, sending, subject, t, toText])

  if (!open) return null

  return (
    <YStack
      data-slot="mail-compose-drawer"
      role="region"
      aria-label={initial?.threadId ? t('Reply to thread') : t('Compose email')}
      position="absolute"
      t={0}
      b={0}
      insetInlineEnd={0}
      width="100%"
      $md={{ width: 520, maxW: '92vw', borderInlineStartWidth: 1 }}
      bg="$panel"
      borderColor="var(--border-strong)"
      z="var(--z-raised)"
      overflow="hidden"
    >
      <XStack
        minH={48}
        px="$3.5"
        py="$2"
        items="center"
        justify="space-between"
        borderBottomWidth={1}
        borderColor="$edge"
      >
        <Text fontSize="$3" fontWeight="600" color="$ink">
          {initial?.threadId ? t('Reply') : t('New Message')}
        </Text>
        <XStack items="center" gap="$2">
          {savedAt ? (
            <XStack items="center" gap="$1">
              <Check size={12} color="var(--muted-foreground)" aria-hidden />
              <Text fontSize="$1" color="$faint">
                {t('Saved {time}', { time: savedAt })}
              </Text>
            </XStack>
          ) : null}
          <Box
            render="button"
            {...({ type: 'button' } as object)}
            aria-label={t('Close composer')}
            onClick={onClose}
            p="$1.5"
            rounded="$2"
            bg="transparent"
            cursor="pointer"
            hoverStyle={{ bg: '$hover' }}
            focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
          >
            <X size={15} color="var(--foreground)" aria-hidden />
          </Box>
        </XStack>
      </XStack>

      <YStack flex={1} minH={0} overflowY="auto" p="$3.5" gap="$3">
        {pendingApproval ? (
          <YStack
            data-slot="mail-pending-approval"
            role="status"
            p="$3"
            rounded="$3"
            bg="$sunken"
            borderWidth={1}
            borderColor="var(--border-strong)"
            gap="$2"
          >
            <XStack items="center" gap="$2">
              <ShieldAlert size={16} color="var(--foreground)" aria-hidden />
              <Text fontSize="$3" fontWeight="600" color="$ink">
                {t('Pending Approval (202)')}
              </Text>
            </XStack>
            <Text fontSize="$2" color="$soft" lineHeight="$3">
              {pendingApproval.message}
            </Text>
            <XStack gap="$3" flexWrap="wrap">
              <Text fontSize="$1" fontFamily="$mono" color="$faint">
                {t('Approval ID')}: {pendingApproval.approval_id}
              </Text>
              {pendingApproval.kai_decision_id ? (
                <Text fontSize="$1" fontFamily="$mono" color="$faint">
                  {t('Kai Decision')}: {pendingApproval.kai_decision_id}
                </Text>
              ) : null}
            </XStack>
            <XStack gap="$2" pt="$1" flexWrap="wrap">
              {onOpenApprovals ? (
                <Box
                  render="button"
                  {...({ type: 'button' } as object)}
                  data-slot="mail-review-approval"
                  onClick={onOpenApprovals}
                  px="$3"
                  py="$1.5"
                  rounded="$3"
                  bg="var(--accent)"
                  borderWidth={1}
                  borderColor="var(--border-strong)"
                  cursor="pointer"
                  focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
                >
                  <Text fontSize="$2" fontWeight="600" color="var(--accent-foreground)">
                    {t('Review in Inbox')}
                  </Text>
                </Box>
              ) : null}
              <Box
                render="button"
                {...({ type: 'button' } as object)}
                onClick={onClose}
                px="$3"
                py="$1.5"
                rounded="$3"
                bg="transparent"
                borderWidth={1}
                borderColor="$edge"
                cursor="pointer"
                hoverStyle={{ bg: '$hover' }}
              >
                <Text fontSize="$2" color="$ink">
                  {t('Done')}
                </Text>
              </Box>
            </XStack>
          </YStack>
        ) : null}

        {senderOptions.length > 0 ? (
          <YStack gap="$1">
            <Text fontSize="$1" color="$soft">
              {t('From')}
            </Text>
            <XStack gap="$1.5" flexWrap="wrap">
              {senderOptions.map((opt) => {
                const active = fromAddress === opt.value
                return (
                  <Box
                    key={opt.value}
                    render="button"
                    {...({ type: 'button' } as object)}
                    onClick={() => setFromAddress(opt.value)}
                    px="$2"
                    py="$1"
                    rounded="$2"
                    borderWidth={1}
                    borderColor={active ? 'var(--border-strong)' : '$edge'}
                    bg={active ? '$raised' : 'transparent'}
                    cursor="pointer"
                    hoverStyle={{ bg: '$hover' }}
                  >
                    <Text fontSize="$1" fontFamily="$mono" color={active ? '$ink' : '$soft'}>
                      {opt.label}
                    </Text>
                  </Box>
                )
              })}
            </XStack>
          </YStack>
        ) : null}

        <YStack gap="$1">
          <XStack items="center" justify="space-between">
            <Text fontSize="$1" color="$soft">
              {t('To')}
            </Text>
            {!showCc ? (
              <Box
                render="button"
                {...({ type: 'button' } as object)}
                onClick={() => setShowCc(true)}
                px="$1.5"
                py="$0.5"
                rounded="$2"
                bg="transparent"
                cursor="pointer"
                hoverStyle={{ bg: '$hover' }}
              >
                <Text fontSize="$1" color="$soft">
                  {t('+ Cc')}
                </Text>
              </Box>
            ) : null}
          </XStack>
          <Input
            aria-label={t('To')}
            value={toText}
            onChangeText={setToText}
            placeholder="name@company.com"
            fontSize="$2"
          />
        </YStack>

        {showCc ? (
          <YStack gap="$1">
            <Text fontSize="$1" color="$soft">
              {t('Cc')}
            </Text>
            <Input
              aria-label={t('Cc')}
              value={ccText}
              onChangeText={setCcText}
              placeholder="teammate@company.com"
              fontSize="$2"
            />
          </YStack>
        ) : null}

        <YStack gap="$1">
          <Text fontSize="$1" color="$soft">
            {t('Subject')}
          </Text>
          <Input
            aria-label={t('Subject')}
            value={subject}
            onChangeText={setSubject}
            placeholder={t('Subject')}
            fontSize="$2"
          />
        </YStack>

        <YStack gap="$1" flex={1}>
          <Text fontSize="$1" color="$soft">
            {t('Message')}
          </Text>
          <Textarea
            aria-label={t('Message body')}
            value={body}
            onChangeText={setBody}
            rows={10}
            placeholder={t('Write your message…')}
            fontSize="$2"
          />
        </YStack>

        {error ? (
          <Text role="alert" fontSize="$2" color="var(--state-error)">
            {error}
          </Text>
        ) : null}
      </YStack>

      <Separator />
      <XStack p="$3" items="center" justify="space-between" gap="$2" flexWrap="wrap">
        <Box
          render="button"
          {...({ type: 'button', disabled: saving || sending } as object)}
          data-slot="mail-save-draft"
          onClick={() => void handleSaveDraft()}
          px="$3"
          py="$2"
          $max-sm={{ minH: 44, display: 'flex', items: 'center' }}
          rounded="$3"
          bg="transparent"
          borderWidth={1}
          borderColor="$edge"
          cursor={saving || sending ? 'not-allowed' : 'pointer'}
          opacity={saving || sending ? 0.6 : 1}
          hoverStyle={{ bg: '$hover' }}
          focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
        >
          <XStack items="center" gap="$1.5">
            <Save size={14} color="var(--foreground)" aria-hidden />
            <Text fontSize="$2" fontWeight="500" color="$ink">
              {saving ? t('Saving…') : t('Save draft')}
            </Text>
          </XStack>
        </Box>

        <Box
          render="button"
          {...({ type: 'button', disabled: sending || saving } as object)}
          data-slot="mail-send-draft"
          onClick={() => void handleSend()}
          px="$3.5"
          py="$2"
          $max-sm={{ minH: 44, display: 'flex', items: 'center' }}
          rounded="$3"
          bg="var(--accent)"
          borderWidth={1}
          borderColor="var(--border-strong)"
          cursor={sending || saving ? 'not-allowed' : 'pointer'}
          opacity={sending || saving ? 0.6 : 1}
          hoverStyle={{ opacity: 0.92 }}
          focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
        >
          <XStack items="center" gap="$1.5">
            <Send size={14} color="var(--accent-foreground)" aria-hidden />
            <Text fontSize="$2" fontWeight="600" color="var(--accent-foreground)">
              {sending ? t('Sending…') : t('Send')}
            </Text>
          </XStack>
        </Box>
      </XStack>
    </YStack>
  )
}
