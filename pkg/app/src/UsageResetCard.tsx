'use client'

import { useCallback, useEffect, useState } from 'react'
import { useIam } from '@hanzo/iam/react'
import { Button, Progress, Text, XStack, YStack } from '@hanzo/ui'
import { ORG, bearer, org as sessionOrg, scope as sessionScope } from './lib/session'
import {
  fetchAiLimits,
  formatResetCountdown,
  isWeeklyRollingWindow,
  resetAiLimits,
  type AiLimits,
} from './lib/feedback'

const clampPct = (v: number) => Math.min(100, Math.max(0, Math.round(v)))

export function UsageResetCard({
  apiBase,
  onResetSuccess,
}: {
  apiBase: string
  onResetSuccess?: (next: AiLimits) => void
}) {
  const { isAuthenticated, accessToken } = useIam()
  const [activeOrg, setActiveOrg] = useState(() => sessionOrg())
  const [limits, setLimits] = useState<AiLimits | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [doneNote, setDoneNote] = useState('')

  useEffect(() => {
    setActiveOrg(sessionOrg())
    const onOrg = () => setActiveOrg(sessionOrg())
    window.addEventListener(ORG, onOrg)
    window.addEventListener('storage', onOrg)
    return () => {
      window.removeEventListener(ORG, onOrg)
      window.removeEventListener('storage', onOrg)
    }
  }, [accessToken])

  const token = accessToken || bearer()

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!isAuthenticated || !token) {
        setLimits(null)
        return
      }
      const got = await fetchAiLimits(apiBase, token, { headers: sessionScope(), signal }).catch(() => null)
      if (!signal?.aborted) setLimits(got)
    },
    [apiBase, isAuthenticated, token, activeOrg],
  )

  useEffect(() => {
    const ctrl = new AbortController()
    void load(ctrl.signal)
    return () => ctrl.abort()
  }, [load])

  if (!limits || (!limits.reset && !limits.classes?.ours?.window)) return null

  const ours = limits.classes?.ours
  const rolling = ours?.window
  const rollingLabel = rolling
    ? isWeeklyRollingWindow(rolling, Boolean(limits.session))
      ? 'This week'
      : 'Session'
    : ''
  const reset = limits.reset
  const cooldown = reset && !reset.available ? formatResetCountdown(reset.next_at) : ''

  const runReset = async () => {
    if (!token) return
    setBusy(true)
    setErr('')
    setDoneNote('')
    try {
      const next = await resetAiLimits(apiBase, token, { headers: sessionScope() })
      setLimits(next)
      setConfirming(false)
      setDoneNote('Usage counters reset to 0%.')
      onResetSuccess?.(next)
    } catch (e: unknown) {
      setErr(e instanceof Error && e.message ? e.message : 'Could not reset usage. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <YStack
      gap="$3"
      p="$4"
      rounded="$4"
      borderWidth={1}
      borderColor="$borderColor"
      bg="$panel"
      maxW={760}
      data-slot="usage-weekly-reset"
    >
      {rolling ? (
        <YStack gap="$1.5">
          <XStack justify="space-between" items="baseline" gap="$3">
            <Text fontSize="$3" fontWeight="500" color="$ink">
              {`Hanzo models · ${rollingLabel}`}
            </Text>
            <Text fontSize="$2" color="$soft" fontVariant={['tabular-nums']}>
              {`${clampPct(rolling.percent)}% used`}
            </Text>
          </XStack>
          <Progress
            value={clampPct(rolling.percent)}
            height={6}
            aria-label={`Hanzo models ${rollingLabel}: ${clampPct(rolling.percent)}% used`}
          />
        </YStack>
      ) : null}

      {reset ? (
        reset.available ? (
          confirming ? (
            <YStack gap="$2" data-slot="usage-reset-confirm">
              <Text fontSize="$2" color="$ink">
                Reset your current usage counters to 0%? You get 1 free reset per week.
              </Text>
              <XStack gap="$2" flexWrap="wrap" items="center">
                <Button size="sm" variant="primary" disabled={busy} onClick={() => void runReset()}>
                  {busy ? 'Resetting…' : 'Confirm reset'}
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
                  Cancel
                </Button>
              </XStack>
            </YStack>
          ) : (
            <XStack items="center" justify="space-between" gap="$3" flexWrap="wrap">
              <Text fontSize="$2" color="$soft">
                Hit a limit early? You get 1 free usage reset per week.
              </Text>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                data-slot="usage-reset-button"
                onClick={() => {
                  setErr('')
                  setDoneNote('')
                  setConfirming(true)
                }}
              >
                Reset usage (1 free/week)
              </Button>
            </XStack>
          )
        ) : (
          <Text fontSize="$2" color="$soft" data-slot="usage-reset-cooldown">
            {cooldown
              ? `Free weekly reset available ${cooldown}`
              : 'Free weekly reset already used this week.'}
          </Text>
        )
      ) : null}

      {doneNote ? (
        <Text role="status" fontSize="$2" color="$ink">
          {doneNote}
        </Text>
      ) : null}
      {err ? (
        <Text role="alert" fontSize="$2" color="$bad">
          {err}
        </Text>
      ) : null}
    </YStack>
  )
}
