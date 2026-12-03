'use client'

import { useCallback, useEffect, useState } from 'react'
import { useIam } from '@hanzo/iam/react'
import { Button, Text, XStack, YStack } from '@hanzo/ui'
import { Check, ExternalLink, RefreshCw } from 'lucide-react'
import { bearer, org as sessionOrg } from './lib/session'
import {
  GITHUB_CHANGED_EVENT,
  OAUTH_RETURN_CHANNEL,
  oauthReturnUrlForHost,
  summarizeGitHubConnection,
} from './lib/oauth-return'

interface GitHubUserStatus {
  configured?: boolean
  connected?: boolean
  login?: string
}

interface GitHubInstallationRow {
  login?: string
  type?: string
  connected?: boolean
  grant?: string
  htmlUrl?: string
}

interface LinkedAccountRow {
  provider?: string
  username?: string
  externalId?: string
  connected?: boolean
}

/**
 * Live GitHub connection card for Settings (Integrations / Channels).
 *
 * Reads actual server state from `GET /v1/provider/github/user` (personal OAuth),
 * `GET /v1/provider/github/installations` (org GitHub App installations), and
 * `GET /v1/iam/linked-accounts`, and initiates GitHub OAuth via
 * `POST /v1/provider/github/user/connect`.
 */
export function GitHubConnectionCard({ apiBase }: { apiBase: string }) {
  const { isAuthenticated, accessToken, login } = useIam()
  const token = accessToken || bearer() || ''
  const [status, setStatus] = useState<GitHubUserStatus | null>(null)
  const [installations, setInstallations] = useState<GitHubInstallationRow[]>([])
  const [iamGithub, setIamGithub] = useState('')
  const [authExpired, setAuthExpired] = useState(false)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const authHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { Authorization: `Bearer ${token}` }
    const activeOrg = sessionOrg()
    if (activeOrg) h['X-Org-Id'] = activeOrg
    return h
  }, [token])

  const load = useCallback(async () => {
    if (!token) return
    setLoading(true)
    setAuthExpired(false)
    const base = apiBase.replace(/\/+$/, '')
    const headers = authHeaders()
    try {
      const [userRes, installsRes, linkedRes] = await Promise.all([
        fetch(`${base}/v1/provider/github/user`, { headers }).catch(() => null),
        fetch(`${base}/v1/provider/github/installations`, { headers }).catch(() => null),
        fetch(`${base}/v1/iam/linked-accounts`, { headers }).catch(() => null),
      ])
      if (userRes?.status === 401 || installsRes?.status === 401) {
        setAuthExpired(true)
      }
      if (userRes?.ok) {
        const j = (await userRes.json().catch(() => null)) as GitHubUserStatus | null
        if (j) setStatus(j)
      }
      if (installsRes?.ok) {
        const j = (await installsRes.json().catch(() => null)) as
          | { installations?: GitHubInstallationRow[]; data?: GitHubInstallationRow[] }
          | GitHubInstallationRow[]
          | null
        const rows = Array.isArray(j) ? j : (j?.installations ?? j?.data ?? [])
        setInstallations(rows.filter((r) => Boolean(r?.connected && r?.login)))
      }
      if (linkedRes?.ok) {
        const j = (await linkedRes.json().catch(() => null)) as
          | { accounts?: LinkedAccountRow[]; linkedAccounts?: LinkedAccountRow[]; github?: string }
          | LinkedAccountRow[]
          | null
        const rows = Array.isArray(j) ? j : (j?.accounts ?? j?.linkedAccounts ?? [])
        const gh = rows.find((r) => String(r?.provider ?? '').toLowerCase() === 'github')
        const id = gh?.username || gh?.externalId || (!Array.isArray(j) && j?.github ? j.github : '')
        if (id) setIamGithub(id)
      }
    } finally {
      setLoading(false)
    }
  }, [apiBase, authHeaders, token])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onChanged = () => void load()
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return
      const d = ev.data as { type?: string; provider?: string; ok?: boolean; account?: string; reason?: string } | null
      if (d?.type !== OAUTH_RETURN_CHANNEL || d.provider !== 'github') return
      setBusy(false)
      if (d.ok) {
        setMessage(d.account ? `Connected GitHub as @${d.account}.` : 'GitHub connected.')
        void load()
      } else {
        setMessage(d.reason ? `GitHub connection failed: ${d.reason}` : 'GitHub connection did not complete.')
      }
    }
    const onStorage = (ev: StorageEvent) => {
      if (ev.key !== OAUTH_RETURN_CHANNEL || !ev.newValue) return
      try {
        const d = JSON.parse(ev.newValue) as { type?: string; provider?: string; ok?: boolean; account?: string; reason?: string }
        if (d?.type !== OAUTH_RETURN_CHANNEL || d.provider !== 'github') return
        setBusy(false)
        if (d.ok) {
          setMessage(d.account ? `Connected GitHub as @${d.account}.` : 'GitHub connected.')
          void load()
        } else if (d.reason) {
          setMessage(`GitHub connection failed: ${d.reason}`)
        }
      } catch {
        // ignore
      }
    }
    let bc: BroadcastChannel | null = null
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(OAUTH_RETURN_CHANNEL)
        bc.onmessage = (ev) => {
          const d = ev.data as { type?: string; provider?: string; ok?: boolean; account?: string; reason?: string } | null
          if (d?.type !== OAUTH_RETURN_CHANNEL || d.provider !== 'github') return
          setBusy(false)
          if (d.ok) {
            setMessage(d.account ? `Connected GitHub as @${d.account}.` : 'GitHub connected.')
            void load()
          } else if (d.reason) {
            setMessage(`GitHub connection failed: ${d.reason}`)
          }
        }
      } catch {
        // ignore
      }
    }
    window.addEventListener(GITHUB_CHANGED_EVENT, onChanged)
    window.addEventListener('message', onMessage)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(GITHUB_CHANGED_EVENT, onChanged)
      window.removeEventListener('message', onMessage)
      window.removeEventListener('storage', onStorage)
      bc?.close()
    }
  }, [load])

  if (!isAuthenticated && !token) return null

  const connectGitHub = async () => {
    setBusy(true)
    setMessage('')
    try {
      const base = apiBase.replace(/\/+$/, '')
      const returnUrl = oauthReturnUrlForHost(window.location.origin)
      const res = await fetch(`${base}/v1/provider/github/user/connect`, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ return: returnUrl }),
      })
      const body = (await res.json().catch(() => ({}))) as {
        authorizeUrl?: string
        error?: string | { message?: string }
        message?: string
      }
      if (!res.ok || !body.authorizeUrl) {
        const detail =
          (typeof body.error === 'string' ? body.error : body.error?.message) ||
          body.message ||
          `Could not start GitHub sign-in (HTTP ${res.status}).`
        setMessage(detail)
        setBusy(false)
        return
      }
      const popup = window.open(body.authorizeUrl, 'hanzo-oauth-github', 'width=640,height=740')
      if (!popup) {
        window.location.assign(body.authorizeUrl)
        return
      }
      setMessage('Complete GitHub authorization in the popup window — status updates automatically.')
      const timer = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(timer)
          setBusy(false)
          void load()
        }
      }, 400)
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not reach GitHub connect endpoint.')
      setBusy(false)
    }
  }

  const disconnectGitHub = async () => {
    setBusy(true)
    setMessage('')
    try {
      const base = apiBase.replace(/\/+$/, '')
      const res = await fetch(`${base}/v1/provider/github/user/disconnect`, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: '{}',
      })
      if (!res.ok) {
        setMessage(`Could not disconnect GitHub (HTTP ${res.status}).`)
      } else {
        setMessage('GitHub disconnected.')
        await load()
        window.dispatchEvent(new Event(GITHUB_CHANGED_EVENT))
      }
    } catch {
      setMessage('Could not disconnect GitHub right now.')
    } finally {
      setBusy(false)
    }
  }

  const { userConnected, appConnected, connected, badgeLabel, installationsLabel } = summarizeGitHubConnection(
    status,
    installations,
  )

  return (
    <YStack
      gap="$2.5"
      p="$4"
      rounded="$4"
      borderWidth={1}
      borderColor="$borderColor"
      bg="$panel"
      maxW={640}
      mb="$4"
      data-slot="github-connection-card"
    >
      <XStack items="center" justify="space-between" gap="$2" flexWrap="wrap">
        <Text fontSize="$4" fontWeight="600" color="$ink">
          GitHub Account &amp; Repository Access
        </Text>
        {authExpired ? (
          <Text fontSize="$2" color="$soft" data-slot="github-auth-expired">
            Session expired
          </Text>
        ) : connected ? (
          <XStack items="center" gap="$1" data-slot="github-connected-badge">
            <Check size={14} aria-hidden />
            <Text fontSize="$2" fontWeight="600" color="$ink">
              {badgeLabel}
            </Text>
          </XStack>
        ) : (
          <Text fontSize="$2" color="$soft" data-slot="github-status-text">
            {loading ? 'Checking…' : 'Not connected'}
          </Text>
        )}
      </XStack>

      <Text fontSize="$2" color="$soft">
        Connect your GitHub account via OAuth or the Hanzo GitHub App so Hanzo can access your repositories and sync pull requests.
      </Text>

      {appConnected ? (
        <Text fontSize="$2" color="$soft" data-slot="github-app-installations">
          GitHub App installed: {installationsLabel}
        </Text>
      ) : null}

      {iamGithub ? (
        <Text fontSize="$2" color="$soft" data-slot="github-iam-identity">
          GitHub identity linked: {iamGithub}
        </Text>
      ) : null}

      <XStack gap="$2" flexWrap="wrap" items="center">
        {authExpired ? (
          <Button
            size="sm"
            data-slot="github-signin-again"
            onClick={() => void login()}
          >
            Sign in again
          </Button>
        ) : null}

        <Button
          size="sm"
          disabled={busy}
          data-slot="github-connect-button"
          onClick={() => void connectGitHub()}
        >
          <XStack items="center" gap="$1.5">
            <Text color="inherit">
              {busy
                ? 'Connecting GitHub…'
                : userConnected
                  ? 'Reconnect GitHub'
                  : appConnected
                    ? 'Link personal GitHub OAuth'
                    : 'Connect GitHub'}
            </Text>
            <ExternalLink size={12} aria-hidden />
          </XStack>
        </Button>

        {userConnected ? (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            data-slot="github-disconnect-button"
            onClick={() => void disconnectGitHub()}
          >
            Disconnect
          </Button>
        ) : null}

        <Button
          size="sm"
          variant="ghost"
          disabled={loading}
          aria-label="Refresh GitHub status"
          onClick={() => void load()}
        >
          <RefreshCw size={13} aria-hidden />
        </Button>
      </XStack>

      {message ? (
        <Text fontSize="$2" color="$soft" data-slot="github-connect-message">
          {message}
        </Text>
      ) : null}
    </YStack>
  )
}
