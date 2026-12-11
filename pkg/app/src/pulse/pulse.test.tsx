// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ActivityEntry, InboxAction, InboxCard, PulseCounters, ScheduleRoutine } from '../lib/pulse'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { draw, pulseState, scheduleState, actSpy, reloadSpy } = vi.hoisted(() => {
  const draw = ({
    children,
    onClick,
    onPress,
    disabled,
    'data-slot': slot,
    'data-counter-status': counterStatus,
    'data-card-id': cardId,
    'data-card-kind': cardKind,
    'aria-label': label,
    'aria-selected': selected,
    'aria-pressed': pressed,
    role,
    render,
  }: {
    children?: ReactNode
    onClick?: () => void
    onPress?: () => void
    disabled?: boolean
    'data-slot'?: string
    'data-counter-status'?: string
    'data-card-id'?: string
    'data-card-kind'?: string
    'aria-label'?: string
    'aria-selected'?: boolean
    'aria-pressed'?: boolean
    role?: string
    render?: unknown
  }) => {
    const isH1 = render === 'h1'
    const isButton = Boolean(onClick || onPress || (render && typeof render === 'object'))
    const tag = isH1 ? 'h1' : isButton ? 'button' : 'div'
    return createElement(
      tag,
      {
        onClick: onClick ?? onPress,
        disabled,
        role,
        'data-slot': slot,
        'data-counter-status': counterStatus,
        'data-card-id': cardId,
        'data-card-kind': cardKind,
        'aria-label': label,
        'aria-selected': selected,
        'aria-pressed': pressed,
      },
      children,
    )
  }

  const actSpy = vi.fn(async (_card: InboxCard, _action: InboxAction) => ({ ok: true, idempotencyKey: 'k' }))
  const reloadSpy = vi.fn()

  const pulseState = {
    signedIn: true,
    loading: false,
    error: null as string | null,
    counters: {
      needsYou: { status: 'ready', count: 2 },
      working: { status: 'ready', count: 3 },
      completed: { status: 'ready', count: 5 },
    } as PulseCounters,
    cards: [] as InboxCard[],
    activities: [] as ActivityEntry[],
    busyIds: new Set<string>(),
    cardErrors: {} as Record<string, string>,
    act: actSpy,
    reload: reloadSpy,
  }

  const scheduleState = {
    signedIn: true,
    routines: [] as ScheduleRoutine[],
    loading: false,
    error: null as string | null,
    busyIds: new Set<string>(),
    toggle: vi.fn(async () => {}),
    runNow: vi.fn(async () => {}),
    reload: vi.fn(),
  }

  return { draw, pulseState, scheduleState, actSpy, reloadSpy }
})

vi.mock('@hanzo/i18n', () => ({ phrase: (s: string) => s }))
vi.mock('@hanzo/i18n/react', () => ({
  useI18n: () => ({
    t: (s: string, a?: Record<string, unknown>) => s.replace(/\{(\w+)\}/g, (all, k) => (a && k in a ? String(a[k]) : all)),
    locale: 'en-US',
    dir: 'ltr',
  }),
}))
vi.mock('@hanzo/iam/react', () => ({
  useIam: () => ({ user: { displayName: 'Ada Lovelace' }, isAuthenticated: true, isLoading: false }),
  useOrganizations: () => ({ currentOrgId: 'hanzo' }),
}))
vi.mock('@hanzo/gui', () => ({ Anchor: draw, Box: draw, Text: draw, View: draw, XStack: draw, YStack: draw }))
vi.mock('@hanzo/ui', () => ({
  Box: draw,
  Button: draw,
  Separator: () => createElement('hr'),
  Skeleton: draw,
  Switch: draw,
  Text: draw,
  Textarea: draw,
  View: draw,
  XStack: draw,
  YStack: draw,
}))
vi.mock('@hanzo/ui/agents', () => ({ ChannelHeader: draw }))
vi.mock('@hanzo/ui/chat', () => ({
  Composer: ({ placeholder }: { placeholder?: string }) =>
    createElement('div', { 'data-slot': 'composer', 'data-placeholder': placeholder }),
}))
vi.mock('@hanzo/ai/react', () => ({
  useAgents: () => ({ agents: [] }),
  useInbox: () => ({ channels: [], messages: [], loading: false, error: null, reload: () => {} }),
  usePeople: () => ({ people: [] }),
  useSessions: () => ({ sessions: [], loading: false, error: null, reload: () => {} }),
  useThreads: () => ({ threads: [], loading: false, error: null, reload: () => {} }),
}))
vi.mock('../icons', () => ({ MARKS: new Proxy({}, { get: () => ({ icon: () => null, make: () => null }) }) }))
vi.mock('../card', () => ({ Go: draw, INK: '$ink', Quiet: draw, Row: draw, SOFT: '$soft', CHOSEN: '$edge' }))
vi.mock('../progress', () => ({ Bar: draw }))
vi.mock('../Talk', () => ({ Talk: () => null }))
vi.mock('../Directory', () => ({ Directory: () => null }))
vi.mock('../Schedule', () => ({ Schedule: () => null }))
vi.mock('../channels', () => ({ useChannels: () => ({ channels: [], spaces: [], loading: false }), fromKey: () => null, teamKey: () => 'team:1' }))
vi.mock('../conversations', () => ({ useConversations: () => ({ conversations: [], loading: false, reload: () => {} }), conversationOf: () => null }))
vi.mock('../open', () => ({ useOpen: () => ({ channel: null, openChannel: () => {}, empty: () => {} }) }))
vi.mock('../roster', () => ({ usePeople: () => ({ people: [] }), useAgents: () => ({ agents: [] }), useMe: () => null }))
vi.mock('../lib/session', () => ({ bearer: () => 'tok', hasSession: () => true, org: () => 'hanzo' }))
vi.mock('../lib/hydrated', () => ({ useHydrated: () => true }))
vi.mock('../lib/tap', () => ({ tap: () => {} }))
vi.mock('../lib/dev-mode', () => ({ useDevMode: () => [false, () => {}] }))
vi.mock('../lib/ai', () => ({ useAi: () => ({ client: null }) }))
vi.mock('../lib/home', () => ({ invite: () => '/settings/organization/members', apps: async () => [], projects: async () => [] }))
vi.mock('../lib/promptPlus', () => ({
  usePromptPlus: () => ({ plus: undefined, carried: undefined, composeText: (v: string) => v.trim(), clearCarried: () => {}, hasCarried: false }),
}))
vi.mock('../failed', () => ({ failed: () => [] }))
vi.mock('../watch', () => ({ watch: (id: string) => `/work?session=${id}` }))
vi.mock('../where', () => ({ brand: () => 'Hanzo', site: (p: string) => p }))
vi.mock('../lib/pulse', async (real) => {
  const actual = await real<typeof import('../lib/pulse')>()
  return {
    ...actual,
    usePulseData: () => pulseState,
    useScheduleRoutines: () => scheduleState,
  }
})

const { Home } = await import('../Home')
const { Inbox } = await import('../Inbox')
const { ActivityPane } = await import('./ActivityPane')
const { BriefingPane } = await import('./BriefingPane')
const { SchedulePane } = await import('./SchedulePane')
const { pulseNav } = await import('./nav')
const { place, page } = await import('../lib/host')

function sampleCards(): InboxCard[] {
  return [
    {
      id: 'apr_1',
      kind: 'decision',
      bucket: 'needs_you',
      state: 'pending',
      title: 'Run scoped Factory build on sandbox',
      summary: 'Candidate test suite passed 42/42 checks.',
      why: 'Requires human sign-off for one scoped build (zero deploys).',
      recommendedAction: 'Approve one Factory build for commit 9f2c1a',
      scope: 'hanzoai/sandbox:build',
      risk: 'low',
      cost: '$0.08',
      clause: 'factory.build.once',
      revision: 'rev_9f2c1a',
      origin: { name: 'Dev Agent', kind: 'agent' },
      org: 'hanzo',
      sessionId: 'sess_100',
      runId: 'run_200',
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
      evidence: [{ label: 'Baseline vs candidate report', href: '/dev/run/sess_100', kind: 'run' }],
      source: 'approval',
    },
    {
      id: 'task:88',
      kind: 'todo',
      bucket: 'needs_you',
      state: 'pending',
      title: 'Confirm Q4 vendor invoice',
      origin: { name: 'Ops Lead', kind: 'human' },
      org: 'hanzo',
      taskId: 'HANZO#88',
      projectKey: 'hanzo',
      issueNumber: 88,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
      evidence: [{ label: 'Task HANZO#88', href: '/board', kind: 'task' }],
      source: 'task',
    },
    {
      id: 'read:session:s9',
      kind: 'read',
      bucket: 'needs_you',
      state: 'completed',
      title: 'Overnight benchmark digest ready',
      why: 'Completed session digest ready for review.',
      origin: { name: 'Research Agent', kind: 'agent' },
      org: 'hanzo',
      sessionId: 's9',
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
      evidence: [{ label: 'Session s9', href: '/work?session=s9', kind: 'session' }],
      source: 'session',
      unread: true,
    },
    {
      id: 'task:91',
      kind: 'todo',
      bucket: 'held',
      state: 'pending',
      title: 'Waiting on DNS propagation',
      origin: { name: 'Infra Agent', kind: 'agent' },
      org: 'hanzo',
      taskId: 'HANZO#91',
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
      evidence: [],
      source: 'task',
    },
  ]
}

describe('Home Pulse dashboard', () => {
  beforeEach(() => {
    actSpy.mockClear()
    reloadSpy.mockClear()
    pulseState.signedIn = true
    pulseState.loading = false
    pulseState.error = null
    pulseState.cards = sampleCards()
    pulseState.counters = {
      needsYou: { status: 'ready', count: 2 },
      working: { status: 'ready', count: 3 },
      completed: { status: 'ready', count: 5 },
    }
  })

  test('renders greeting, Ask or delegate anything... prompt, ready counters, prioritized Inbox, and lower-level destinations', () => {
    const html = renderToStaticMarkup(createElement(Home))
    expect(html).toContain('Ada')
    expect(html).toContain('Your entire world of work. One intelligent inbox.')
    expect(html).toContain('data-placeholder="Ask or delegate anything..."')
    expect(html).toContain('data-slot="pulse-counter-needs-you" data-counter-status="ready"')
    expect(html).toContain('data-slot="pulse-counter-working" data-counter-status="ready"')
    expect(html).toContain('data-slot="pulse-counter-completed" data-counter-status="ready"')
    expect(html).toContain('Run scoped Factory build on sandbox')
    for (const dest of ['Sessions', 'Tasks', 'Agents', 'Apps']) {
      expect(html).toContain(dest)
    }
  })

  test('renders honest loading and error states on Pulse counters (never renders 0)', () => {
    pulseState.loading = true
    pulseState.cards = []
    pulseState.counters = {
      needsYou: { status: 'loading' },
      working: { status: 'loading' },
      completed: { status: 'loading' },
    }
    const loadingHtml = renderToStaticMarkup(createElement(Home))
    expect(loadingHtml).toContain('data-counter-status="loading"')
    expect(loadingHtml).toContain('Loading…')

    pulseState.loading = false
    pulseState.error = 'gateway unavailable'
    pulseState.counters = {
      needsYou: { status: 'error', error: 'gateway unavailable' },
      working: { status: 'error', error: 'gateway unavailable' },
      completed: { status: 'error', error: 'gateway unavailable' },
    }
    const errorHtml = renderToStaticMarkup(createElement(Home))
    expect(errorHtml).toContain('data-counter-status="error"')
    expect(errorHtml).toContain('Unavailable')
    expect(errorHtml).toContain('gateway unavailable')
  })
})

describe('Unified Inbox & HIP-1452 Approvals surface', () => {
  let host: HTMLDivElement

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    actSpy.mockClear()
    reloadSpy.mockClear()
    pulseState.signedIn = true
    pulseState.loading = false
    pulseState.error = null
    pulseState.cards = sampleCards()
    pulseState.busyIds = new Set()
    pulseState.cardErrors = {}
  })

  afterEach(() => {
    host.remove()
  })

  test('defaults to Needs you tab, switches to Held/Answered, and shows Decision/To-do/Read metadata and actions', () => {
    const root = createRoot(host)
    act(() => root.render(createElement(Inbox)))

    const needsTab = host.querySelector('[data-slot="inbox-tab-needs_you"]')
    const heldTab = host.querySelector('[data-slot="inbox-tab-held"]')
    const answeredTab = host.querySelector('[data-slot="inbox-tab-answered"]')
    expect(needsTab?.getAttribute('aria-selected')).toBe('true')
    expect(heldTab?.getAttribute('aria-selected')).toBe('false')
    expect(answeredTab?.getAttribute('aria-selected')).toBe('false')

    // Decision, To-do, and Read cards all render with origin, org, IDs, recommended action, and evidence.
    expect(host.textContent).toContain('Run scoped Factory build on sandbox')
    expect(host.textContent).toContain('Dev Agent')
    expect(host.textContent).toContain('Org: hanzo')
    expect(host.textContent).toContain('Session: sess_100')
    expect(host.textContent).toContain('Run: run_200')
    expect(host.textContent).toContain('Recommended: Approve one Factory build for commit 9f2c1a')
    expect(host.textContent).toContain('Baseline vs candidate report')
    expect(host.textContent).toContain('Confirm Q4 vendor invoice')
    expect(host.textContent).toContain('Overnight benchmark digest ready')

    // Approve Decision, Complete To-do, Mark read Read card.
    const approveBtn = host.querySelector('[data-card-id="apr_1"] [data-slot="action-approve"]') as HTMLButtonElement
    const completeBtn = host.querySelector('[data-card-id="task:88"] [data-slot="action-complete"]') as HTMLButtonElement
    const ackBtn = host.querySelector('[data-card-id="read:session:s9"] [data-slot="action-acknowledge"]') as HTMLButtonElement

    act(() => approveBtn.click())
    act(() => completeBtn.click())
    act(() => ackBtn.click())

    expect(actSpy).toHaveBeenNthCalledWith(1, expect.objectContaining({ id: 'apr_1' }), 'approve')
    expect(actSpy).toHaveBeenNthCalledWith(2, expect.objectContaining({ id: 'task:88' }), 'complete')
    expect(actSpy).toHaveBeenNthCalledWith(3, expect.objectContaining({ id: 'read:session:s9' }), 'acknowledge')

    // Switch to Held tab.
    act(() => (heldTab as HTMLButtonElement).click())
    expect(host.textContent).toContain('Waiting on DNS propagation')
    expect(host.textContent).not.toContain('Run scoped Factory build on sandbox')

    act(() => root.unmount())
  })

  test('/approvals focus="decisions" opens the unified Inbox pre-filtered to Decision cards and exposes all 7 unified filters', () => {
    const html = renderToStaticMarkup(createElement(Inbox, { focus: 'decisions' }))
    expect(html).toContain('data-slot="inbox-kind-decision" aria-pressed="true"')
    expect(html).toContain('data-slot="inbox-filter-approvals" aria-pressed="true"')
    for (const id of ['all', 'priority', 'unread', 'mail', 'approvals', 'agents', 'team']) {
      expect(html).toContain(`data-slot="inbox-filter-${id}"`)
    }
    expect(html).toContain('Run scoped Factory build on sandbox')
    expect(html).not.toContain('Confirm Q4 vendor invoice')
    expect(html).not.toContain('Overnight benchmark digest ready')
  })
})

describe('Activity, Briefing, Schedule views and canonical route mapping', () => {
  test('renders Activity (What is happening?), Briefing (What should I know?), and Schedule (What is coming?) with one h1 each', () => {
    pulseState.activities = [
      {
        id: 'act_1',
        kind: 'session',
        title: 'Refactor auth middleware',
        detail: 'Running in hanzoai/cloud',
        actor: 'Dev Agent',
        actorKind: 'agent',
        status: 'running',
        org: 'hanzo',
        sessionId: 'sess_1',
        href: '/work?session=sess_1',
        timestamp: 1_700_000_000_000,
      },
    ]
    scheduleState.routines = [
      {
        id: 'auto_1',
        name: 'Morning engineering brief',
        instructions: 'Summarize overnight PRs and CI health.',
        scheduleLabel: 'Every weekday at 8:00 AM',
        nextRunAt: '2026-12-12T08:00:00Z',
        lastRunAt: null,
        enabled: true,
        ownerKind: 'agent',
        ownerName: 'Chief of Staff',
      },
    ]

    const actHtml = renderToStaticMarkup(createElement(ActivityPane))
    expect(actHtml.match(/<h1\b/g)?.length).toBe(1)
    expect(actHtml).toContain('What is happening?')
    expect(actHtml).toContain('Refactor auth middleware')

    const briefHtml = renderToStaticMarkup(createElement(BriefingPane))
    expect(briefHtml.match(/<h1\b/g)?.length).toBe(1)
    expect(briefHtml).toContain('What should I know?')
    expect(briefHtml).toContain('Overnight benchmark digest ready')

    const schedHtml = renderToStaticMarkup(createElement(SchedulePane))
    expect(schedHtml.match(/<h1\b/g)?.length).toBe(1)
    expect(schedHtml).toContain('What is coming?')
    expect(schedHtml).toContain('Morning engineering brief')
  })

  test('maps /, /home, /inbox, /approvals, /activity, /briefing, /schedule cleanly and exposes canonical nav links', () => {
    expect(place('/')).toEqual({ mode: 'home' })
    expect(place('/home')).toEqual({ mode: 'home' })
    expect(place('/inbox')).toEqual({ mode: 'inbox' })
    expect(place('/inbox/decisions')).toEqual({ mode: 'inbox', focus: 'decisions' })
    expect(place('/approvals')).toEqual({ mode: 'inbox', focus: 'decisions' })
    expect(place('/approvals/apr_42')).toEqual({ mode: 'inbox', focus: 'decisions', itemId: 'apr_42' })
    expect(place('/activity')).toEqual({ mode: 'activity' })
    expect(place('/briefing')).toEqual({ mode: 'briefing' })
    expect(place('/schedule')).toEqual({ mode: 'schedule' })

    expect(page('/')).toBe('/')
    expect(page('/home')).toBe('/')
    expect(page('/inbox')).toBe('/inbox')
    expect(page('/approvals')).toBe('/approvals')
    expect(page('/approvals/apr_42')).toBe('/approvals/:id')
    expect(page('/activity')).toBe('/activity')
    expect(page('/briefing')).toBe('/briefing')
    expect(page('/schedule')).toBe('/schedule')

    const moved: string[] = []
    const groups = pulseNav('home', (to) => moved.push(to))
    expect(groups.map((g) => g.links.map((l) => l.label))).toEqual([
      ['Home', 'Inbox', 'Activity', 'Briefing', 'Schedule'],
      ['Sessions', 'Tasks', 'Agents', 'Apps'],
    ])
    groups[0]!.links[1]!.onPress?.()
    expect(moved).toEqual(['/inbox'])
  })
})
