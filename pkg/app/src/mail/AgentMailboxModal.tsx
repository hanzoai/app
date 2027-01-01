'use client'

/**
 * Create / Provision Agent Mailbox modal (`POST /v1/notify/mail/agent-addresses`).
 *
 * Offers the six canonical Hanzo agent mailbox presets (`research@`, `sales@`,
 * `support@`, `engineering@`, `assistant@`, `finance@`) as well as custom
 * handles, autonomy policies, and approval gate summaries.
 */

import { useCallback, useEffect, useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import {
  Box,
  Dialog,
  DialogContent,
  DialogTitle,
  Input,
  Separator,
  Text,
  XStack,
  YStack,
} from '@hanzo/ui'
import { Bot, Plus, X } from 'lucide-react'
import {
  AGENT_MAILBOX_PRESETS,
  createAgentAddress,
  formatAutonomyBadge,
  type AgentAutonomyPolicy,
  type AgentMailboxAddress,
  type AgentMailboxPreset,
} from '../lib/inboxMail'
import { plainly } from '../failure'

const AUTONOMY_OPTIONS: readonly { id: AgentAutonomyPolicy; label: string; detail: string }[] = [
  { id: 'manual', label: 'Manual · Strict approval', detail: 'Agent reads & summarizes; every outbound action requires human approval.' },
  { id: 'draft_only', label: 'Draft only', detail: 'Agent prepares reply drafts automatically; you review and send.' },
  { id: 'approve_external', label: 'Approve external', detail: 'Auto-triages and replies internally; external sends require HIP-1452 approval.' },
  { id: 'autonomous', label: 'Autonomous', detail: 'Agent handles replies within org policy & spend limits.' },
]

export function AgentMailboxModal({
  open,
  initialPreset,
  defaultDomain = '',
  onClose,
  onCreated,
}: {
  open: boolean
  initialPreset?: AgentMailboxPreset | null
  defaultDomain?: string
  onClose: () => void
  onCreated: (created: AgentMailboxAddress) => void
}) {
  const { t } = useI18n()
  const [handle, setHandle] = useState<string>(initialPreset?.handle ?? 'research')
  const [domain, setDomain] = useState(defaultDomain)
  const [displayName, setDisplayName] = useState(initialPreset?.name ?? 'Research')
  const [autonomy, setAutonomy] = useState<AgentAutonomyPolicy>(initialPreset?.defaultAutonomy ?? 'draft_only')
  const [approvalPolicy, setApprovalPolicy] = useState(initialPreset?.defaultApprovalPolicy ?? '')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    const p = initialPreset ?? AGENT_MAILBOX_PRESETS[0]!
    setHandle(p.handle)
    setDomain(defaultDomain)
    setDisplayName(p.name)
    setAutonomy(p.defaultAutonomy)
    setApprovalPolicy(p.defaultApprovalPolicy)
    setError(null)
  }, [open, initialPreset, defaultDomain])

  const pickPreset = useCallback((preset: AgentMailboxPreset) => {
    setHandle(preset.handle)
    setDisplayName(preset.name)
    setAutonomy(preset.defaultAutonomy)
    setApprovalPolicy(preset.defaultApprovalPolicy)
    setError(null)
  }, [])

  const submit = useCallback(async () => {
    if (!handle.trim() || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      const created = await createAgentAddress({
        handle,
        domain: domain.trim() || undefined,
        display_name: displayName.trim() || undefined,
        autonomy_policy: autonomy,
        approval_policy: approvalPolicy.trim() || undefined,
      })
      onCreated(created)
      onClose()
    } catch (err) {
      setError(plainly(err, t('agent mailbox'), t))
    } finally {
      setSubmitting(false)
    }
  }, [approvalPolicy, autonomy, displayName, domain, handle, onClose, onCreated, submitting, t])

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent
        data-slot="agent-mailbox-modal"
        maxW={520}
        width="94vw"
        p="$4"
        gap="$3"
        bg="$panel"
        borderWidth={1}
        borderColor="var(--border-strong)"
        rounded="$4"
      >
        <XStack items="center" justify="space-between" gap="$2">
          <XStack items="center" gap="$2">
            <Bot size={16} color="var(--foreground)" aria-hidden />
            <DialogTitle fontSize="$4" fontWeight="600" color="$ink">
              {t('Create Agent Mailbox')}
            </DialogTitle>
          </XStack>
          <Box
            render="button"
            {...({ type: 'button' } as object)}
            aria-label={t('Close dialog')}
            onClick={onClose}
            p="$1.5"
            rounded="$2"
            bg="transparent"
            cursor="pointer"
            hoverStyle={{ bg: '$hover' }}
          >
            <X size={15} color="var(--foreground)" aria-hidden />
          </Box>
        </XStack>

        <YStack gap="$1.5">
          <Text fontSize="$1" color="$soft">
            {t('Presets')}
          </Text>
          <XStack gap="$1.5" flexWrap="wrap">
            {AGENT_MAILBOX_PRESETS.map((preset) => {
              const active = handle.trim().toLowerCase() === preset.handle
              return (
                <Box
                  key={preset.handle}
                  render="button"
                  {...({ type: 'button' } as object)}
                  data-slot={`agent-preset-${preset.handle}`}
                  onClick={() => pickPreset(preset)}
                  px="$2.5"
                  py="$1"
                  rounded="$2"
                  borderWidth={1}
                  borderColor={active ? 'var(--border-strong)' : '$edge'}
                  bg={active ? '$raised' : 'transparent'}
                  cursor="pointer"
                  hoverStyle={{ bg: '$hover' }}
                >
                  <Text fontSize="$2" fontFamily="$mono" color={active ? '$ink' : '$soft'}>
                    {preset.handle}@
                  </Text>
                </Box>
              )
            })}
          </XStack>
        </YStack>

        <XStack gap="$2" flexWrap="wrap">
          <YStack flex={1} minW={160} gap="$1">
            <Text fontSize="$1" color="$soft">
              {t('Handle')}
            </Text>
            <Input
              aria-label={t('Agent handle')}
              value={handle}
              onChangeText={setHandle}
              placeholder="research"
              fontFamily="$mono"
              fontSize="$2"
            />
          </YStack>
          <YStack flex={1} minW={160} gap="$1">
            <Text fontSize="$1" color="$soft">
              {t('Domain (optional)')}
            </Text>
            <Input
              aria-label={t('Mailbox domain')}
              value={domain}
              onChangeText={setDomain}
              placeholder="company.com"
              fontFamily="$mono"
              fontSize="$2"
            />
          </YStack>
        </XStack>

        <YStack gap="$1">
          <Text fontSize="$1" color="$soft">
            {t('Display name')}
          </Text>
          <Input
            aria-label={t('Display name')}
            value={displayName}
            onChangeText={setDisplayName}
            placeholder={t('Research Agent')}
            fontSize="$2"
          />
        </YStack>

        <YStack gap="$1.5">
          <Text fontSize="$1" color="$soft">
            {t('Autonomy & approval policy')}
          </Text>
          <YStack gap="$1.5">
            {AUTONOMY_OPTIONS.map((opt) => {
              const active = autonomy === opt.id
              return (
                <Box
                  key={opt.id}
                  render="button"
                  {...({ type: 'button' } as object)}
                  onClick={() => setAutonomy(opt.id)}
                  p="$2.5"
                  rounded="$3"
                  borderWidth={1}
                  borderColor={active ? 'var(--border-strong)' : '$edge'}
                  bg={active ? '$raised' : 'transparent'}
                  cursor="pointer"
                  hoverStyle={{ bg: active ? '$raised' : '$hover' }}
                >
                  <YStack items="flex-start" gap="$0.5">
                    <Text fontSize="$2" fontWeight="600" color="$ink">
                      {t(opt.label)}
                    </Text>
                    <Text fontSize="$1" color="$soft" text="start">
                      {t(opt.detail)}
                    </Text>
                  </YStack>
                </Box>
              )
            })}
          </YStack>
        </YStack>

        <YStack gap="$1">
          <Text fontSize="$1" color="$soft">
            {t('Approval policy note')}
          </Text>
          <Input
            aria-label={t('Approval policy note')}
            value={approvalPolicy}
            onChangeText={setApprovalPolicy}
            placeholder={formatAutonomyBadge(autonomy)}
            fontSize="$2"
          />
        </YStack>

        {error ? (
          <Text role="alert" fontSize="$2" color="var(--state-error)">
            {error}
          </Text>
        ) : null}

        <Separator />
        <XStack justify="flex-end" gap="$2">
          <Box
            render="button"
            {...({ type: 'button' } as object)}
            onClick={onClose}
            px="$3"
            py="$2"
            rounded="$3"
            borderWidth={1}
            borderColor="$edge"
            bg="transparent"
            cursor="pointer"
            hoverStyle={{ bg: '$hover' }}
          >
            <Text fontSize="$2" color="$soft">
              {t('Cancel')}
            </Text>
          </Box>
          <Box
            render="button"
            {...({ type: 'button', disabled: !handle.trim() || submitting } as object)}
            data-slot="agent-mailbox-submit"
            onClick={() => void submit()}
            px="$3.5"
            py="$2"
            rounded="$3"
            bg="var(--accent)"
            borderWidth={1}
            borderColor="var(--border-strong)"
            cursor={!handle.trim() || submitting ? 'not-allowed' : 'pointer'}
            opacity={!handle.trim() || submitting ? 0.6 : 1}
          >
            <XStack items="center" gap="$1.5">
              <Plus size={14} color="var(--accent-foreground)" aria-hidden />
              <Text fontSize="$2" fontWeight="600" color="var(--accent-foreground)">
                {submitting ? t('Creating…') : t('Create mailbox')}
              </Text>
            </XStack>
          </Box>
        </XStack>
      </DialogContent>
    </Dialog>
  )
}
