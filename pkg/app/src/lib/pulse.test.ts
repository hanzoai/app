import { describe, expect, test, vi } from 'vitest'
import type { AiClient, Session } from '@hanzo/ai'
import {
  computePulseCounters,
  createActionGuard,
  executeInboxAction,
  fetchApprovalsSource,
  fetchAutoRunsSource,
  fetchTasksSource,
  matchesInboxFilter,
  normalizeMailThreadCards,
  pulseGreeting,
  sortInboxCards,
  type InboxCard,
} from './pulse'
import { isValidIdempotencyKey } from './inboxMail'

function makeCard(overrides: Partial<InboxCard> = {}): InboxCard {
  return {
    id: 'apr_1',
    kind: 'decision',
    bucket: 'needs_you',
    state: 'pending',
    title: 'Approve scoped Factory build',
    why: 'Policy gate requires human approval before build execution.',
    recommendedAction: 'Approve build for commit abc123',
    scope: 'factory.build.sandbox',
    risk: 'low',
    cost: '$0.12',
    clause: 'factory.build.scoped',
    revision: 'sha256:rev-1',
    policyVersion: 2,
    origin: { name: 'Dev Agent', kind: 'agent' },
    org: 'hanzo',
    sessionId: 'sess_1',
    runId: 'run_1',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_001_000,
    evidence: [{ label: 'Run diff', href: '/dev/run/sess_1', kind: 'run' }],
    source: 'approval',
    ...overrides,
  }
}

describe('computePulseCounters — honest loading, signed-out, error, and ready states', () => {
  test('returns signed_out (never 0) when unauthenticated', () => {
    const counters = computePulseCounters({
      signedIn: false,
      cards: [],
      sessions: [],
      runningAutoRuns: 0,
      completedAutoRuns: 0,
      approvalsState: { loading: false, error: null },
      autoRunsState: { loading: false, error: null },
      tasksState: { loading: false, error: null },
      sessionsState: { loading: false, error: null },
    })
    expect(counters).toEqual({
      needsYou: { status: 'signed_out' },
      working: { status: 'signed_out' },
      completed: { status: 'signed_out' },
    })
  })

  test('returns loading (never 0) while backing reads are still in flight', () => {
    const counters = computePulseCounters({
      signedIn: true,
      cards: [],
      sessions: [],
      runningAutoRuns: 0,
      completedAutoRuns: 0,
      approvalsState: { loading: true, error: null },
      autoRunsState: { loading: false, error: null },
      tasksState: { loading: false, error: null },
      sessionsState: { loading: true, error: null },
    })
    expect(counters.needsYou).toEqual({ status: 'loading' })
    expect(counters.working).toEqual({ status: 'loading' })
    expect(counters.completed).toEqual({ status: 'loading' })
  })

  test('surfaces honest error states (never 0) when sources fail', () => {
    const counters = computePulseCounters({
      signedIn: true,
      cards: [],
      sessions: [],
      runningAutoRuns: 0,
      completedAutoRuns: 0,
      approvalsState: { loading: false, error: new Error('approvals 503') },
      autoRunsState: { loading: false, error: null },
      tasksState: { loading: false, error: null },
      sessionsState: { loading: false, error: null },
    })
    expect(counters.needsYou).toEqual({ status: 'error', error: 'approvals 503' })
    // Working and Completed do not depend on approvals, so they remain ready.
    expect(counters.working).toEqual({ status: 'ready', count: 0 })
    expect(counters.completed).toEqual({ status: 'ready', count: 0 })
  })

  test('computes exact Needs you, Working, and Completed counts when all sources are ready', () => {
    const cards: InboxCard[] = [
      makeCard({ id: 'd1', kind: 'decision', bucket: 'needs_you', state: 'pending' }),
      makeCard({ id: 't1', kind: 'todo', bucket: 'needs_you', state: 'pending', source: 'task' }),
      makeCard({ id: 't2', kind: 'todo', bucket: 'held', state: 'pending', source: 'task' }),
      makeCard({ id: 't3', kind: 'todo', bucket: 'answered', state: 'completed', source: 'task' }),
      makeCard({ id: 'd2', kind: 'decision', bucket: 'answered', state: 'approved' }),
      makeCard({ id: 'r1', kind: 'read', bucket: 'needs_you', state: 'completed', unread: true, source: 'session' }),
    ]
    const sessions = [
      { id: 's1', status: 'running' },
      { id: 's2', status: 'running' },
      { id: 's3', status: 'done' },
    ] as Session[]

    const counters = computePulseCounters({
      signedIn: true,
      cards,
      sessions,
      runningAutoRuns: 1,
      completedAutoRuns: 2,
      approvalsState: { loading: false, error: null },
      autoRunsState: { loading: false, error: null },
      tasksState: { loading: false, error: null },
      sessionsState: { loading: false, error: null },
    })

    // Needs you counts blocking Decisions + actionable To-dos (unread Read cards do not inflate approval gates).
    expect(counters.needsYou).toEqual({ status: 'ready', count: 2 })
    // Working = 2 running sessions + 1 running auto run.
    expect(counters.working).toEqual({ status: 'ready', count: 3 })
    // Completed = 1 done session + 1 completed todo + 1 decided approval + 2 completed auto runs.
    expect(counters.completed).toEqual({ status: 'ready', count: 5 })
  })
})

describe('executeInboxAction & double-click idempotency guard', () => {
  test('blocks simultaneous double-click and post-settlement retries so Decision approve fires exactly once', async () => {
    let release!: () => void
    const calls: { method?: string; path?: string; headers?: Record<string, string>; body?: unknown }[] = []
    const client = {
      http: {
        json: vi.fn(async (req: { method?: string; path?: string; headers?: Record<string, string>; body?: unknown }) => {
          calls.push(req)
          await new Promise<void>((r) => {
            release = r
          })
          return { status: 'approved' }
        }),
      },
      sessions: { steer: vi.fn() },
    } as unknown as AiClient

    const guard = createActionGuard()
    const card = makeCard({ id: 'apr_42', revision: 'sha256:rev_abc', policyVersion: 4, source: 'approval' })

    // Fire two simultaneous clicks (double-click) AND a simultaneous Deny click.
    const first = executeInboxAction(client, card, 'approve', guard)
    const second = executeInboxAction(client, card, 'approve', guard)
    const concurrentDeny = executeInboxAction(client, card, 'deny', guard)

    expect(guard.isBusy('apr_42')).toBe(true)
    const [secondRes, denyRes] = await Promise.all([second, concurrentDeny])
    expect(secondRes.duplicate).toBe(true)
    expect(denyRes.duplicate).toBe(true)

    release()
    const firstRes = await first
    expect(firstRes).toMatchObject({
      ok: true,
      nextState: 'approved',
      nextBucket: 'answered',
    })
    expect(isValidIdempotencyKey(firstRes.idempotencyKey)).toBe(true)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      method: 'POST',
      path: '/v1/autopilot/inbox/apr_42/approve',
      headers: { 'Idempotency-Key': firstRes.idempotencyKey },
      body: {
        policy_version: 4,
        params_digest: 'sha256:rev_abc',
        paramsDigest: 'sha256:rev_abc',
        scope: 'factory.build.sandbox',
      },
    })

    // A later retry on the same settled revision is also blocked idempotently.
    const afterSettled = await executeInboxAction(client, card, 'approve', guard)
    expect(afterSettled.duplicate).toBe(true)
    expect(calls).toHaveLength(1)
  })

  test('fails closed when reviewed policyVersion or params_digest is missing on an approval decision', async () => {
    const json = vi.fn()
    const client = { http: { json }, sessions: { steer: vi.fn() } } as unknown as AiClient
    const guard = createActionGuard()
    const unbound = makeCard({ id: 'apr_unbound', policyVersion: undefined, revision: undefined, source: 'approval' })

    const res = await executeInboxAction(client, unbound, 'approve', guard)
    expect(res.ok).toBe(false)
    expect(res.error).toContain('policy_version')
    expect(json).not.toHaveBeenCalled()
  })

  test('refuses expired approval requests without issuing any mutation', async () => {
    const json = vi.fn()
    const client = { http: { json }, sessions: { steer: vi.fn() } } as unknown as AiClient
    const guard = createActionGuard()
    const expiredCard = makeCard({ id: 'apr_exp', expiresAt: 1_700_000_000_000 })

    const res = await executeInboxAction(client, expiredCard, 'approve', guard, { now: 1_700_000_100_000 })
    expect(res.ok).toBe(false)
    expect(res.nextState).toBe('expired')
    expect(res.error).toContain('expired')
    expect(json).not.toHaveBeenCalled()
  })

  test('releases in-flight lock after transient failure so explicit retry can succeed', async () => {
    let attempt = 0
    const client = {
      http: {
        json: vi.fn(async () => {
          attempt += 1
          if (attempt === 1) throw Object.assign(new Error('gateway timeout'), { status: 503 })
          return { status: 'denied' }
        }),
      },
      sessions: { steer: vi.fn() },
    } as unknown as AiClient

    const guard = createActionGuard()
    const card = makeCard({ id: 'apr_retry', revision: 'rev_1', source: 'approval' })

    const failed = await executeInboxAction(client, card, 'deny', guard)
    expect(failed.ok).toBe(false)
    expect(guard.isBusy('apr_retry')).toBe(false)

    const retried = await executeInboxAction(client, card, 'deny', guard)
    expect(retried.ok).toBe(true)
    expect(retried.nextState).toBe('denied')
    expect(attempt).toBe(2)
  })

  test('executes To-do Complete and Hold actions against /v1/task/projects/:key/issues/:num', async () => {
    const calls: { method?: string; path?: string; body?: unknown }[] = []
    const client = {
      http: {
        json: vi.fn(async (req: { method?: string; path?: string; body?: unknown }) => {
          calls.push(req)
          return { status: 'done' }
        }),
      },
      sessions: { steer: vi.fn() },
    } as unknown as AiClient

    const guard = createActionGuard()
    const todo = makeCard({
      id: 'task:7',
      kind: 'todo',
      source: 'task',
      projectKey: 'hanzo',
      issueNumber: 7,
      title: 'Verify release checklist',
    })

    const res = await executeInboxAction(client, todo, 'complete', guard)
    expect(res).toMatchObject({ ok: true, nextState: 'completed', nextBucket: 'answered' })
    expect(calls).toEqual([
      expect.objectContaining({
        method: 'PATCH',
        path: '/v1/task/projects/hanzo/issues/7',
        body: { status: 'done' },
      }),
    ])
  })

  test('acknowledges Read cards separately and never allows Read cards to approve anything', async () => {
    const json = vi.fn()
    const client = { http: { json }, sessions: { steer: vi.fn() } } as unknown as AiClient
    const guard = createActionGuard()
    const readCard = makeCard({
      id: 'read:session:s1',
      kind: 'read',
      source: 'session',
      state: 'completed',
      unread: true,
    })

    const invalid = await executeInboxAction(client, readCard, 'approve', guard)
    expect(invalid.ok).toBe(false)
    expect(json).not.toHaveBeenCalled()

    const ack = await executeInboxAction(client, readCard, 'acknowledge', guard, { orgId: 'hanzo' })
    expect(ack).toMatchObject({ ok: true, nextState: 'read', nextBucket: 'answered' })
    expect(json).not.toHaveBeenCalled()
  })
})

describe('live source readers & sorting', () => {
  test('treats 404 on optional endpoints as unsupported without fabricating cards, while surfacing 500 errors honestly', async () => {
    const client404 = {
      http: { json: vi.fn(async () => { throw Object.assign(new Error('not found'), { status: 404 }) }) },
    } as unknown as AiClient
    expect(await fetchApprovalsSource(client404, 'hanzo')).toEqual({ items: [], supported: false })
    expect(await fetchTasksSource(client404, 'hanzo')).toEqual({ cards: [], activities: [], supported: false })
    expect((await fetchAutoRunsSource(client404, 'hanzo', new Set())).supported).toBe(false)

    const client500 = {
      http: { json: vi.fn(async () => { throw Object.assign(new Error('upstream failed'), { status: 500 }) }) },
    } as unknown as AiClient
    await expect(fetchApprovalsSource(client500, 'hanzo')).rejects.toThrow('upstream failed')
  })

  test('sorts Needs you Decisions ahead of To-dos and Reads, then Held, then Answered', () => {
    const sorted = sortInboxCards([
      makeCard({ id: 'ans', kind: 'decision', bucket: 'answered', updatedAt: 900 }),
      makeCard({ id: 'todo', kind: 'todo', bucket: 'needs_you', updatedAt: 500 }),
      makeCard({ id: 'read', kind: 'read', bucket: 'needs_you', updatedAt: 800 }),
      makeCard({ id: 'dec', kind: 'decision', bucket: 'needs_you', updatedAt: 400 }),
      makeCard({ id: 'held', kind: 'todo', bucket: 'held', updatedAt: 700 }),
    ])
    expect(sorted.map((c) => c.id)).toEqual(['dec', 'todo', 'read', 'held', 'ans'])
  })

  test('fetchApprovalsSource reads strictly from /v1/autopilot/inbox and merges cleanly with /v1/notify/mail filters', async () => {
    const json = vi.fn(async (req: { path?: string }) => {
      expect(req.path).toBe('/v1/autopilot/inbox')
      return {
        data: [
          {
            id: 'card_1',
            type: 'decision',
            title: 'Approve sandbox build',
            status: 'needs_you',
            agent: 'hanzo-dev',
            org: 'hanzo',
            scope: 'factory.build.sandbox',
            policyVersion: 3,
            paramsDigest: 'sha256:feedbeef',
            createdAt: '2026-12-11T00:00:00Z',
            updatedAt: '2026-12-11T00:01:00Z',
          },
        ],
      }
    })
    const client = { http: { json } } as unknown as AiClient
    const res = await fetchApprovalsSource(client, 'hanzo')
    expect(res.supported).toBe(true)
    expect(res.items[0]).toMatchObject({
      id: 'card_1',
      kind: 'decision',
      policyVersion: 3,
      revision: 'sha256:feedbeef',
      scope: 'factory.build.sandbox',
    })

    const mailCards = normalizeMailThreadCards(
      [
        {
          id: 'thr_10',
          folder: 'inbox',
          subject: 'Customer renewal',
          participants: ['cto@partner.io'],
          snippet: 'Ready to renew for next year',
          unread: true,
          updated_at: 1_700_000_002_000,
          message_count: 2,
        },
      ],
      'hanzo',
    )
    expect(matchesInboxFilter(mailCards[0]!, 'mail')).toBe(true)
    expect(matchesInboxFilter(mailCards[0]!, 'unread')).toBe(true)
    expect(matchesInboxFilter(mailCards[0]!, 'approvals')).toBe(false)
    expect(matchesInboxFilter(res.items[0]!, 'approvals')).toBe(true)
    expect(matchesInboxFilter(res.items[0]!, 'agents')).toBe(true)
  })

  test('formats time-of-day greeting cleanly', () => {
    expect(pulseGreeting('Ada Lovelace', 9)).toBe('Good morning, Ada')
    expect(pulseGreeting('Ada', 15)).toBe('Good afternoon, Ada')
    expect(pulseGreeting(null, 21)).toBe('Good evening')
  })
})
