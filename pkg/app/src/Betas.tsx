'use client'

// The apps in beta: which this reader may open, and the list they ask from.
//
// WHO MAY OPEN ONE is the cloud's answer, never this page's. Each app in beta is a
// principal switch, `beta.<id>`, decided per caller from the validated org and
// person (cloud apps/flags), and GET /v1/flag/platform answers every one for the
// signed-in caller. A SuperAdmin grants one to a person from their CRM record, or
// an admitted beta member unlocks it progressively via POST /v1/marketing/beta/unlock.
// `opens` (lib/betas) reads that answer, the one predicate every caller asks.
//
// WHAT THEY ASKED FOR AND PROGRESSIVE COHORT STATE live on their CRM record
// (apps/marketing): GET /v1/marketing/beta reads both `betas` (requested) and
// controlled-admission unlock progress (`status`, `unlocked`, `availableSlots`,
// `nextUnlockAt`, `queuePosition`); POST /v1/marketing/beta/apply enters the
// cohort (Founders auto-admit), POST /v1/marketing/beta/unlock consumes one
// available slot and grants `beta.<appId>` on the flags peer, and
// POST /v1/marketing/beta/request records an individual ask.
//
// WHICH ARE PUBLIC is lib/optin's answer: a public beta is one an admin promoted,
// on for a reader who opted in to experimental features unless their
// organization turned that off. The cloud still says who is in, through the same
// GET /v1/flag/platform, so `opens` stays the one predicate; a public beta only
// reads as one, and says how to turn it on instead of asking for access.
//
// Signed out, still loading, or on any error nothing is open: a flags outage
// cannot leak an unfinished app.

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { ArrowUpRight, Compass, FlaskConical } from 'lucide-react'
import { useI18n } from '@hanzo/i18n/react'
import { useIam } from '@hanzo/iam/react'
import { Button, Dialog, DialogContent, DialogTitle, Text, XStack, YStack } from '@hanzo/ui'
import { api } from './lib/api'
import { BETAS, GROUPS, HEADING, key, opens, type Beta, type Group } from './lib/betas'
import { useHydrated } from './lib/hydrated'
import { bearer, scope, superAdmin } from './lib/session'
import { hosted } from './lib/host'
import { CHANGED, optin } from './lib/optin'

export interface BetaCohort {
  status: 'none' | 'pending' | 'admitted'
  unlocked: string[]
  completed: string[]
  initialPicks: number
  dailyRate: number
  availableSlots: number
  nextUnlockAt: string
  totalApps: number
  queuePosition: number
}

const EMPTY_COHORT: BetaCohort = {
  status: 'none',
  unlocked: [],
  completed: [],
  initialPicks: 3,
  dailyRate: 1,
  availableSlots: 0,
  nextUnlockAt: '',
  totalApps: 99,
  queuePosition: 0,
}

interface MarketingBetaResponse {
  betas?: string[]
  status?: string
  unlocked?: string[]
  completed?: string[]
  initialPicks?: number
  dailyRate?: number
  availableSlots?: number
  nextUnlockAt?: string
  totalApps?: number
  queuePosition?: number
}

function parseCohort(b: MarketingBetaResponse | null | undefined): BetaCohort {
  if (!b) return EMPTY_COHORT
  const status = b.status === 'admitted' || b.status === 'pending' ? b.status : 'none'
  return {
    status,
    unlocked: Array.isArray(b.unlocked) ? b.unlocked : [],
    completed: Array.isArray(b.completed) ? b.completed : [],
    initialPicks: typeof b.initialPicks === 'number' ? b.initialPicks : 3,
    dailyRate: typeof b.dailyRate === 'number' ? b.dailyRate : 1,
    availableSlots: typeof b.availableSlots === 'number' ? b.availableSlots : 0,
    nextUnlockAt: typeof b.nextUnlockAt === 'string' ? b.nextUnlockAt : '',
    totalApps: typeof b.totalApps === 'number' ? b.totalApps : 99,
    queuePosition: typeof b.queuePosition === 'number' ? b.queuePosition : 0,
  }
}

/** What the cloud said for one token: the switches in force, cohort progress, and what was asked for. */
interface Said {
  flags: Record<string, boolean>
  asked: string[]
  cohort: BetaCohort
  /** The public betas' ids, and the reader's opt-in as the cloud holds it. */
  public: string[]
  blocked: boolean
}

const NONE: Said = { flags: {}, asked: [], cohort: EMPTY_COHORT, public: [], blocked: false }

/** One read per token, shared by every caller on the page. */
let held: { token: string; said: Said; at: number } | null = null
let reading: Promise<void> | null = null
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((f) => f())

/** A switch read this long ago is read again on the next mount. */
const FRESH = 30_000

async function get<T>(path: string): Promise<T | null> {
  const r = await fetch(`${api()}${path}`, { headers: scope() })
  return r.ok ? ((await r.json()) as T) : null
}

function read(token: string): Promise<void> {
  if (reading) return reading
  reading = Promise.all([
    get<{ flags?: Record<string, boolean> }>('/v1/flag/platform').catch(() => null),
    get<MarketingBetaResponse>('/v1/marketing/beta').catch(() => null),
    optin().catch(() => null),
  ])
    .then(([f, b, o]) => {
      held = {
        token,
        said: {
          flags: f?.flags ?? {},
          asked: b?.betas ?? [],
          cohort: parseCohort(b),
          public: o?.public ?? [],
          blocked: o?.blocked ?? false,
        },
        at: Date.now(),
      }
    })
    .finally(() => {
      reading = null
      tell()
    })
  return reading
}

const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => listeners.delete(f)
}

/** The apps in beta as this reader stands: which open, progressive unlock progress, which they asked for, and actions. */
export function useBetas(): {
  /** The one predicate: whether this reader may open the app `id`. */
  open: (id: string) => boolean
  /** Whether they asked for it. */
  asked: (id: string) => boolean
  /** Whether they unlocked it via the progressive beta program. */
  unlocked: (id: string) => boolean
  /** Whether it is a public beta, one an admin promoted (lib/optin). */
  promoted: (id: string) => boolean
  /** Their organization turned experimental features off. */
  blocked: boolean
  /** Progressive beta cohort admission & slot state. */
  cohort: BetaCohort
  /** Ask for these apps. */
  request: (ids: string[]) => Promise<void>
  /** Apply to the controlled progressive beta cohort (Founders auto-admit). */
  apply: () => Promise<void>
  /** Unlock one catalog beta app using an available slot. */
  unlock: (id: string) => Promise<void>
  /** Mark an unlocked beta app as tried/completed. */
  complete: (id: string) => Promise<void>
  /** The cloud has answered for this reader. */
  ready: boolean
} {
  const { t } = useI18n()
  const { accessToken } = useIam()
  const hydrated = useHydrated()
  const [adminRev, setAdminRev] = useState(0)
  const local = hydrated && here()
  const sudo = hydrated && superAdmin()
  const token = accessToken ? bearer() ?? '' : ''
  const now = useSyncExternalStore(subscribe, () => held, () => null)
  useEffect(() => {
    if (token && (!held || held.token !== token || Date.now() - held.at > FRESH)) void read(token)
  }, [token])
  // A change of the opt-in or admin beta override changes what opens: read it all again.
  useEffect(() => {
    const again = () => {
      setAdminRev((n) => n + 1)
      if (token) void read(token)
    }
    window.addEventListener(CHANGED, again)
    window.addEventListener('storage', again)
    return () => {
      window.removeEventListener(CHANGED, again)
      window.removeEventListener('storage', again)
    }
  }, [token])
  const said = token && now?.token === token ? now.said : NONE
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const open = useCallback(
    (id: string) => opens(id, said.flags, sudo, local) || said.cohort.unlocked.includes(id),
    [said, sudo, local, adminRev],
  )
  const asked = useCallback((id: string) => said.asked.includes(id), [said])
  const unlocked = useCallback((id: string) => said.cohort.unlocked.includes(id), [said])
  const promoted = useCallback((id: string) => said.public.includes(id), [said])
  const request = useCallback(
    async (ids: string[]) => {
      const r = await fetch(`${api()}/v1/marketing/beta/request`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...scope() },
        body: JSON.stringify({ betas: ids }),
      })
      if (!r.ok) throw new Error(r.status === 401 ? t('Sign in to ask for access.') : t('The request was not taken ({status}).', { status: r.status }))
      const record = (await r.json()) as MarketingBetaResponse
      if (held && held.token === token) {
        held = {
          ...held,
          said: {
            ...held.said,
            asked: record.betas ?? [...held.said.asked, ...ids],
            cohort: record.status ? parseCohort(record) : held.said.cohort,
          },
        }
        tell()
      }
    },
    [token, t],
  )
  const apply = useCallback(async () => {
    const r = await fetch(`${api()}/v1/marketing/beta/apply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...scope() },
      body: JSON.stringify({ program: 'beta' }),
    })
    if (!r.ok) throw new Error(r.status === 401 ? t('Sign in to join the beta cohort.') : t('Could not join beta ({status}).', { status: r.status }))
    const record = (await r.json()) as MarketingBetaResponse
    if (held && held.token === token) {
      held = {
        ...held,
        said: {
          ...held.said,
          asked: record.betas ?? held.said.asked,
          cohort: parseCohort(record),
        },
      }
      tell()
    }
  }, [token, t])
  const unlock = useCallback(
    async (id: string) => {
      const r = await fetch(`${api()}/v1/marketing/beta/unlock`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...scope() },
        body: JSON.stringify({ appId: id }),
      })
      if (!r.ok) {
        throw new Error(
          r.status === 401
            ? t('Sign in to unlock beta apps.')
            : r.status === 429
              ? t('No unlock slots available yet. Next slot accrues automatically.')
              : t('Could not unlock {id} ({status}).', { id, status: r.status }),
        )
      }
      const record = (await r.json()) as MarketingBetaResponse
      if (held && held.token === token) {
        held = {
          ...held,
          said: {
            ...held.said,
            flags: { ...held.said.flags, [key(id)]: true },
            cohort: parseCohort(record),
          },
        }
        tell()
      }
    },
    [token, t],
  )
  const complete = useCallback(
    async (id: string) => {
      const r = await fetch(`${api()}/v1/marketing/beta/complete`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...scope() },
        body: JSON.stringify({ appId: id }),
      })
      if (!r.ok) return
      const record = (await r.json()) as MarketingBetaResponse
      if (held && held.token === token) {
        held = { ...held, said: { ...held.said, cohort: parseCohort(record) } }
        tell()
      }
    },
    [token],
  )
  return {
    open,
    asked,
    unlocked,
    promoted,
    blocked: said.blocked,
    cohort: said.cohort,
    request,
    apply,
    unlock,
    complete,
    ready: Boolean(token) && now?.token === token,
  }
}

/**
 * Whether this page is served from a developer's own machine, where every app
 * opens: an app nobody can open is an app nobody can work on. The ORIGIN, which
 * no deployment can acquire by configuration.
 */
function here(): boolean {
  if (typeof window === 'undefined') return false
  const host = window.location.hostname
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.local') || /^10\./.test(host) || /^192\.168\./.test(host)
}

function readAppQuery(): string | null {
  if (typeof window === 'undefined') return null
  try {
    const val = new URLSearchParams(window.location.search).get('app')?.trim().toLowerCase()
    return val || null
  } catch {
    return null
  }
}

function formatNextUnlock(iso: string): string {
  if (!iso) return ''
  const ms = Date.parse(iso) - Date.now()
  if (!Number.isFinite(ms) || ms <= 0) return 'ready soon'
  const hours = Math.ceil(ms / 3_600_000)
  if (hours <= 24) return `in ~${hours}h`
  return new Date(iso).toLocaleDateString()
}

/** One app's action: Open where it may (in the app, for one that draws inside it), Unlock if admitted with slots, Requested once asked, else Request access. */
export function Ask({ beta, go }: { beta: Beta; go?: (href: string) => void }) {
  const { t } = useI18n()
  const { open, asked, promoted, blocked, cohort, request, unlock } = useBetas()
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState<string | null>(null)
  if (open(beta.id)) {
    const to = beta.embed !== undefined ? hosted(beta.id) : beta.href
    return to && go ? (
      <Button
        size="sm"
        variant="secondary"
        rounded="$3"
        minH={36}
        borderColor="var(--border-strong)"
        focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
        $max-sm={{ minH: 44 }}
        onPress={() => go(to)}
        data-slot="beta-open"
      >
        {t('Open')}
      </Button>
    ) : (
      <XStack items="center" gap="$1.5" px="$2.5" py="$1" rounded={999} bg="$raised" borderWidth={1} borderColor="$edge" data-slot="beta-on">
        <YStack width={7} height={7} rounded={999} bg="var(--state-online)" aria-hidden />
        <Text fontSize="$1" fontWeight="500" color="$ink">
          {t('You’re in')}
        </Text>
      </XStack>
    )
  }
  if (promoted(beta.id)) {
    return (
      <Text fontSize="$1" color="$soft" data-slot="beta-optin">
        {t(blocked ? 'Turned off by your organization' : 'Turn on experimental features in Settings')}
      </Text>
    )
  }
  if (cohort.status === 'admitted' && cohort.availableSlots > 0) {
    return (
      <YStack items="flex-start" gap="$1">
        <Button
          size="sm"
          rounded="$3"
          minH={36}
          variant="secondary"
          borderColor="var(--border-strong)"
          focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
          $max-sm={{ minH: 44 }}
          disabled={busy}
          data-slot="beta-unlock"
          onPress={() => {
            setBusy(true)
            setWrong(null)
            unlock(beta.id)
              .catch((e: unknown) => setWrong(e instanceof Error ? e.message : String(e)))
              .finally(() => setBusy(false))
          }}
        >
          {t(busy ? 'Unlocking…' : 'Unlock')}
        </Button>
        {wrong ? (
          <Text role="alert" fontSize="$1" color="var(--state-error)">
            {wrong}
          </Text>
        ) : null}
      </YStack>
    )
  }
  if (asked(beta.id)) {
    return (
      <XStack items="center" gap="$1.5" px="$2.5" py="$1" rounded={999} bg="$raised" borderWidth={1} borderColor="$edge" data-slot="beta-requested">
        <YStack width={6} height={6} rounded={999} bg="$soft" aria-hidden />
        <Text fontSize="$1" fontWeight="500" color="$aside">
          {t('Requested')}
        </Text>
      </XStack>
    )
  }
  return (
    <YStack items="flex-start" gap="$1">
      <Button
        size="sm"
        rounded="$3"
        minH={36}
        variant="outline"
        borderColor="var(--border-strong)"
        focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
        $max-sm={{ minH: 44 }}
        disabled={busy}
        data-slot="beta-request"
        onPress={() => {
          setBusy(true)
          setWrong(null)
          request([beta.id])
            .catch((e: unknown) => setWrong(e instanceof Error ? e.message : String(e)))
            .finally(() => setBusy(false))
        }}
      >
        {t(busy ? 'Requesting…' : 'Request access')}
      </Button>
      {wrong ? (
        <Text role="alert" fontSize="$1" color="var(--state-error)">
          {wrong}
        </Text>
      ) : null}
    </YStack>
  )
}

function BetaCard({
  beta: b,
  isOpen,
  isPublic,
  isAsked,
  go,
  highlight = false,
}: {
  beta: Beta
  isOpen: boolean
  isPublic: boolean
  isAsked: boolean
  go?: (href: string) => void
  highlight?: boolean
}) {
  const { t } = useI18n()
  return (
    <YStack
      data-beta={b.id}
      data-focused={highlight ? 'true' : undefined}
      p="$4"
      rounded="$5"
      bg="$panel"
      borderWidth={1}
      borderColor={highlight ? 'var(--border-strong)' : '$edge'}
      gap="$4"
      justify="space-between"
      minW={0}
      transition="quickest"
      hoverStyle={{ bg: '$hover', borderColor: 'var(--border-strong)' }}
    >
      <YStack gap="$1.5" minW={0}>
        <XStack items="center" justify="space-between" gap="$2" flexWrap="wrap">
          <XStack items="center" gap="$2" minW={0} flex={1}>
            <YStack
              width={7}
              height={7}
              rounded={999}
              shrink={0}
              bg={isOpen ? 'var(--state-online)' : isAsked ? '$aside' : '$edge'}
              aria-hidden
            />
            <Text fontSize="$3" fontWeight="600" color="$ink" numberOfLines={1}>
              {b.name}
            </Text>
            {b.hip ? (
              <Text fontSize="$1" color="$soft" fontFamily="$mono">
                {b.hip}
              </Text>
            ) : null}
          </XStack>
          {isPublic ? (
            <XStack px="$2" py="$0.5" rounded={999} bg="$raised" borderWidth={1} borderColor="$edge" data-slot="beta-public">
              <Text fontSize="$1" fontWeight="500" color="$aside">
                {t('Public beta')}
              </Text>
            </XStack>
          ) : null}
        </XStack>
        <Text fontSize="$2" color="$soft" lineHeight="$3">
          {t(b.line)}
        </Text>
      </YStack>
      <XStack items="center" justify="space-between" flexWrap="wrap" gap="$2">
        {b.siteUrl ? (
          <a
            href={b.siteUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{ fontSize: 12, color: 'var(--muted-foreground)', textDecoration: 'none' }}
          >
            {t('Details')} ↗
          </a>
        ) : (
          <span />
        )}
        <Ask beta={b} go={go} />
      </XStack>
    </YStack>
  )
}

/** Every app in beta, searchable and filterable by group, rendered as a responsive 2-column desktop / 1-column mobile grid. */
export function BetasList({ go, focusApp }: { go?: (href: string) => void; focusApp?: string | null }) {
  const { t } = useI18n()
  const { open, asked, promoted } = useBetas()
  const [query, setQuery] = useState('')
  const [groupFilter, setGroupFilter] = useState<'all' | Group>('all')
  const focusedId = focusApp ?? readAppQuery()
  const focused = useMemo(() => (focusedId ? BETAS.find((b) => b.id === focusedId) ?? null : null), [focusedId])

  const normalizedQuery = query.trim().toLowerCase()
  const visibleGroups = useMemo(() => {
    const groups = groupFilter === 'all' ? GROUPS : [groupFilter]
    return groups
      .map((group) => {
        const items = BETAS.filter((b) => {
          if (b.group !== group) return false
          if (!normalizedQuery) return true
          return (
            b.name.toLowerCase().includes(normalizedQuery) ||
            b.id.toLowerCase().includes(normalizedQuery) ||
            b.line.toLowerCase().includes(normalizedQuery) ||
            (b.hip?.toLowerCase().includes(normalizedQuery) ?? false)
          )
        })
        return { group, items }
      })
      .filter((entry) => entry.items.length > 0)
  }, [groupFilter, normalizedQuery])

  return (
    <YStack gap="$5" minW={0} data-slot="betas">
      {focused ? (
        <YStack gap="$2" data-slot="beta-spotlight">
          <Text fontSize="$1" fontWeight="600" color="$soft" textTransform="uppercase" letterSpacing={0.6}>
            {t('Selected application')}
          </Text>
          <BetaCard
            beta={focused}
            isOpen={open(focused.id)}
            isPublic={promoted(focused.id)}
            isAsked={asked(focused.id)}
            go={go}
            highlight
          />
        </YStack>
      ) : null}

      <YStack gap="$2.5" minW={0}>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('Search applications, suites, or HIPs…')}
          aria-label={t('Search beta applications')}
          data-slot="beta-search"
          style={{
            width: '100%',
            padding: '9px 12px',
            borderRadius: 10,
            border: '1px solid var(--border)',
            background: 'var(--card)',
            color: 'var(--foreground)',
            fontSize: 14,
            outline: 'none',
          }}
        />
        <XStack gap="$1.5" flexWrap="wrap">
          <Button
            size="sm"
            variant={groupFilter === 'all' ? 'secondary' : 'outline'}
            rounded={999}
            onPress={() => setGroupFilter('all')}
            data-slot="beta-filter-all"
          >
            {t('All')} ({BETAS.length})
          </Button>
          {GROUPS.map((g) => (
            <Button
              key={g}
              size="sm"
              variant={groupFilter === g ? 'secondary' : 'outline'}
              rounded={999}
              onPress={() => setGroupFilter(g)}
            >
              {t(HEADING[g])}
            </Button>
          ))}
        </XStack>
      </YStack>

      {visibleGroups.length === 0 ? (
        <Text fontSize="$2" color="$soft">
          {t('No matching beta applications found.')}
        </Text>
      ) : (
        visibleGroups.map(({ group, items }) => (
          <YStack key={group} gap="$3" minW={0}>
            <XStack items="center" justify="space-between" gap="$2">
              <Text render="h2" m={0} fontSize="$4" fontWeight="600" color="$ink">
                {t(HEADING[group])}
              </Text>
              <Text fontSize="$1" color="$soft">
                {items.length}
              </Text>
            </XStack>
            <XStack
              display="grid"
              gridTemplateColumns="repeat(2, minmax(0, 1fr))"
              $max-sm={{ gridTemplateColumns: 'minmax(0, 1fr)' }}
              gap="$3"
              minW={0}
            >
              {items.map((b) => (
                <BetaCard
                  key={b.id}
                  beta={b}
                  isOpen={open(b.id)}
                  isPublic={promoted(b.id)}
                  isAsked={asked(b.id)}
                  go={go}
                />
              ))}
            </XStack>
          </YStack>
        ))
      )}
    </YStack>
  )
}

/** The Betas list in a dialog, from the rail's More. */
export function BetasDialog({ open, onOpenChange, go }: { open: boolean; onOpenChange: (open: boolean) => void; go?: (href: string) => void }) {
  const { t } = useI18n()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent maxW={680} width="calc(100vw - 24px)" rounded="$6" gap="$4">
        <YStack gap="$1.5">
          <DialogTitle>{t('Betas')}</DialogTitle>
          <Text fontSize="$2" color="$soft" lineHeight="$3" maxW={540}>
            {t('99-app catalog betas and upcoming models. Pick 3 apps on admission and unlock +1 every day, or request individual access.')}
          </Text>
        </YStack>
        <YStack maxH="62vh" overflowY="auto" overflowX="hidden" paddingInlineEnd="$1">
          <BetasList go={go} />
        </YStack>
        <XStack items="center" justify="space-between" pt="$3" borderTopWidth={1} borderColor="$edge" flexWrap="wrap" gap="$3">
          <Text fontSize="$2" color="$soft">
            {t('Looking for community plugins and MCP tools?')}
          </Text>
          <Button
            size="sm"
            variant="outline"
            rounded="$3"
            minH={36}
            borderColor="var(--border-strong)"
            focusVisibleStyle={{ outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' }}
            $max-sm={{ minH: 44 }}
            onPress={() => window.open('https://hanzo.market', '_blank', 'noopener,noreferrer')}
          >
            <XStack items="center" gap="$1.5">
              <Compass size={14} aria-hidden />
              <Text fontSize="$2" color="$ink">{t('Explore on hanzo.market')}</Text>
              <ArrowUpRight size={13} aria-hidden />
            </XStack>
          </Button>
        </XStack>
      </DialogContent>
    </Dialog>
  )
}

/** Cohort status & Founders Edition banner at the top of /beta. */
function CohortBanner() {
  const { t } = useI18n()
  const { cohort, apply } = useBetas()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  return (
    <YStack
      p="$4"
      rounded="$5"
      bg="$panel"
      borderWidth={1}
      borderColor="$edge"
      gap="$2.5"
      data-slot="beta-cohort"
    >
      <XStack items="center" justify="space-between" flexWrap="wrap" gap="$3">
        <YStack gap="$1" flex={1} minW={240}>
          <Text fontSize="$3" fontWeight="600" color="$ink">
            {cohort.status === 'admitted'
              ? t('Progressive Beta · {unlocked} / {total} unlocked', {
                  unlocked: cohort.unlocked.length,
                  total: cohort.totalApps,
                })
              : cohort.status === 'pending'
                ? t('Beta Waitlist · Position #{pos}', { pos: cohort.queuePosition || '—' })
                : t('99 Apps · Progressive Beta Program')}
          </Text>
          <Text fontSize="$2" color="$soft" lineHeight="$3">
            {cohort.status === 'admitted'
              ? cohort.availableSlots > 0
                ? t('{slots} unlock slot(s) ready now. Choose any beta app below to unlock immediately.', { slots: cohort.availableSlots })
                : t('All current unlock slots used. Next +{rate} unlock {when}.', {
                    rate: cohort.dailyRate,
                    when: formatNextUnlock(cohort.nextUnlockAt),
                  })
              : t('Pick your first 3 beta apps on admission, then unlock +1 app every 24 hours. Founders Edition ($99 one-time) grants lifetime access to first-party apps as released and immediate beta admission (metered usage & extra seats separate).')}
          </Text>
        </YStack>
        <XStack items="center" gap="$2" flexWrap="wrap">
          {cohort.status === 'none' ? (
            <Button
              size="sm"
              variant="secondary"
              rounded="$3"
              minH={36}
              disabled={busy}
              data-slot="beta-apply"
              onPress={() => {
                setBusy(true)
                setErr(null)
                apply()
                  .catch((e: unknown) => setErr(e instanceof Error ? e.message : String(e)))
                  .finally(() => setBusy(false))
              }}
            >
              {t(busy ? 'Joining…' : 'Join beta cohort')}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            rounded="$3"
            minH={36}
            onPress={() => window.open('https://hanzo.ai/founders', '_blank', 'noopener,noreferrer')}
          >
            <XStack items="center" gap="$1">
              <Text fontSize="$2" color="$ink">{t('Founders Edition · $99')}</Text>
              <ArrowUpRight size={13} aria-hidden />
            </XStack>
          </Button>
        </XStack>
      </XStack>
      {err ? (
        <Text role="alert" fontSize="$1" color="var(--state-error)">
          {err}
        </Text>
      ) : null}
    </YStack>
  )
}

/** The Betas view rendered inside the app's main pane under /beta. */
export function BetasPane({ go }: { go?: (href: string) => void }) {
  const { t } = useI18n()
  return (
    <YStack flex={1} minH={0} minW={0} maxW={960} mx="auto" width="100%" px="$4" pt="$6" pb="$9" $max-sm={{ px: '$3', pt: '$4', pb: '$7' }} gap="$6">
      <YStack gap="$1.5" maxW={680}>
        <XStack items="center" gap="$2.5">
          <FlaskConical size={20} color="var(--foreground)" aria-hidden />
          <Text render="h1" m={0} fontSize="$7" lineHeight="$8" fontWeight="600" letterSpacing={-0.42} color="$ink">
            {t('99-app catalog & early access')}
          </Text>
        </XStack>
        <Text fontSize="$3" color="$soft" lineHeight="$4">
          {t('Unlock upcoming applications progressively, manage early access requests for your account, and explore Hanzo models and developer tools.')}
        </Text>
      </YStack>

      <CohortBanner />
      <BetasList go={go} />
    </YStack>
  )
}
