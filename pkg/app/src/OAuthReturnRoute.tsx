'use client'

import { useEffect, useState } from 'react'
import { useIam } from '@hanzo/iam/react'
import { Button, Text, XStack, YStack } from '@hanzo/ui'
import { bearer, org as sessionOrg } from './lib/session'
import {
  completeParkedOAuthGrant,
  isOAuthPopupWindow,
  OAUTH_RETURN_CHANNEL,
  publishOAuthReturn,
  stripOAuthReturnParams,
  type ParsedOAuthReturn,
} from './lib/oauth-return'

export function OAuthReturnRoute({
  apiBase,
  parsed,
  pathname,
  search,
  onNavigate,
}: {
  apiBase: string
  parsed: ParsedOAuthReturn
  pathname: string
  search: string
  onNavigate: (to: string) => void
}) {
  const { accessToken, isLoading } = useIam()
  const token = accessToken || bearer() || ''
  const [statusText, setStatusText] = useState(
    parsed.kind === 'complete'
      ? `Completing ${parsed.provider} connection…`
      : `Finishing ${parsed.provider} connection…`,
  )
  const [errorText, setErrorText] = useState<string | null>(null)

  useEffect(() => {
    const popup = isOAuthPopupWindow(window)
    const finishInSameTab = () => {
      if (!popup) {
        const cleaned = stripOAuthReturnParams(pathname, search)
        const at = new URLSearchParams(search).get('at')
        if (at === '-/settings/integrations') {
          onNavigate('/settings/integrations')
        } else {
          onNavigate(cleaned)
        }
      }
    }

    if (parsed.kind === 'connected') {
      publishOAuthReturn({
        type: OAUTH_RETURN_CHANNEL,
        provider: parsed.provider,
        ok: true,
        account: parsed.account,
      })
      setStatusText(
        parsed.account
          ? `Connected ${parsed.provider} as ${parsed.account}. You can close this window.`
          : `Connected ${parsed.provider}. You can close this window.`,
      )
      finishInSameTab()
      return
    }

    if (parsed.kind === 'error') {
      publishOAuthReturn({
        type: OAUTH_RETURN_CHANNEL,
        provider: parsed.provider,
        ok: false,
        reason: parsed.reason,
      })
      setErrorText(parsed.reason || `Could not connect ${parsed.provider}.`)
      return
    }

    if (!token) {
      if (!isLoading) {
        setErrorText(`Please sign in to Hanzo to complete your ${parsed.provider} connection.`)
      }
      return
    }

    let live = true
    void completeParkedOAuthGrant({
      apiBase,
      provider: parsed.provider,
      grant: parsed.grant,
      token,
      org: sessionOrg(),
    }).then((answer) => {
      if (!live) return
      publishOAuthReturn(answer)
      if (answer.ok) {
        setStatusText(
          answer.account
            ? `Connected ${parsed.provider} as @${answer.account}.`
            : `Connected ${parsed.provider}.`,
        )
        finishInSameTab()
      } else {
        const why = 'reason' in answer ? answer.reason : ''
        setErrorText(why || `Could not complete ${parsed.provider} connection.`)
      }
    })
    return () => {
      live = false
    }
  }, [apiBase, parsed, pathname, search, token, isLoading, onNavigate])

  return (
    <YStack
      flex={1}
      height="100%"
      items="center"
      justify="center"
      bg="$background"
      p="$5"
      gap="$3"
      data-slot="oauth-return-screen"
    >
      <Text fontSize="$4" fontWeight="600" color="$ink">
        {errorText ? 'Connection could not be completed' : statusText}
      </Text>
      {errorText ? (
        <Text fontSize="$3" color="$soft" data-slot="oauth-return-error">
          {errorText}
        </Text>
      ) : null}
      <XStack gap="$2">
        <Button size="sm" onClick={() => onNavigate('/settings/integrations')}>
          Open Integrations
        </Button>
      </XStack>
    </YStack>
  )
}
