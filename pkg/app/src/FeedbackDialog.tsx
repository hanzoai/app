'use client'

import { Component, useEffect, useState, type ReactNode } from 'react'
import { useIam } from '@hanzo/iam/react'
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Text,
  Textarea,
  XStack,
  YStack,
} from '@hanzo/ui'
import { MessageSquare } from 'lucide-react'
import { bearer } from './lib/session'
import {
  installAppExceptionReporter,
  reportAppException,
  reportAppFeedback,
  type FeedbackKind,
  type FeedbackResult,
} from './lib/feedback'

type UserKind = Exclude<FeedbackKind, 'exception'>

const KINDS: readonly { value: UserKind; label: string }[] = [
  { value: 'bug', label: 'Bug' },
  { value: 'billing', label: 'Billing' },
  { value: 'feature', label: 'Feature' },
  { value: 'feedback', label: 'Feedback' },
]

export function AppFeedbackDialog({
  open,
  onOpenChange,
  apiBase,
  version,
  defaultKind = 'bug',
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  apiBase: string
  version?: string
  defaultKind?: UserKind
}) {
  const { user, accessToken } = useIam()
  const rawUser = user as Record<string, unknown> | null | undefined
  const userName =
    (typeof rawUser?.displayName === 'string' && rawUser.displayName) ||
    (typeof rawUser?.name === 'string' && rawUser.name) ||
    (typeof rawUser?.preferred_username === 'string' && rawUser.preferred_username) ||
    undefined
  const userEmail = typeof rawUser?.email === 'string' ? rawUser.email : ''

  const [kind, setKind] = useState<UserKind>(defaultKind)
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [email, setEmail] = useState(userEmail)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState<FeedbackResult | null>(null)

  useEffect(() => {
    if (!email && userEmail) setEmail(userEmail)
  }, [email, userEmail])

  const reset = () => {
    setSubject('')
    setMessage('')
    setError('')
    setSent(null)
  }

  const handleOpenChange = (next: boolean) => {
    if (!next && sent) reset()
    onOpenChange(next)
  }

  const submit = async () => {
    const trimmed = message.trim()
    if (!trimmed) {
      setError('Please enter a message before sending.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const res = await reportAppFeedback(
        apiBase,
        {
          kind,
          ...(subject.trim() ? { subject: subject.trim() } : {}),
          message: trimmed,
          ...(email.trim() ? { email: email.trim() } : {}),
          ...(userName ? { user: userName } : {}),
          app: 'app',
          ...(version ? { version } : {}),
        },
        { token: accessToken || bearer() },
      )
      setSent(res)
    } catch (e: unknown) {
      setError(e instanceof Error && e.message ? e.message : 'Could not send feedback. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent data-slot="app-feedback-dialog">
        <DialogHeader>
          <DialogTitle>Send feedback / Report bug</DialogTitle>
          <DialogDescription>
            Report a bug, billing question, or feature request to the Hanzo team.
          </DialogDescription>
        </DialogHeader>

        {sent ? (
          <YStack gap="$3" py="$2" data-slot="app-feedback-confirmation">
            <Text fontSize="$3" color="$ink" fontWeight="500">
              Thanks — your report has been received.
            </Text>
            {sent.id ? (
              <Text fontSize="$2" color="$soft" fontFamily="$mono">
                Reference ID: {sent.id}
              </Text>
            ) : null}
            <DialogFooter>
              <Button size="sm" variant="outline" onClick={reset}>
                Send another
              </Button>
              <Button size="sm" variant="primary" onClick={() => handleOpenChange(false)}>
                Done
              </Button>
            </DialogFooter>
          </YStack>
        ) : (
          <YStack gap="$3">
            <XStack gap="$1.5" flexWrap="wrap" role="radiogroup" aria-label="Category">
              {KINDS.map((k) => {
                const active = kind === k.value
                return (
                  <Button
                    key={k.value}
                    size="sm"
                    variant={active ? 'primary' : 'outline'}
                    aria-pressed={active}
                    data-kind={k.value}
                    disabled={busy}
                    onClick={() => setKind(k.value)}
                  >
                    {k.label}
                  </Button>
                )
              })}
            </XStack>

            <Input
              size="sm"
              aria-label="Subject"
              placeholder="Short summary (optional)"
              value={subject}
              onChangeText={setSubject}
              disabled={busy}
            />

            <Textarea
              size="sm"
              aria-label="Message"
              placeholder="What happened or what would you like to see?"
              value={message}
              onChangeText={(v: string) => {
                setMessage(v)
                if (error) setError('')
              }}
              disabled={busy}
            />

            <Input
              size="sm"
              type="email"
              aria-label="Email"
              placeholder="Email for follow-up (optional)"
              value={email}
              onChangeText={setEmail}
              disabled={busy}
            />

            {error ? (
              <Text role="alert" fontSize="$2" color="$bad">
                {error}
              </Text>
            ) : null}

            <DialogFooter>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => handleOpenChange(false)}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" disabled={busy} onClick={() => void submit()}>
                {busy ? 'Sending…' : 'Send'}
              </Button>
            </DialogFooter>
          </YStack>
        )}
      </DialogContent>
    </Dialog>
  )
}

export function AppFeedbackButton({
  apiBase,
  version,
  label = 'Send feedback / Report bug',
  variant = 'ghost',
  defaultKind = 'bug',
}: {
  apiBase: string
  version?: string
  label?: string
  variant?: 'ghost' | 'outline' | 'default' | 'primary'
  defaultKind?: UserKind
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        size="sm"
        variant={variant}
        data-slot="app-feedback-trigger"
        onClick={() => setOpen(true)}
      >
        <MessageSquare size={14} aria-hidden />
        {label}
      </Button>
      <AppFeedbackDialog
        open={open}
        onOpenChange={setOpen}
        apiBase={apiBase}
        version={version}
        defaultKind={defaultKind}
      />
    </>
  )
}

interface BoundaryProps {
  resetKey: string
  onError: (error: Error, componentStack?: string) => void
  fallbackRender: (args: { error: Error; resetErrorBoundary: () => void }) => ReactNode
  children: ReactNode
}

interface BoundaryState {
  error: Error | null
}

class NativeErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    this.props.onError(error, info.componentStack ?? undefined)
  }

  componentDidUpdate(prevProps: BoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null })
    }
  }

  resetErrorBoundary = () => {
    this.setState({ error: null })
  }

  render() {
    if (this.state.error) {
      return this.props.fallbackRender({
        error: this.state.error,
        resetErrorBoundary: this.resetErrorBoundary,
      })
    }
    return this.props.children
  }
}

export function AppErrorBoundary({
  apiBase,
  version,
  resetKey,
  onHome,
  children,
}: {
  apiBase: string
  version?: string
  resetKey: string
  onHome: () => void
  children: ReactNode
}) {
  useEffect(
    () =>
      installAppExceptionReporter({
        apiBase,
        app: 'app',
        version,
        getToken: () => bearer(),
      }),
    [apiBase, version],
  )

  return (
    <NativeErrorBoundary
      resetKey={resetKey}
      onError={(error, componentStack) => {
        void reportAppException(apiBase, error, {
          app: 'app',
          version,
          token: bearer(),
          context: {
            source: 'react.error-boundary',
            ...(componentStack ? { componentStack: componentStack.slice(0, 1000) } : {}),
          },
        })
      }}
      fallbackRender={({ error, resetErrorBoundary }) => (
        <YStack p="$5" gap="$3" bg="$background">
          <Text fontSize="$5" fontWeight="600" color="$ink">
            Hanzo encountered an error
          </Text>
          <Text fontSize="$2" color="$soft" fontFamily="$mono">
            {String(error)}
          </Text>
          <XStack gap="$2" pt="$1" flexWrap="wrap">
            <Button size="sm" onClick={resetErrorBoundary}>
              Try again
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                onHome()
                resetErrorBoundary()
              }}
            >
              Back to workspace
            </Button>
            <AppFeedbackButton
              apiBase={apiBase}
              version={version}
              label="Report bug"
              variant="outline"
            />
          </XStack>
        </YStack>
      )}
    >
      {children}
    </NativeErrorBoundary>
  )
}

export { AppErrorBoundary as WebErrorBoundary }
