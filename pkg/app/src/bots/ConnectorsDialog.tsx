'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { useIam } from '@hanzo/iam/react'
import { Input, Text, XStack, YStack } from '@hanzo/gui'
import { Dialog, DialogContent, DialogTitle } from '@hanzo/ui'
import { Check, ChevronRight, ExternalLink, Plug, Plus, RefreshCw, Search, X } from 'lucide-react'
import {
  siDropbox,
  siGithub,
  siGooglecalendar,
  siGoogledrive,
  siHubspot,
  siLinear,
  siNotion,
  siQuickbooks,
  siShopify,
  siStripe,
  siSupabase,
} from 'simple-icons'
import { Network } from '../network'
import { api } from '../lib/api'
import { scope } from '../lib/session'
import { enter } from '../lib/destination'
import { GOOGLE_MCP_ENDPOINTS } from '../lib/gmail'
import { RETURN, awaitAnswer } from '../lib/oauth'
import { slackSyncChannels } from './api'
import { CLIP, PILL, ROUND, WORD } from './kit'
import { DIM, FLOOR, GROUND, INK, LINE, PICKED, RAISED } from './ink'

export type ConnectorFilter = 'all' | 'personal' | 'channels' | 'business' | 'productivity'

type SectionId = 'popular' | 'channels' | 'business' | 'productivity'

interface ConnectorDef {
  id: string
  /** Backend provider id when multiple surfaces share one OAuth provider (e.g. google-drive -> google). */
  providerId?: string
  /** Official vendor remote Streamable-HTTP MCP server URL (e.g. https://gmailmcp.googleapis.com/mcp/v1). */
  mcpEndpoint?: string
  name: string
  description: string
  section: SectionId
  filter: 'channels' | 'business' | 'productivity'
  network?: string
  icon?: { path: string; hex: string }
}

export const CONNECTOR_CATALOG: readonly ConnectorDef[] = [
  // Popular
  { id: 'slack', name: 'Slack', description: 'Sync @hanzo to Slack channels, threads, and workspace DMs', section: 'popular', filter: 'channels', network: 'slack' },
  { id: 'github', name: 'GitHub', description: 'Triage PRs, issues, CI runs, and release flows', section: 'popular', filter: 'productivity', icon: siGithub },
  { id: 'linear', name: 'Linear', description: 'Track issues, cycles, projects, and triage', section: 'popular', filter: 'productivity', icon: siLinear },
  {
    id: 'gmail',
    name: 'Gmail',
    description: 'Send email from your Gmail address, or link Official Google Gmail MCP',
    section: 'popular',
    filter: 'productivity',
    network: 'gmail',
    mcpEndpoint: GOOGLE_MCP_ENDPOINTS.gmail,
  },
  {
    id: 'google-drive',
    providerId: 'google',
    name: 'Google Drive',
    description: 'Drive, Docs, Sheets, and Slides',
    section: 'popular',
    filter: 'productivity',
    icon: siGoogledrive,
    mcpEndpoint: GOOGLE_MCP_ENDPOINTS.drive,
  },
  { id: 'whatsapp', name: 'WhatsApp', description: 'Reply to customer and team chats on WhatsApp', section: 'popular', filter: 'channels', network: 'whatsapp' },

  // Messaging & Social
  { id: 'discord', name: 'Discord', description: 'Respond in community servers, channels, and threads', section: 'channels', filter: 'channels', network: 'discord' },
  { id: 'telegram', name: 'Telegram', description: 'Run bots across Telegram chats and groups', section: 'channels', filter: 'channels', network: 'telegram' },
  { id: 'teams', name: 'Microsoft Teams', description: 'Join organization channels and enterprise chats', section: 'channels', filter: 'channels', network: 'teams' },
  { id: 'x', name: 'X', description: 'Post updates, monitor mentions, and reply to DMs', section: 'channels', filter: 'channels', network: 'x' },
  { id: 'instagram', name: 'Instagram', description: 'Publish media and answer Instagram messages', section: 'channels', filter: 'channels', network: 'instagram' },
  { id: 'linkedin', name: 'LinkedIn', description: 'Schedule posts and manage company presence', section: 'channels', filter: 'channels', network: 'linkedin' },
  { id: 'signal', name: 'Signal', description: 'Encrypted direct messages and group alerts', section: 'channels', filter: 'channels', network: 'signal' },
  { id: 'zoom', name: 'Zoom', description: 'Join meetings, summaries, and call transcripts', section: 'channels', filter: 'channels', network: 'zoom' },

  // Small Business
  { id: 'stripe', name: 'Stripe', description: 'Accept payments, inspect invoices, and grow revenue', section: 'business', filter: 'business', icon: siStripe },
  { id: 'hubspot', name: 'HubSpot', description: 'Insights to action in HubSpot CRM', section: 'business', filter: 'business', icon: siHubspot },
  { id: 'shopify', name: 'Shopify', description: 'Orders, catalog inventory, and customer support', section: 'business', filter: 'business', icon: siShopify },
  { id: 'dropbox', name: 'Dropbox', description: 'Find, create, and organize shared files', section: 'business', filter: 'business', icon: siDropbox },
  { id: 'quickbooks', name: 'Intuit QuickBooks', description: 'Accounting, invoices, payments, and payroll', section: 'business', filter: 'business', icon: siQuickbooks },

  // Productivity & Developer
  { id: 'notion', name: 'Notion', description: 'Create docs, tasks, and databases', section: 'productivity', filter: 'productivity', icon: siNotion },
  { id: 'supabase', name: 'Supabase', description: 'Manage and query Postgres databases', section: 'productivity', filter: 'productivity', icon: siSupabase },
  {
    id: 'google-calendar',
    providerId: 'google',
    name: 'Google Calendar',
    description: 'Read availability and schedule events',
    section: 'productivity',
    filter: 'productivity',
    icon: siGooglecalendar,
    mcpEndpoint: GOOGLE_MCP_ENDPOINTS.calendar,
  },
  { id: 'outlook', providerId: 'microsoft', name: 'Outlook', description: 'Read and send Microsoft 365 mail and invites', section: 'productivity', filter: 'productivity', network: 'outlook' },
]

const SECTIONS: readonly { id: SectionId; title: string }[] = [
  { id: 'popular', title: 'Popular' },
  { id: 'channels', title: 'Messaging & Social' },
  { id: 'business', title: 'Small Business' },
  { id: 'productivity', title: 'Productivity & Developer' },
]

const FILTERS: readonly { id: ConnectorFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'personal', label: 'Connected' },
  { id: 'channels', label: 'Messaging & Social' },
  { id: 'business', label: 'Small Business' },
  { id: 'productivity', label: 'Productivity' },
]

interface ProviderState {
  connected: boolean
  available?: boolean
  account?: string
  scope?: 'org' | 'user'
  connectionId?: string
  mcpServerId?: string
  userGoogle?: boolean
}

function backendId(item: ConnectorDef): string {
  return (item.providerId || item.id).toLowerCase()
}

function Mark({ item }: { item: ConnectorDef }) {
  if (item.network) {
    return (
      <YStack width={36} height={36} rounded={10} items="center" justify="center" shrink={0} overflow="hidden">
        <Network transport={item.network} size={36} />
      </YStack>
    )
  }
  if (item.icon) {
    return (
      <YStack
        width={36}
        height={36}
        rounded={10}
        items="center"
        justify="center"
        shrink={0}
        bg={RAISED}
        borderWidth={1}
        borderColor={LINE}
      >
        <svg width={18} height={18} viewBox="0 0 24 24" fill="var(--foreground)" aria-hidden="true">
          <path d={item.icon.path} />
        </svg>
      </YStack>
    )
  }
  return (
    <YStack width={36} height={36} rounded={10} items="center" justify="center" shrink={0} bg={RAISED} borderWidth={1} borderColor={LINE}>
      <Plug size={17} color={INK} aria-hidden />
    </YStack>
  )
}

export function ConnectorsCatalog({
  defaultFilter = 'all',
  embedded = false,
  onClose,
  onConnected,
}: {
  defaultFilter?: ConnectorFilter
  embedded?: boolean
  onClose?: () => void
  onConnected?: () => void
}) {
  const { t } = useI18n()
  const { isAuthenticated, accessToken } = useIam()
  const signed = isAuthenticated && Boolean(accessToken)

  const [filter, setFilter] = useState<ConnectorFilter>(defaultFilter)
  const [query, setQuery] = useState('')
  const [registry, setRegistry] = useState<Record<string, ProviderState>>({})
  const [busyId, setBusyId] = useState<string | null>(null)
  const [pendingOAuth, setPendingOAuth] = useState<string | null>(null)
  const [configuring, setConfiguring] = useState<ConnectorDef | null>(null)
  const [secret, setSecret] = useState('')
  const [statusNote, setStatusNote] = useState<string | null>(null)
  const [syncingSlack, setSyncingSlack] = useState(false)
  const [turn, setTurn] = useState(0)

  const onConnectedRef = useRef(onConnected)
  onConnectedRef.current = onConnected
  const tRef = useRef(t)
  tRef.current = t

  const completeGoogleUserGrant = useCallback(async (grant: string): Promise<{ connected: boolean; account: string }> => {
    const r = await fetch(`${api()}/v1/provider/google/user/complete`, {
      method: 'POST',
      headers: { ...scope(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ grant }),
    })
    if (!r.ok) return { connected: false, account: '' }
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>
    const account = String(j.email ?? j.account ?? j.login ?? '')
    return { connected: j.connected !== false, account }
  }, [])

  const load = useCallback(async () => {
    if (!signed) return
    const headers = scope()
    const next: Record<string, ProviderState> = {}
    const [provRes, connRes, googleUserRes, mcpRes] = await Promise.allSettled([
      fetch(`${api()}/v1/provider`, { headers }).then((r) => (r.ok ? r.json() : null)),
      fetch(`${api()}/v1/connection`, { headers }).then((r) => (r.ok ? r.json() : null)),
      fetch(`${api()}/v1/provider/google/user`, { headers }).then((r) => (r.ok ? r.json() : null)),
      fetch(`${api()}/v1/tool/mcp/servers`, { headers }).then((r) => (r.ok ? r.json() : null)),
    ])
    if (provRes.status === 'fulfilled' && provRes.value?.providers) {
      for (const p of provRes.value.providers as Record<string, unknown>[]) {
        const id = String(p.id ?? '').toLowerCase()
        if (!id) continue
        const link = (p.connection ?? {}) as Record<string, unknown>
        next[id] = {
          connected: Boolean(p.connected),
          available: Boolean(p.available),
          account: String(link.account ?? link.label ?? ''),
          scope: 'org',
        }
      }
    }
    const connRows =
      connRes.status === 'fulfilled'
        ? ((connRes.value?.connections ?? connRes.value?.connectors) as Record<string, unknown>[] | undefined)
        : undefined
    if (Array.isArray(connRows)) {
      for (const c of connRows) {
        const rawId = String(c.id ?? '')
        const prov = String(c.provider ?? rawId.split(':')[0] ?? '').toLowerCase()
        if (!prov) continue
        const account = String(c.account ?? c.label ?? c.name ?? next[prov]?.account ?? '')
        const entry: ProviderState = {
          connected: true,
          available: next[prov]?.available ?? true,
          account,
          scope: next[prov]?.connected ? next[prov]?.scope : 'user',
          connectionId: rawId || `${prov}:default`,
        }
        next[prov] = entry
        if (prov === 'google-user') {
          next.gmail = { ...entry, scope: 'user', userGoogle: true }
        }
      }
    }
    if (googleUserRes.status === 'fulfilled' && googleUserRes.value && typeof googleUserRes.value === 'object') {
      const gu = googleUserRes.value as Record<string, unknown>
      if (gu.connected === true) {
        next.gmail = {
          connected: true,
          available: true,
          account: String(gu.email ?? gu.account ?? gu.login ?? next.gmail?.account ?? ''),
          scope: 'user',
          connectionId: next.gmail?.connectionId,
          userGoogle: true,
        }
      }
    }
    if (mcpRes.status === 'fulfilled' && Array.isArray(mcpRes.value?.servers)) {
      const byUrl = new Map<string, Record<string, unknown>>()
      for (const s of mcpRes.value.servers as Record<string, unknown>[]) {
        const u = String(s.url ?? '').trim().replace(/\/+$/, '')
        if (u) byUrl.set(u, s)
      }
      for (const item of CONNECTOR_CATALOG) {
        if (!item.mcpEndpoint) continue
        const hit = byUrl.get(item.mcpEndpoint.replace(/\/+$/, ''))
        if (hit && !next[item.id]?.connected) {
          next[item.id] = {
            connected: true,
            available: true,
            account: 'Official MCP',
            scope: 'org',
            mcpServerId: String(hit.id ?? ''),
          }
        }
      }
    }
    setRegistry(next)
    if (pendingOAuth && next[pendingOAuth]?.connected) {
      setPendingOAuth(null)
      setStatusNote(tRef.current('Connected {name}.', { name: pendingOAuth }))
      onConnectedRef.current?.()
    }
  }, [signed, pendingOAuth])

  useEffect(() => {
    void load()
  }, [turn, load])

  // Complete a parked `?complete=google&grant=<id>` OAuth return if this page received it directly.
  useEffect(() => {
    if (!signed || typeof window === 'undefined') return
    const q = new URLSearchParams(window.location.search)
    const provider = q.get('complete')
    const grant = q.get('grant')
    const errProvider = q.get('error')
    if (provider !== 'google' && errProvider !== 'google') return

    const nextUrl = new URL(window.location.href)
    for (const k of ['complete', 'grant', 'error', 'reason']) nextUrl.searchParams.delete(k)
    window.history.replaceState(window.history.state, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`)

    if (errProvider === 'google') {
      const reason = q.get('reason') || tRef.current('Could not connect Gmail right now.')
      setStatusNote(reason)
      return
    }
    if (grant) {
      void completeGoogleUserGrant(grant).then(async (res) => {
        await load()
        setStatusNote(
          res.connected
            ? res.account
              ? tRef.current('Connected Gmail ({account}).', { account: res.account })
              : tRef.current('Connected Gmail.')
            : tRef.current('Gmail did not finish connecting. Try again.'),
        )
        if (res.connected) onConnectedRef.current?.()
      })
    }
  }, [signed, completeGoogleUserGrant, load])

  // Re-check live provider status whenever the user returns from an OAuth popup/tab.
  useEffect(() => {
    if (!signed) return
    const refresh = () => {
      if (document.visibilityState === 'visible') void load()
    }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [signed, load])

  useEffect(() => {
    if (!pendingOAuth || !signed) return
    const timer = window.setInterval(() => void load(), 3000)
    return () => window.clearInterval(timer)
  }, [pendingOAuth, signed, load])

  const stateOf = useCallback(
    (item: ConnectorDef): ProviderState | undefined => registry[item.id] ?? registry[backendId(item)],
    [registry],
  )

  const connectItem = async (item: ConnectorDef) => {
    if (!signed) {
      enter()
      return
    }
    const target = backendId(item)
    const state = stateOf(item)
    setBusyId(item.id)
    setStatusNote(null)

    if (state?.connected) {
      try {
        if (state.mcpServerId) {
          await fetch(`${api()}/v1/tool/mcp/servers/${encodeURIComponent(state.mcpServerId)}`, {
            method: 'DELETE',
            headers: scope(),
          }).catch(() => null)
        } else if (item.id === 'gmail' || state.userGoogle) {
          if (state.connectionId) {
            await fetch(`${api()}/v1/connection/${encodeURIComponent(state.connectionId)}`, {
              method: 'DELETE',
              headers: scope(),
            }).catch(() => null)
          }
          await fetch(`${api()}/v1/provider/google/user/disconnect`, {
            method: 'POST',
            headers: { ...scope(), 'Content-Type': 'application/json' },
            body: '{}',
          }).catch(() => null)
        } else if (state.scope === 'user' && state.connectionId) {
          await fetch(`${api()}/v1/connection/${encodeURIComponent(state.connectionId)}`, {
            method: 'DELETE',
            headers: scope(),
          }).catch(() => null)
        } else {
          await fetch(`${api()}/v1/provider/${encodeURIComponent(target)}/disconnect`, {
            method: 'POST',
            headers: { ...scope(), 'Content-Type': 'application/json' },
            body: '{}',
          }).catch(() => null)
        }
      } finally {
        await load()
        setBusyId(null)
        onConnected?.()
      }
      return
    }

    try {
      // Gmail uses the narrow per-user `gmail.send` endpoint (`/v1/provider/google/user/connect`)
      // rather than the org-wide Drive/Sheets `/v1/provider/google/connect` bundle, avoiding
      // Restricted-scope warnings and completing the returned grant cleanly.
      if (item.id === 'gmail') {
        const r = await fetch(`${api()}/v1/provider/google/user/connect`, {
          method: 'POST',
          headers: { ...scope(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ return: RETURN }),
        })
        if (r.ok) {
          const j = (await r.json()) as { authorizeUrl?: string; connected?: boolean }
          if (j.authorizeUrl) {
            const popup = window.open(j.authorizeUrl, 'hanzo-oauth-google', 'width=600,height=700')
            if (popup) {
              setPendingOAuth('gmail')
              setStatusNote(t('Complete Gmail authorization in the popup — only send permission is requested upfront.'))
              awaitAnswer(popup, 'google', (answer) => {
                void (async () => {
                  if (answer) {
                    if (answer.ok) {
                      if (answer.grant) await completeGoogleUserGrant(answer.grant)
                    } else {
                      setStatusNote(('reason' in answer && answer.reason) || t('Could not connect Gmail right now.'))
                    }
                  }
                  setPendingOAuth(null)
                  await load()
                  onConnected?.()
                })()
              })
            } else {
              window.open(j.authorizeUrl, '_blank', 'noopener,noreferrer')
              setPendingOAuth('gmail')
              setStatusNote(
                t('Complete {name} authorization in the opened tab — status updates automatically once approved.', {
                  name: item.name,
                }),
              )
            }
            return
          }
          if (j.connected) {
            await load()
            onConnected?.()
            return
          }
        }
        setConfiguring(item)
        setSecret('')
        return
      }

      const connectPaths = [`/v1/provider/${encodeURIComponent(target)}/connect`]

      for (const p of connectPaths) {
        const r = await fetch(`${api()}${p}`, {
          method: 'POST',
          headers: { ...scope(), 'Content-Type': 'application/json' },
          body: '{}',
        })
        if (r.ok) {
          const j = (await r.json()) as { authorizeUrl?: string; connected?: boolean }
          if (j.authorizeUrl) {
            window.open(j.authorizeUrl, '_blank', 'noopener,noreferrer')
            setPendingOAuth(target)
            setStatusNote(
              t('Complete {name} authorization in the opened tab — status updates automatically once approved.', {
                name: item.name,
              }),
            )
            return
          }
          if (j.connected) {
            await load()
            onConnected?.()
            return
          }
        }
      }
      setConfiguring(item)
      setSecret('')
    } catch {
      setConfiguring(item)
      setSecret('')
    } finally {
      setBusyId(null)
    }
  }

  const connectOfficialMcp = async (item: ConnectorDef) => {
    if (!item.mcpEndpoint) return
    setBusyId(item.id)
    setStatusNote(null)
    try {
      const trimmed = secret.trim()
      const authSecret = trimmed ? (trimmed.startsWith('Bearer ') ? trimmed : `Bearer ${trimmed}`) : undefined
      const r = await fetch(`${api()}/v1/tool/mcp/servers`, {
        method: 'POST',
        headers: { ...scope(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `${item.id}-mcp`,
          url: item.mcpEndpoint,
          transport: 'streamable-http',
          ...(authSecret ? { header: 'Authorization', secret: authSecret } : {}),
        }),
      })
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: { message?: string }; message?: string }
        setStatusNote(
          j.error?.message ||
            j.message ||
            t('Could not add Official {name} MCP server. Ensure you have organization admin permissions.', {
              name: item.name,
            }),
        )
        return
      }
      await load()
      setStatusNote(t('Added Official {name} MCP ({url}).', { name: item.name, url: item.mcpEndpoint }))
      setConfiguring(null)
      setSecret('')
      onConnected?.()
    } finally {
      setBusyId(null)
    }
  }

  const saveCredential = async () => {
    if (!configuring || !secret.trim()) return
    const target = backendId(configuring)
    const token = secret.trim()
    setBusyId(configuring.id)
    setStatusNote(null)
    try {
      let ok = false
      let detail = ''

      // Telegram bot tokens bind directly on the org provider plane (`/v1/provider/telegram/connect`).
      if (target === 'telegram') {
        const r = await fetch(`${api()}/v1/provider/telegram/connect`, {
          method: 'POST',
          headers: { ...scope(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        })
        ok = r.ok
        if (!r.ok) {
          const j = (await r.json().catch(() => ({}))) as { error?: { message?: string }; message?: string }
          detail = j.error?.message || j.message || ''
        }
      } else {
        // Try org-scoped apikey connect first, then per-user `/v1/connection/:provider/credential`.
        const orgRes = await fetch(`${api()}/v1/provider/${encodeURIComponent(target)}/connect`, {
          method: 'POST',
          headers: { ...scope(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ token, apiKey: token }),
        }).catch(() => null)

        if (orgRes?.ok) {
          const j = (await orgRes.json().catch(() => ({}))) as { authorizeUrl?: string }
          if (!j.authorizeUrl) ok = true
        }
        if (!ok) {
          const userRes = await fetch(`${api()}/v1/connection/${encodeURIComponent(target)}/credential`, {
            method: 'POST',
            headers: { ...scope(), 'Content-Type': 'application/json' },
            body: JSON.stringify({ label: 'default', token }),
          }).catch(() => null)
          ok = Boolean(userRes?.ok)
          if (userRes && !userRes.ok) {
            const j = (await userRes.json().catch(() => ({}))) as { error?: { message?: string }; message?: string }
            detail = j.error?.message || j.message || ''
          }
        }
      }

      if (!ok) {
        setStatusNote(
          detail ||
            t('Could not verify credential for {name}. Check the token or workspace OAuth configuration.', {
              name: configuring.name,
            }),
        )
        return
      }

      await load()
      setStatusNote(t('Connected {name}.', { name: configuring.name }))
      setConfiguring(null)
      setSecret('')
      onConnected?.()
    } finally {
      setBusyId(null)
    }
  }

  const handleSlackSync = async () => {
    setSyncingSlack(true)
    setStatusNote(null)
    try {
      const res = await slackSyncChannels()
      setStatusNote(
        res.ok
          ? res.joined !== undefined
            ? t('Synced @hanzo across {n} Slack channels.', { n: res.joined })
            : t('Synced @hanzo across workspace Slack channels.')
          : t('Could not sync Slack channels. Make sure Slack is connected with org admin permissions.'),
      )
      onConnected?.()
    } finally {
      setSyncingSlack(false)
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return CONNECTOR_CATALOG.filter((item) => {
      const st = stateOf(item)
      if (filter === 'personal' && !st?.connected) return false
      if (filter !== 'all' && filter !== 'personal' && item.filter !== filter) return false
      if (!q) return true
      return item.name.toLowerCase().includes(q) || item.description.toLowerCase().includes(q) || item.id.includes(q)
    })
  }, [filter, query, stateOf])

  return (
    <YStack flex={1} minH={0} bg={embedded ? 'transparent' : GROUND}>
      <YStack
        px={embedded ? 0 : 28}
        pt={embedded ? 0 : 22}
        pb={14}
        gap={14}
        borderBottomWidth={1}
        borderColor={LINE}
        bg={embedded ? 'transparent' : FLOOR}
      >
        <XStack items="center" justify="space-between" gap={12} flexWrap="wrap">
          <YStack gap={3}>
            {embedded ? (
              <Text fontSize={14} lineHeight={20} color={DIM}>
                {t('Sync Slack (@hanzo), GitHub, Linear, and MCP servers so your Primary Bot and groups act across your stack.')}
              </Text>
            ) : (
              <>
                <DialogTitle>
                  <Text fontSize={21} lineHeight={27} fontWeight="600" color={INK}>
                    {t('Connectors & Channels')}
                  </Text>
                </DialogTitle>
                <Text fontSize={13} lineHeight={18} color={DIM}>
                  {t('Add @hanzo to Slack, link repos, and connect tools across every bot and group.')}
                </Text>
              </>
            )}
          </YStack>

          <XStack items="center" gap={8}>
            <XStack
              height={34}
              width={220}
              px={11}
              gap={7}
              items="center"
              rounded={999}
              bg={RAISED}
              borderWidth={1}
              borderColor={LINE}
            >
              <Search size={14} color={DIM} aria-hidden />
              <Input
                unstyled
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('Search connectors')}
                aria-label={t('Search connectors')}
                flex={1}
                minW={0}
                color={INK}
                fontSize={13}
                placeholderTextColor="$placeholderColor"
              />
              {query ? (
                <XStack
                  render="button"
                  {...{ type: 'button' }}
                  aria-label={t('Clear search')}
                  onClick={() => setQuery('')}
                  bg="transparent"
                  borderWidth={0}
                  p={0}
                  cursor="pointer"
                >
                  <X size={13} color={DIM} aria-hidden />
                </XStack>
              ) : null}
            </XStack>

            <XStack
              {...ROUND}
              width={34}
              height={34}
              aria-label={t('Refresh connectors')}
              onClick={() => setTurn((n) => n + 1)}
            >
              <RefreshCw size={14} color={DIM} aria-hidden />
            </XStack>

            <XStack
              {...PILL}
              render="button"
              {...{ type: 'button' }}
              height={34}
              px={14}
              bg={INK}
              borderColor={INK}
              onClick={() =>
                setConfiguring({
                  id: 'openai',
                  name: t('API Key Credential'),
                  description: t('Store a verified provider API token in KMS'),
                  section: 'productivity',
                  filter: 'productivity',
                })
              }
            >
              <Plus size={13} color="var(--background)" aria-hidden />
              <Text {...WORD} fontSize={13} color="var(--background)">
                {t('Add token')}
              </Text>
            </XStack>

            {onClose ? (
              <XStack {...ROUND} width={34} height={34} aria-label={t('Close connectors')} onClick={onClose}>
                <X size={15} color={INK} aria-hidden />
              </XStack>
            ) : null}
          </XStack>
        </XStack>

        <XStack items="center" gap={6} flexWrap="wrap">
          {FILTERS.map((f) => {
            const active = filter === f.id
            return (
              <XStack
                key={f.id}
                render="button"
                {...{ type: 'button', 'aria-pressed': active }}
                onClick={() => setFilter(f.id)}
                height={30}
                px={13}
                rounded={999}
                items="center"
                bg={active ? PICKED : 'transparent'}
                borderWidth={1}
                borderColor={active ? LINE : 'transparent'}
                cursor="pointer"
                hoverStyle={{ bg: PICKED }}
              >
                <Text fontSize={13} lineHeight={18} fontWeight={active ? '500' : '400'} color={active ? INK : DIM}>
                  {t(f.label)}
                </Text>
              </XStack>
            )
          })}
        </XStack>
      </YStack>

      {configuring ? (
        <YStack px={embedded ? 0 : 28} py={14} gap={10} bg={RAISED} borderBottomWidth={1} borderColor={LINE}>
          <XStack items="center" justify="space-between" gap={10}>
            <XStack items="center" gap={10}>
              <Mark item={configuring} />
              <YStack>
                <Text fontSize={14} lineHeight={19} fontWeight="600" color={INK}>
                  {t('Connect {name}', { name: configuring.name })}
                </Text>
                <Text fontSize={12} lineHeight={17} color={DIM}>
                  {configuring.mcpEndpoint
                    ? t('Add Official {name} MCP ({url}), or seal an OAuth / API token in KMS.', {
                        name: configuring.name,
                        url: configuring.mcpEndpoint,
                      })
                    : t('Paste an API key or bot token for {name}. Verified live before sealing in KMS.', {
                        name: configuring.name,
                      })}
                </Text>
              </YStack>
            </XStack>
            <XStack {...ROUND} width={28} height={28} aria-label={t('Cancel')} onClick={() => setConfiguring(null)}>
              <X size={14} color={DIM} aria-hidden />
            </XStack>
          </XStack>
          <XStack gap={8} items="center" flexWrap="wrap">
            <Input
              unstyled
              autoFocus
              type="password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder={
                configuring.mcpEndpoint
                  ? t('Optional OAuth bearer token for {name} MCP', { name: configuring.name })
                  : `${configuring.name} token`
              }
              aria-label={t('{name} credential', { name: configuring.name })}
              flex={1}
              minW={200}
              height={36}
              px={12}
              rounded={9}
              bg={GROUND}
              borderWidth={1}
              borderColor={LINE}
              color={INK}
              fontSize={13}
              placeholderTextColor="$placeholderColor"
            />
            {configuring.mcpEndpoint ? (
              <XStack
                {...PILL}
                render="button"
                {...{ type: 'button' }}
                height={36}
                px={14}
                bg={PICKED}
                borderColor={LINE}
                onClick={() => void connectOfficialMcp(configuring)}
              >
                <Plug size={13} color={INK} aria-hidden />
                <Text {...WORD} fontSize={13} color={INK}>
                  {t('Add Official MCP')}
                </Text>
              </XStack>
            ) : null}
            <XStack
              {...PILL}
              render="button"
              {...{ type: 'button' }}
              height={36}
              px={16}
              bg={INK}
              borderColor={INK}
              opacity={secret.trim() ? 1 : 0.45}
              onClick={() => void saveCredential()}
            >
              <Text {...WORD} fontSize={13} color="var(--background)">
                {t('Verify & Save')}
              </Text>
            </XStack>
          </XStack>
        </YStack>
      ) : null}

      {statusNote ? (
        <XStack px={embedded ? 0 : 28} py={9} bg={RAISED} borderBottomWidth={1} borderColor={LINE} items="center" justify="space-between" gap={8}>
          <Text fontSize={12} lineHeight={17} color={INK}>
            {statusNote}
          </Text>
          <XStack render="button" {...{ type: 'button' }} onClick={() => setStatusNote(null)} bg="transparent" borderWidth={0} cursor="pointer">
            <X size={13} color={DIM} aria-hidden />
          </XStack>
        </XStack>
      ) : null}

      <YStack flex={1} minH={0} overflowY={embedded ? undefined : 'auto'} px={embedded ? 0 : 28} py={20} gap={24}>
        {SECTIONS.map((sec) => {
          const items = filtered.filter((i) => i.section === sec.id)
          if (!items.length) return null
          return (
            <YStack key={sec.id} gap={10}>
              <XStack items="center" gap={4}>
                <Text fontSize={13} lineHeight={18} fontWeight="600" color={INK}>
                  {t(sec.title)}
                </Text>
                <ChevronRight size={14} color={DIM} aria-hidden />
              </XStack>

              <XStack flexWrap="wrap" columnGap={24} rowGap={6}>
                {items.map((item) => {
                  const state = stateOf(item)
                  const connected = Boolean(state?.connected)
                  const waiting = pendingOAuth === item.id || pendingOAuth === backendId(item)
                  const busy = busyId === item.id
                  const isSlack = item.id === 'slack'
                  return (
                    <XStack
                      key={item.id}
                      data-connector={item.id}
                      width="calc(50% - 12px)"
                      $max-md={{ width: '100%' }}
                      minH={60}
                      px={10}
                      py={8}
                      rounded={12}
                      items="center"
                      gap={12}
                      hoverStyle={{ bg: RAISED }}
                    >
                      <Mark item={item} />
                      <YStack flex={1} minW={0} gap={1}>
                        <Text {...CLIP} fontSize={14} lineHeight={19} fontWeight="500" color={INK}>
                          {item.name}
                        </Text>
                        <Text {...CLIP} fontSize={12} lineHeight={17} color={DIM}>
                          {connected && state?.account
                            ? `${t('Connected')} · ${state.account}`
                            : waiting
                              ? t('Waiting for authorization…')
                              : item.description}
                        </Text>
                      </YStack>

                      {isSlack && connected ? (
                        <XStack
                          render="button"
                          {...{ type: 'button' }}
                          disabled={syncingSlack}
                          onClick={() => void handleSlackSync()}
                          height={30}
                          px={10}
                          rounded={999}
                          items="center"
                          gap={5}
                          bg={RAISED}
                          borderWidth={1}
                          borderColor={LINE}
                          cursor="pointer"
                          opacity={syncingSlack ? 0.5 : 1}
                          hoverStyle={{ bg: PICKED }}
                        >
                          <RefreshCw size={12} color={INK} aria-hidden />
                          <Text fontSize={12} lineHeight={16} fontWeight="500" color={INK}>
                            {syncingSlack ? t('Syncing…') : t('Sync channels')}
                          </Text>
                        </XStack>
                      ) : null}

                      {item.mcpEndpoint && !connected ? (
                        <XStack
                          render="button"
                          {...{ type: 'button' }}
                          aria-label={t('Configure {name} Official MCP', { name: item.name })}
                          disabled={busy}
                          onClick={() => {
                            setConfiguring(item)
                            setSecret('')
                          }}
                          height={30}
                          px={10}
                          rounded={999}
                          items="center"
                          gap={5}
                          bg="transparent"
                          borderWidth={1}
                          borderColor={LINE}
                          cursor="pointer"
                          opacity={busy ? 0.5 : 1}
                          hoverStyle={{ bg: PICKED }}
                        >
                          <Plug size={12} color={DIM} aria-hidden />
                          <Text fontSize={12} lineHeight={16} fontWeight="500" color={DIM}>
                            MCP
                          </Text>
                        </XStack>
                      ) : null}

                      <XStack
                        render="button"
                        {...{ type: 'button' }}
                        aria-label={connected ? t('Disconnect {name}', { name: item.name }) : t('Connect {name}', { name: item.name })}
                        disabled={busy}
                        onClick={() => void connectItem(item)}
                        height={30}
                        minW={30}
                        px={connected || isSlack ? 11 : 8}
                        rounded={999}
                        items="center"
                        justify="center"
                        gap={5}
                        bg={connected ? PICKED : isSlack ? INK : RAISED}
                        borderWidth={1}
                        borderColor={connected ? LINE : isSlack ? INK : LINE}
                        cursor="pointer"
                        opacity={busy ? 0.5 : 1}
                        hoverStyle={{ bg: connected ? PICKED : isSlack ? INK : PICKED, opacity: isSlack && !connected ? 0.9 : 1 }}
                      >
                        {connected ? (
                          <>
                            <Check size={13} color={INK} aria-hidden />
                            <Text fontSize={12} lineHeight={16} fontWeight="500" color={INK}>
                              {t('Connected')}
                            </Text>
                          </>
                        ) : isSlack ? (
                          <>
                            <ExternalLink size={12} color="var(--background)" aria-hidden />
                            <Text fontSize={12} lineHeight={16} fontWeight="500" color="var(--background)">
                              {t('Add to Slack')}
                            </Text>
                          </>
                        ) : (
                          <>
                            <Plus size={14} color={INK} aria-hidden />
                            <Text fontSize={12} lineHeight={16} fontWeight="500" color={INK}>
                              {t('Connect')}
                            </Text>
                          </>
                        )}
                      </XStack>
                    </XStack>
                  )
                })}
              </XStack>
            </YStack>
          )
        })}

        {filtered.length === 0 ? (
          <YStack py={36} items="center" gap={8}>
            <Text fontSize={14} lineHeight={20} color={DIM}>
              {filter === 'personal' && !query
                ? t('No connectors active yet. Switch to All to add @hanzo to Slack, connect GitHub, Linear, and more.')
                : t('No connectors match “{query}”.', { query })}
            </Text>
          </YStack>
        ) : null}
      </YStack>
    </YStack>
  )
}

export function ConnectorsDialog({
  open,
  onOpenChange,
  defaultFilter = 'all',
  onConnected,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultFilter?: ConnectorFilter
  onConnected?: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        width="94vw"
        maxW={880}
        p={0}
        showCloseButton={false}
        bg={GROUND}
        borderWidth={1}
        borderColor={LINE}
        rounded={16}
        overflow="hidden"
      >
        <YStack height="82vh" maxH="86vh" bg={GROUND}>
          <ConnectorsCatalog
            defaultFilter={defaultFilter}
            onClose={() => onOpenChange(false)}
            onConnected={onConnected}
          />
        </YStack>
      </DialogContent>
    </Dialog>
  )
}
