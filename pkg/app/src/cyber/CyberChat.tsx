'use client'

import { useCallback, useEffect, useState } from 'react'
import { Input, XStack, YStack } from '@hanzo/gui'
import { Button, Text } from '@hanzo/ui'
import {
  ChevronDown,
  ChevronRight,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
  Terminal,
} from 'lucide-react'
import { cyberApi } from './api'
import { Pill } from './CyberPrimitives'
import {
  formatTime,
  type CyberApproval,
  type CyberChatRequest,
  type CyberEngagement,
  type CyberMessage,
  type CyberSandbox,
} from './types'

interface PendingGate {
  approval: CyberApproval
  request: CyberChatRequest
}

const ROLE_LABEL: Record<string, string> = {
  user: 'OPERATOR',
  assistant: 'CYBER',
  tool: 'SANDBOX',
  system: 'SYSTEM',
}

function OutputBlock({
  messageId,
  command,
  stdout,
  stderr,
  exitCode,
}: {
  messageId: string
  command?: string
  stdout?: string
  stderr?: string
  exitCode?: number
}) {
  const [open, setOpen] = useState(true)
  const hasOutput = Boolean(stdout || stderr || command)
  if (!hasOutput) return null

  return (
    <YStack
      data-slot="cyber-chat-terminal"
      data-message-id={messageId}
      rounded="$2"
      borderWidth={1}
      borderColor="$edge"
      bg="$background"
      overflow="hidden"
    >
      <XStack
        render="button"
        onClick={() => setOpen((v) => !v)}
        px="$2.5"
        py="$1.5"
        items="center"
        justify="space-between"
        gap="$2"
        bg="$raised"
        cursor="pointer"
        borderBottomWidth={open ? 1 : 0}
        borderColor="$edge"
      >
        <XStack items="center" gap="$1.5" flex={1} minW={0}>
          {open ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />}
          <Terminal size={13} aria-hidden />
          <Text fontSize="$1" fontFamily="$mono" color="$ink" numberOfLines={1}>
            {command ? `$ ${command}` : 'Sandbox output'}
          </Text>
        </XStack>
        {typeof exitCode === 'number' ? (
          <Pill label={`EXIT ${exitCode}`} strong={exitCode !== 0} />
        ) : null}
      </XStack>

      {open ? (
        <YStack p="$2.5" gap="$2">
          {stdout ? (
            <YStack gap="$0.5">
              <Text fontSize="$1" fontFamily="$mono" color="$soft">
                Stdout
              </Text>
              <Text
                fontSize="$1"
                fontFamily="$mono"
                color="$ink"
                $platform-web={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
              >
                {stdout}
              </Text>
            </YStack>
          ) : null}
          {stderr ? (
            <YStack gap="$0.5">
              <Text fontSize="$1" fontFamily="$mono" color="$soft">
                Stderr
              </Text>
              <Text
                fontSize="$1"
                fontFamily="$mono"
                color="$ink"
                $platform-web={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
              >
                {stderr}
              </Text>
            </YStack>
          ) : null}
          {!stdout && !stderr ? (
            <Text fontSize="$1" fontFamily="$mono" color="$soft">
              (no output)
            </Text>
          ) : null}
        </YStack>
      ) : null}
    </YStack>
  )
}

export function CyberChat({
  engagement,
  onEngagementUpdated,
  onActivity,
}: {
  engagement: CyberEngagement
  onEngagementUpdated?: (sandbox: CyberSandbox) => void
  onActivity?: () => void
}) {
  const [messages, setMessages] = useState<CyberMessage[]>([])
  const [loading, setLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [launching, setLaunching] = useState(false)
  const [decidingId, setDecidingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [sandbox, setSandbox] = useState<CyberSandbox | null>(() =>
    engagement.sandboxId
      ? {
          engagementId: engagement.id,
          sandboxId: engagement.sandboxId,
          status: engagement.sandboxStatus || 'running',
          image: engagement.sandboxImage || 'hanzo/cyber-sandbox',
          createdAt: engagement.updatedAt,
        }
      : null,
  )
  const [showImageInput, setShowImageInput] = useState(false)
  const [sandboxImage, setSandboxImage] = useState(engagement.sandboxImage || '')

  const [messageInput, setMessageInput] = useState('')
  const [showCommandBar, setShowCommandBar] = useState(false)
  const [commandInput, setCommandInput] = useState('')
  const [targetInput, setTargetInput] = useState(engagement.target || '')
  const [pendingGate, setPendingGate] = useState<PendingGate | null>(null)

  useEffect(() => {
    setTargetInput(engagement.target || '')
    setSandbox(
      engagement.sandboxId
        ? {
            engagementId: engagement.id,
            sandboxId: engagement.sandboxId,
            status: engagement.sandboxStatus || 'running',
            image: engagement.sandboxImage || 'hanzo/cyber-sandbox',
            createdAt: engagement.updatedAt,
          }
        : null,
    )
    setPendingGate(null)
  }, [engagement.id, engagement.target, engagement.sandboxId, engagement.sandboxStatus, engagement.sandboxImage, engagement.updatedAt])

  const loadMessages = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const list = await cyberApi.listMessages(engagement.id)
      setMessages(list)
      const latestWithSandbox = [...list].reverse().find((m) => m.sandboxId)
      if (latestWithSandbox?.sandboxId) {
        setSandbox((prev) =>
          prev ?? {
            engagementId: engagement.id,
            sandboxId: latestWithSandbox.sandboxId!,
            status: 'running',
            image: engagement.sandboxImage || 'hanzo/cyber-sandbox',
            createdAt: latestWithSandbox.createdAt,
          },
        )
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [engagement.id, engagement.sandboxImage])

  useEffect(() => {
    void loadMessages()
  }, [loadMessages])

  const handleLaunchSandbox = async () => {
    setLaunching(true)
    setError(null)
    try {
      const sb = await cyberApi.launchSandbox(
        engagement.id,
        sandboxImage.trim() ? { image: sandboxImage.trim() } : {},
      )
      setSandbox(sb)
      setShowImageInput(false)
      onEngagementUpdated?.(sb)
      onActivity?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLaunching(false)
    }
  }

  const runChatRequest = async (req: CyberChatRequest) => {
    setSending(true)
    setError(null)
    try {
      const res = await cyberApi.chat(engagement.id, req)
      if (res.sandboxId) {
        setSandbox((prev) =>
          prev
            ? { ...prev, sandboxId: res.sandboxId!, status: 'running' }
            : {
                engagementId: engagement.id,
                sandboxId: res.sandboxId!,
                status: 'running',
                image: engagement.sandboxImage || 'hanzo/cyber-sandbox',
                createdAt: Date.now(),
              },
        )
      }
      const nextMsgs = [res.userMessage, res.assistantMessage].filter(
        (m): m is CyberMessage => Boolean(m),
      )
      if (nextMsgs.length > 0) {
        setMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id))
          const merged = [...prev]
          for (const m of nextMsgs) {
            if (!seen.has(m.id)) {
              seen.add(m.id)
              merged.push(m)
            }
          }
          return merged
        })
      }
      if (res.status === 'pending_approval' && res.approval) {
        setPendingGate({ approval: res.approval, request: req })
      } else {
        setPendingGate(null)
      }
      onActivity?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSending(false)
    }
  }

  const handleSend = async () => {
    const msg = messageInput.trim()
    const cmd = commandInput.trim()
    if (!msg && !cmd) return
    const req: CyberChatRequest = {
      message: msg || `Run command: ${cmd}`,
      ...(cmd ? { command: cmd } : {}),
      ...(targetInput.trim() ? { target: targetInput.trim() } : {}),
    }
    setMessageInput('')
    setCommandInput('')
    await runChatRequest(req)
  }

  const handleApproveAndRun = async (gate: PendingGate) => {
    setDecidingId(gate.approval.id)
    setError(null)
    try {
      await cyberApi.decideApproval(gate.approval.id, 'approved')
      setPendingGate(null)
      await runChatRequest({
        ...gate.request,
        approvalId: gate.approval.id,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setDecidingId(null)
    }
  }

  const handleDenyGate = async (gate: PendingGate) => {
    setDecidingId(gate.approval.id)
    setError(null)
    try {
      await cyberApi.decideApproval(gate.approval.id, 'denied')
      setPendingGate(null)
      onActivity?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setDecidingId(null)
    }
  }

  const applyStarter = (prompt: string, cmd?: string) => {
    setMessageInput(prompt)
    if (cmd) {
      setCommandInput(cmd)
      setShowCommandBar(true)
    }
  }

  const activeSandboxStatus = sandbox?.status || engagement.sandboxStatus || 'not_launched'
  const activeSandboxId = sandbox?.sandboxId || engagement.sandboxId

  return (
    <YStack data-slot="cyber-chat" gap="$3">
      {/* Sandbox Control Strip */}
      <YStack
        data-slot="cyber-sandbox-bar"
        p="$3.5"
        rounded="$3"
        borderWidth={1}
        borderColor="$edge"
        bg="var(--card)"
        gap="$2.5"
      >
        <XStack items="center" justify="space-between" flexWrap="wrap" gap="$2">
          <XStack items="center" gap="$2" flexWrap="wrap">
            <Terminal size={16} aria-hidden />
            <Text fontSize="$3" fontWeight="600" color="$ink">
              Isolated Operator Sandbox
            </Text>
            <Pill
              label={`SANDBOX: ${activeSandboxStatus.toUpperCase()}`}
              strong={Boolean(activeSandboxId)}
            />
            {activeSandboxId ? <Pill label={activeSandboxId} /> : null}
            {sandbox?.image ? <Pill label={sandbox.image} /> : null}
          </XStack>

          <XStack items="center" gap="$2" flexWrap="wrap">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setShowImageInput((v) => !v)}
            >
              Image
            </Button>
            <Button
              size="sm"
              data-slot="cyber-launch-sandbox-btn"
              disabled={launching}
              onClick={() => void handleLaunchSandbox()}
            >
              <Play size={13} aria-hidden />
              {launching
                ? 'Launching…'
                : activeSandboxId
                  ? 'Relaunch Sandbox'
                  : 'Launch Sandbox'}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={loading}
              onClick={() => void loadMessages()}
            >
              <RefreshCw size={13} aria-hidden />
            </Button>
          </XStack>
        </XStack>

        <XStack items="center" gap="$1.5" flexWrap="wrap">
          <Text fontSize="$1" fontFamily="$mono" color="$soft">
            TARGET: {engagement.target}
          </Text>
          {engagement.scope.length > 0 ? (
            <Text fontSize="$1" fontFamily="$mono" color="$soft">
              · SCOPE: {engagement.scope.join(', ')}
            </Text>
          ) : null}
        </XStack>

        {showImageInput ? (
          <XStack gap="$2" items="center" flexWrap="wrap">
            <Input
              flex={1}
              minW={220}
              placeholder="Optional sandbox image (default org cyber image)"
              value={sandboxImage}
              onChangeText={setSandboxImage}
            />
            <Button size="sm" variant="outline" onClick={() => setShowImageInput(false)}>
              Done
            </Button>
          </XStack>
        ) : null}
      </YStack>

      {error ? (
        <XStack
          p="$3"
          rounded="$3"
          borderWidth={1}
          borderColor="$edge"
          bg="$raised"
          justify="space-between"
          items="center"
          gap="$2"
        >
          <Text fontSize="$2" fontFamily="$mono" color="$ink">
            {error}
          </Text>
          <Button size="sm" variant="ghost" onClick={() => setError(null)}>
            Dismiss
          </Button>
        </XStack>
      ) : null}

      {/* Conversation & Command Thread */}
      <YStack
        data-slot="cyber-chat-thread"
        p="$3.5"
        rounded="$3"
        borderWidth={1}
        borderColor="$edge"
        bg="var(--card)"
        gap="$3"
        minH={260}
      >
        {loading && messages.length === 0 ? (
          <Text fontSize="$2" fontFamily="$mono" color="$soft">
            Loading engagement thread…
          </Text>
        ) : null}

        {!loading && messages.length === 0 ? (
          <YStack gap="$2.5" py="$2">
            <Text fontSize="$3" fontWeight="600" color="$ink">
              Ready for authorized recon and testing
            </Text>
            <Text fontSize="$2" color="$soft">
              Launch the engagement sandbox or send an operator prompt / command below. High-risk actions pause
              for explicit approval before executing.
            </Text>
            <XStack gap="$2" flexWrap="wrap">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  applyStarter(
                    `Inspect HTTP response headers and security posture on ${engagement.target}`,
                    `curl -sSI https://${engagement.target.replace(/^https?:\/\//, '')}`,
                  )
                }
              >
                HTTP headers recon
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  applyStarter(
                    `Check DNS records and exposed endpoints for ${engagement.target}`,
                    `dig +short ${engagement.target.replace(/^https?:\/\//, '').split('/')[0]}`,
                  )
                }
              >
                DNS &amp; endpoint recon
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  applyStarter(
                    `Summarize attack surface, auth boundaries, and prioritized recon steps for ${engagement.target}`,
                  )
                }
              >
                Plan recon checklist
              </Button>
            </XStack>
          </YStack>
        ) : null}

        {messages.map((msg) => (
          <YStack
            key={msg.id}
            data-slot="cyber-chat-message"
            data-role={msg.role}
            p="$3"
            rounded="$3"
            borderWidth={1}
            borderColor={msg.role === 'user' ? '$ink' : '$edge'}
            bg={msg.role === 'user' ? '$raised' : '$background'}
            gap="$2"
          >
            <XStack items="center" justify="space-between" gap="$2" flexWrap="wrap">
              <XStack items="center" gap="$1.5" flexWrap="wrap">
                <Pill label={ROLE_LABEL[msg.role] ?? msg.role.toUpperCase()} strong={msg.role === 'user'} />
                {msg.target ? <Pill label={msg.target} /> : null}
                {msg.status ? <Pill label={msg.status.toUpperCase()} /> : null}
              </XStack>
              <Text fontSize="$1" fontFamily="$mono" color="$soft">
                {formatTime(msg.createdAt)}
              </Text>
            </XStack>

            {msg.content ? (
              <Text
                fontSize="$2"
                color="$ink"
                $platform-web={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
              >
                {msg.content}
              </Text>
            ) : null}

            <OutputBlock
              messageId={msg.id}
              command={msg.command}
              stdout={msg.stdout}
              stderr={msg.stderr}
              exitCode={msg.exitCode}
            />
          </YStack>
        ))}

        {/* Inline Approval Gate Card */}
        {pendingGate ? (
          <YStack
            data-slot="cyber-inline-approval"
            p="$3.5"
            rounded="$3"
            borderWidth={1}
            borderColor="$ink"
            bg="$raised"
            gap="$2"
          >
            <XStack items="center" justify="space-between" flexWrap="wrap" gap="$2">
              <XStack items="center" gap="$2">
                <ShieldAlert size={16} aria-hidden />
                <Text fontSize="$3" fontWeight="600" color="$ink">
                  Approval Required
                </Text>
              </XStack>
              <XStack items="center" gap="$1.5">
                <Pill
                  label={`RISK ${pendingGate.approval.riskScore}/100 (${pendingGate.approval.riskLevel.toUpperCase()})`}
                  strong
                />
                <Pill label={pendingGate.approval.status.toUpperCase()} strong />
              </XStack>
            </XStack>

            <Text fontSize="$2" fontWeight="600" color="$ink">
              {pendingGate.approval.action}
            </Text>
            <Text fontSize="$1" fontFamily="$mono" color="$soft">
              Target: {pendingGate.approval.target} · Tool: {pendingGate.approval.tool}
            </Text>
            {pendingGate.approval.rationale ?? pendingGate.approval.kaiRationale ? (
              <Text fontSize="$2" color="$soft">
                {pendingGate.approval.rationale ?? pendingGate.approval.kaiRationale}
              </Text>
            ) : null}

            <XStack gap="$2" pt="$1">
              <Button
                size="sm"
                data-slot="cyber-inline-approve-btn"
                disabled={decidingId === pendingGate.approval.id || sending}
                onClick={() => void handleApproveAndRun(pendingGate)}
              >
                {decidingId === pendingGate.approval.id ? 'Running…' : 'Approve & Run'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                data-slot="cyber-inline-deny-btn"
                disabled={decidingId === pendingGate.approval.id || sending}
                onClick={() => void handleDenyGate(pendingGate)}
              >
                Deny
              </Button>
            </XStack>
          </YStack>
        ) : null}
      </YStack>

      {/* Operator Chat + Command Composer */}
      <YStack
        data-slot="cyber-chat-composer"
        p="$3.5"
        rounded="$3"
        borderWidth={1}
        borderColor="$edge"
        bg="var(--card)"
        gap="$2.5"
      >
        <XStack gap="$2" items="center" flexWrap="wrap">
          <Input
            flex={1}
            minW={240}
            placeholder={`Ask Cyber or instruct sandbox against ${engagement.target}…`}
            value={messageInput}
            onChangeText={setMessageInput}
            onSubmitEditing={() => void handleSend()}
          />
          <Button
            size="sm"
            variant={showCommandBar ? 'default' : 'outline'}
            onClick={() => setShowCommandBar((v) => !v)}
          >
            <Terminal size={13} aria-hidden />
            Command
          </Button>
          <Button
            size="sm"
            data-slot="cyber-chat-send-btn"
            disabled={sending || (!messageInput.trim() && !commandInput.trim())}
            onClick={() => void handleSend()}
          >
            <Send size={13} aria-hidden />
            {sending ? 'Running…' : commandInput.trim() ? 'Run' : 'Send'}
          </Button>
        </XStack>

        {showCommandBar ? (
          <XStack gap="$2" flexWrap="wrap">
            <Input
              flex={2}
              minW={240}
              fontFamily="$mono"
              placeholder="Optional sandbox command (e.g. curl -i https://target)"
              value={commandInput}
              onChangeText={setCommandInput}
              onSubmitEditing={() => void handleSend()}
            />
            <Input
              flex={1}
              minW={180}
              fontFamily="$mono"
              placeholder="Target host override"
              value={targetInput}
              onChangeText={setTargetInput}
            />
          </XStack>
        ) : null}
      </YStack>
    </YStack>
  )
}
