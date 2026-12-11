'use client'

/**
 * Unified Attention & Pulse data layer for Hanzo App (Home, Inbox, Activity, Briefing, Schedule).
 *
 * Extends existing platform surfaces and HIP-1452 Approvals without inventing a
 * second backend, policy authority, scheduler, or hardcoded demo cards:
 * - Decisions: `/v1/approvals` (HIP-1452), paused `/v1/auto/runs` (CBE-09), paused agent sessions
 * - To-dos: `/v1/task/board` (live issues only — never synthetic fallback cards)
 * - Reads / Digests: completed sessions, finished automation runs, external transport arrivals
 * - Schedules: `/v1/auto/automations` (reuses the platform's existing scheduler)
 *
 * Every counter and feed distinguishes `loading`, `signed_out`, `error`, and `ready`
 * so unknown or failed reads are NEVER rendered as `0` or empty.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AiClient, Session } from '@hanzo/ai'
import { useInbox, useSessions } from '@hanzo/ai/react'
import { useIam, useOrganizations } from '@hanzo/iam/react'
import { useAi } from './ai'
import { hasSession, org as currentOrg } from './session'
import { app, approvals, talk } from './host'
import { watch } from '../watch'

export type InboxCardKind = 'decision' | 'todo' | 'read'
export type InboxBucket = 'needs_you' | 'held' | 'answered'
export type InboxAction = 'approve' | 'deny' | 'complete' | 'hold' | 'acknowledge'
export type InboxActionState = 'pending' | 'approved' | 'denied' | 'completed' | 'expired' | 'read'

export interface EvidenceLink {
  label: string
  href: string
  kind?: 'run' | 'session' | 'task' | 'pr' | 'artifact' | 'url'
}

export interface InboxCard {
  id: string
  kind: InboxCardKind
  bucket: InboxBucket
  state: InboxActionState
  title: string
  summary?: string
  why?: string
  recommendedAction?: string
  scope?: string
  risk?: string
  cost?: string
  clause?: string
  revision?: string
  policyVersion?: number
  origin: {
    name: string
    kind: 'agent' | 'human' | 'system'
  }
  org?: string
  sessionId?: string
  taskId?: string
  runId?: string
  projectKey?: string
  issueNumber?: number
  createdAt: number
  updatedAt: number
  expiresAt?: number
  decidedBy?: string
  decidedAt?: number
  evidence: EvidenceLink[]
  source: 'approval' | 'auto_run' | 'session' | 'task' | 'transport'
  /** Distinct from approval state: a Read card can be unread without being an unapproved gate. */
  unread?: boolean
}

export type CounterValue =
  | { status: 'loading' }
  | { status: 'signed_out' }
  | { status: 'error'; error: string }
  | { status: 'ready'; count: number }

export interface PulseCounters {
  needsYou: CounterValue
  working: CounterValue
  completed: CounterValue
}

export interface ActivityEntry {
  id: string
  kind: 'session' | 'approval' | 'automation' | 'task' | 'message'
  title: string
  detail?: string
  actor: string
  actorKind: 'agent' | 'human' | 'system'
  status: 'running' | 'needs_you' | 'completed' | 'failed' | 'held'
  org?: string
  sessionId?: string
  taskId?: string
  runId?: string
  href?: string
  timestamp: number
}

export interface ScheduleRoutine {
  id: string
  name: string
  instructions?: string
  scheduleLabel: string
  cron?: string
  nextRunAt: string | null
  lastRunAt: string | null
  enabled: boolean
  ownerKind: 'agent' | 'human'
  ownerName?: string
  source?: string
  href?: string
}

export interface SourceState<T> {
  loading: boolean
  error: unknown
  supported: boolean
  items: T[]
}

export interface PulseCounterInput {
  signedIn: boolean
  cards: InboxCard[]
  sessions: Session[]
  runningAutoRuns: number
  completedAutoRuns: number
  approvalsState: { loading: boolean; error: unknown }
  autoRunsState: { loading: boolean; error: unknown }
  tasksState: { loading: boolean; error: unknown }
  sessionsState: { loading: boolean; error: unknown }
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

function toMs(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) {
    if (v === 0) return 0
    return v < 1e12 ? v * 1000 : v
  }
  if (typeof v === 'string' && v.trim()) {
    const parsed = Date.parse(v)
    if (Number.isFinite(parsed)) return parsed
  }
  return 0
}

function httpStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined
  const status = (err as { status?: unknown }).status
  return typeof status === 'number' ? status : undefined
}

function errorMessage(err: unknown, fallback = 'Unable to load'): string {
  if (err instanceof Error && err.message) return err.message
  if (typeof err === 'string' && err.trim()) return err.trim()
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return (err as { message: string }).message
  }
  return fallback
}

function isUnsupportedStatus(err: unknown): boolean {
  const status = httpStatus(err)
  return status === 404 || status === 405 || status === 501
}

function readAckKey(orgId?: string | null): string {
  const clean = (orgId ?? '').trim().toLowerCase()
  return clean ? `hanzo.inbox.read:${clean}` : 'hanzo.inbox.read'
}

export function loadAcknowledgedReads(orgId?: string | null): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = window.localStorage.getItem(readAckKey(orgId))
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.filter((x): x is string => typeof x === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

export function saveAcknowledgedRead(cardId: string, orgId?: string | null): Set<string> {
  const next = loadAcknowledgedReads(orgId)
  next.add(cardId)
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(readAckKey(orgId), JSON.stringify([...next].slice(-500)))
    } catch {
      // ignore storage quota errors
    }
  }
  return next
}

function extractEvidence(raw: unknown, fallback: EvidenceLink[] = []): EvidenceLink[] {
  const out: EvidenceLink[] = []
  const seen = new Set<string>()
  const push = (link: EvidenceLink) => {
    if (!link.href || seen.has(link.href)) return
    seen.add(link.href)
    out.push(link)
  }
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && item.trim()) {
        push({ label: item.trim(), href: item.trim(), kind: 'url' })
        continue
      }
      const o = obj(item)
      const href = str(o.href) || str(o.url)
      const label = str(o.label) || str(o.title) || str(o.name) || href
      if (href) {
        const rawKind = str(o.kind)
        const kind =
          rawKind === 'run' || rawKind === 'session' || rawKind === 'task' || rawKind === 'pr' || rawKind === 'artifact'
            ? rawKind
            : 'url'
        push({ label, href, kind })
      }
    }
  }
  for (const link of fallback) push(link)
  return out
}

function normalizeApprovalCard(raw: unknown, defaultOrg?: string | null): InboxCard | null {
  const o = obj(raw)
  const id = str(o.id)
  if (!id) return null

  const rawStatus = str(o.status).toLowerCase()
  const expiresAt = toMs(o.expiresAt ?? o.expires_at) || undefined
  const expired = rawStatus === 'expired' || (rawStatus === 'pending' && Boolean(expiresAt && expiresAt <= Date.now()))
  const state: InboxActionState =
    rawStatus === 'approved'
      ? 'approved'
      : rawStatus === 'denied' || rawStatus === 'rejected'
        ? 'denied'
        : expired
          ? 'expired'
          : 'pending'
  const bucket: InboxBucket =
    state === 'approved' || state === 'denied' || state === 'expired'
      ? 'answered'
      : rawStatus === 'held' && str(o.holdReason ?? o.hold_reason)
        ? 'held'
        : 'needs_you'

  const sessionId = str(o.sessionId ?? o.session_id) || undefined
  const runId = str(o.runId ?? o.run_id) || undefined
  const taskId = str(o.taskId ?? o.task_id) || undefined
  const org = str(o.org ?? o.orgId ?? o.org_id) || defaultOrg || undefined
  const revision = str(o.paramsDigest ?? o.params_digest ?? o.digest ?? o.revision) || undefined
  const clause = str(o.clause ?? o.operation) || undefined
  const fallbackLinks: EvidenceLink[] = []
  if (sessionId) fallbackLinks.push({ label: `Session ${sessionId.slice(0, 12)}`, href: watch(sessionId), kind: 'session' })
  if (runId) fallbackLinks.push({ label: `Run ${runId.slice(0, 12)}`, href: app(runId), kind: 'run' })
  if (taskId) fallbackLinks.push({ label: `Task ${taskId}`, href: '/board', kind: 'task' })

  const originName = str(o.requester ?? o.agent ?? o.actor ?? o.origin) || 'Agent'
  const originKind = str(o.originKind ?? o.origin_kind) === 'human' ? 'human' : 'agent'
  const createdAt = toMs(o.createdAt ?? o.created_at ?? o.created)
  const updatedAt = toMs(o.updatedAt ?? o.updated_at ?? o.decidedAt ?? o.decided_at) || createdAt

  return {
    id,
    kind: 'decision',
    bucket,
    state,
    title: str(o.title) || str(o.operation) || str(o.target) || `Approval ${id}`,
    summary: str(o.summary ?? o.description) || undefined,
    why: str(o.reason ?? o.why) || undefined,
    recommendedAction: str(o.recommendedAction ?? o.recommended_action) || undefined,
    scope: str(o.scope ?? o.target) || undefined,
    risk: str(o.risk ?? o.riskLevel ?? o.risk_level) || undefined,
    cost: str(o.cost ?? o.estimatedCost ?? o.estimated_cost) || undefined,
    clause,
    revision,
    policyVersion: num(o.policyVersion ?? o.policy_version),
    origin: { name: originName, kind: originKind },
    org,
    sessionId,
    taskId,
    runId,
    createdAt,
    updatedAt,
    expiresAt,
    decidedBy: str(o.decidedBy ?? o.decided_by) || undefined,
    decidedAt: toMs(o.decidedAt ?? o.decided_at) || undefined,
    evidence: extractEvidence(o.evidence ?? o.links, fallbackLinks),
    source: 'approval',
  }
}

export interface AutoRunsSummary {
  cards: InboxCard[]
  activities: ActivityEntry[]
  runningCount: number
  completedCount: number
}

function normalizeAutoRuns(raw: unknown, defaultOrg?: string | null, ackReads?: Set<string>): AutoRunsSummary {
  const envelope = obj(raw)
  const rows = Array.isArray(raw)
    ? raw
    : Array.isArray(envelope.data)
      ? envelope.data
      : Array.isArray(envelope.runs)
        ? envelope.runs
        : Array.isArray(envelope.items)
          ? envelope.items
          : []

  const cards: InboxCard[] = []
  const activities: ActivityEntry[] = []
  let runningCount = 0
  let completedCount = 0

  for (const item of rows) {
    const o = obj(item)
    const runId = str(o.id)
    if (!runId) continue
    const rawStatus = str(o.status).toUpperCase()
    const flowName = str(o.flowName ?? o.flow_name ?? o.name) || str(o.flowId ?? o.flow_id) || `Run ${runId.slice(0, 10)}`
    const org = str(o.org ?? o.orgId) || defaultOrg || undefined
    const createdAt = toMs(o.startTime ?? o.created ?? o.createdAt)
    const updatedAt = toMs(o.finishTime ?? o.updated ?? o.updatedAt) || createdAt
    const approval = obj(o.approval)
    const approvalId = str(approval.id) || `auto:${runId}`

    if (rawStatus === 'RUNNING' || rawStatus === 'QUEUED' || rawStatus === 'IN_PROGRESS') {
      runningCount += 1
      activities.push({
        id: `auto-run:${runId}`,
        kind: 'automation',
        title: flowName,
        detail: str(o.step ?? o.currentStep) || undefined,
        actor: str(o.actor ?? o.agent) || 'Automation',
        actorKind: 'agent',
        status: 'running',
        org,
        runId,
        href: '/flow/runs',
        timestamp: updatedAt || createdAt,
      })
      continue
    }

    if (rawStatus === 'PAUSED' || rawStatus === 'WAITING_APPROVAL' || rawStatus === 'HELD') {
      const revision = str(approval.paramsDigest ?? approval.digest ?? o.paramsDigest) || undefined
      const expiresAt = toMs(approval.expiresAt ?? o.expiresAt) || undefined
      const expired = Boolean(expiresAt && expiresAt <= Date.now())
      cards.push({
        id: approvalId,
        kind: 'decision',
        bucket: expired ? 'answered' : 'needs_you',
        state: expired ? 'expired' : 'pending',
        title: str(approval.title) || `${flowName} awaiting approval`,
        summary: str(approval.target) || undefined,
        why: str(approval.reason ?? o.pauseReason) || 'Workflow paused at an approval gate.',
        recommendedAction: 'Review step parameters and approve or deny execution',
        scope: str(approval.target) || str(o.flowId) || undefined,
        clause: str(approval.operation) || 'core.wait_for_approval',
        revision,
        policyVersion: num(approval.policyVersion),
        origin: { name: str(o.actor ?? o.agent) || 'Automation', kind: 'agent' },
        org,
        runId,
        createdAt,
        updatedAt,
        expiresAt,
        evidence: extractEvidence(approval.evidence, [{ label: `Run ${runId.slice(0, 10)}`, href: '/flow/runs', kind: 'run' }]),
        source: 'auto_run',
      })
      activities.push({
        id: `auto-run:${runId}`,
        kind: 'approval',
        title: flowName,
        detail: 'Waiting for approval',
        actor: str(o.actor ?? o.agent) || 'Automation',
        actorKind: 'agent',
        status: 'needs_you',
        org,
        runId,
        href: approvals(approvalId),
        timestamp: updatedAt || createdAt,
      })
      continue
    }

    const failed = rawStatus === 'FAILED' || rawStatus === 'ERROR' || rawStatus === 'TIMEOUT'
    const done = rawStatus === 'SUCCEEDED' || rawStatus === 'COMPLETED' || rawStatus === 'DONE'
    if (done) completedCount += 1
    if (done || failed) {
      const cardId = `read:auto:${runId}`
      const acknowledged = Boolean(ackReads?.has(cardId))
      cards.push({
        id: cardId,
        kind: 'read',
        bucket: failed ? (acknowledged ? 'answered' : 'needs_you') : 'answered',
        state: acknowledged ? 'read' : 'completed',
        title: failed ? `${flowName} failed` : `${flowName} completed`,
        summary: str(o.error ?? o.summary) || undefined,
        why: failed ? 'Automation run exited with an error.' : 'Scheduled or triggered run finished.',
        origin: { name: str(o.actor ?? o.agent) || 'Automation', kind: 'agent' },
        org,
        runId,
        createdAt,
        updatedAt,
        evidence: [{ label: `Run ${runId.slice(0, 10)}`, href: '/flow/runs', kind: 'run' }],
        source: 'auto_run',
        unread: !acknowledged,
      })
      activities.push({
        id: `auto-run:${runId}`,
        kind: 'automation',
        title: flowName,
        detail: str(o.error ?? o.summary) || (failed ? 'Run failed' : 'Run completed'),
        actor: str(o.actor ?? o.agent) || 'Automation',
        actorKind: 'agent',
        status: failed ? 'failed' : 'completed',
        org,
        runId,
        href: '/flow/runs',
        timestamp: updatedAt || createdAt,
      })
    }
  }

  return { cards, activities, runningCount, completedCount }
}

function normalizeTaskCards(raw: unknown, defaultOrg?: string | null): { cards: InboxCard[]; activities: ActivityEntry[] } {
  const envelope = obj(raw)
  const rows = Array.isArray(raw)
    ? raw
    : Array.isArray(envelope.cards)
      ? envelope.cards
      : Array.isArray(envelope.issues)
        ? envelope.issues
        : Array.isArray(envelope.items)
          ? envelope.items
          : []

  const cards: InboxCard[] = []
  const activities: ActivityEntry[] = []

  for (const item of rows) {
    const o = obj(item)
    const id = str(o.id) || str(o.identifier)
    const title = str(o.title)
    if (!id || !title) continue
    const status = str(o.status).toLowerCase() || 'todo'
    const priority = str(o.priority).toLowerCase() || 'none'
    const done = status === 'done' || status === 'canceled' || status === 'closed'
    const held = status === 'backlog' || status === 'in_progress'
    const bucket: InboxBucket = done ? 'answered' : held ? 'held' : 'needs_you'
    const state: InboxActionState = done ? 'completed' : 'pending'
    const projectKey = str(o.projectKey ?? o.project_key) || undefined
    const issueNumber = num(o.number)
    const identifier = str(o.identifier) || (projectKey && issueNumber ? `${projectKey}#${issueNumber}` : id)
    const createdAt = toMs(o.createdAt ?? o.created_at)
    const updatedAt = toMs(o.updatedAt ?? o.updated_at) || createdAt
    const sourceLabel = str(o.source).toLowerCase()
    const originKind: 'agent' | 'human' | 'system' = sourceLabel === 'agent' ? 'agent' : 'human'
    const assignee = str(o.assignee) || (originKind === 'agent' ? 'Agent' : 'Workspace')
    const org = str(o.org) || defaultOrg || undefined

    cards.push({
      id: `task:${id}`,
      kind: 'todo',
      bucket,
      state,
      title,
      summary: str(o.description) || undefined,
      why: priority !== 'none' ? `Priority: ${priority}` : undefined,
      recommendedAction: done ? undefined : 'Mark complete once verified',
      origin: { name: assignee, kind: originKind },
      org,
      taskId: identifier,
      projectKey,
      issueNumber,
      createdAt,
      updatedAt,
      evidence: [{ label: `Task ${identifier}`, href: '/board', kind: 'task' }],
      source: 'task',
    })

    activities.push({
      id: `task:${id}`,
      kind: 'task',
      title,
      detail: `${identifier} · ${status.replace(/_/g, ' ')}`,
      actor: assignee,
      actorKind: originKind,
      status: done ? 'completed' : held ? 'held' : 'needs_you',
      org,
      taskId: identifier,
      href: '/board',
      timestamp: updatedAt || createdAt,
    })
  }

  return { cards, activities }
}

function normalizeSessions(
  sessions: readonly Session[],
  defaultOrg?: string | null,
  ackReads?: Set<string>,
): { cards: InboxCard[]; activities: ActivityEntry[] } {
  const cards: InboxCard[] = []
  const activities: ActivityEntry[] = []

  for (const s of sessions) {
    if (!s || !s.id) continue
    const title = s.title || s.agent || s.id
    const actor = s.agent || 'Agent'
    const createdAt = toMs(s.startedAt || s.createdAt)
    const updatedAt = toMs(s.endedAt || s.updatedAt) || createdAt
    const href = watch(s.id)
    const evidence: EvidenceLink[] = [{ label: `Session ${s.id.slice(0, 12)}`, href, kind: 'session' }]
    const org = defaultOrg || undefined

    if (s.status === 'paused') {
      cards.push({
        id: `session:${s.id}`,
        kind: 'decision',
        bucket: 'needs_you',
        state: 'pending',
        title,
        summary: s.project ? `Project ${s.project}` : undefined,
        why: 'Agent session is paused and waiting for your decision.',
        recommendedAction: 'Approve to resume session or deny to stop',
        scope: s.target || s.project || undefined,
        origin: { name: actor, kind: 'agent' },
        org,
        sessionId: s.id,
        createdAt,
        updatedAt,
        evidence,
        source: 'session',
      })
      activities.push({
        id: `session:${s.id}`,
        kind: 'approval',
        title,
        detail: 'Session paused for review',
        actor,
        actorKind: 'agent',
        status: 'needs_you',
        org,
        sessionId: s.id,
        href,
        timestamp: updatedAt || createdAt,
      })
    } else if (s.status === 'running') {
      activities.push({
        id: `session:${s.id}`,
        kind: 'session',
        title,
        detail: s.project ? `Running in ${s.project}` : 'Running',
        actor,
        actorKind: 'agent',
        status: 'running',
        org,
        sessionId: s.id,
        href,
        timestamp: updatedAt || createdAt,
      })
    } else if (s.status === 'done' || s.status === 'error') {
      const failed = s.status === 'error'
      const cardId = `read:session:${s.id}`
      const acknowledged = Boolean(ackReads?.has(cardId))
      cards.push({
        id: cardId,
        kind: 'read',
        bucket: failed && !acknowledged ? 'needs_you' : 'answered',
        state: acknowledged ? 'read' : 'completed',
        title: failed ? `${title} failed` : title,
        summary: s.project ? `Project ${s.project}` : undefined,
        why: failed ? 'Agent session exited with an error.' : 'Completed session digest ready for review.',
        origin: { name: actor, kind: 'agent' },
        org,
        sessionId: s.id,
        createdAt,
        updatedAt,
        evidence,
        source: 'session',
        unread: !acknowledged,
      })
      activities.push({
        id: `session:${s.id}`,
        kind: 'session',
        title,
        detail: failed ? 'Session failed' : 'Session completed',
        actor,
        actorKind: 'agent',
        status: failed ? 'failed' : 'completed',
        org,
        sessionId: s.id,
        href,
        timestamp: updatedAt || createdAt,
      })
    }
  }

  return { cards, activities }
}

/**
 * Compute honest Pulse counters (`Needs you`, `Working`, `Completed`).
 *
 * Rules:
 * - Signed out -> `{ status: 'signed_out' }` (never 0).
 * - Still loading with no data -> `{ status: 'loading' }` (never 0).
 * - Backing read(s) failed -> `{ status: 'error', error }` (never 0).
 * - Otherwise -> `{ status: 'ready', count }`.
 */
export function computePulseCounters(input: PulseCounterInput): PulseCounters {
  if (!input.signedIn) {
    return {
      needsYou: { status: 'signed_out' },
      working: { status: 'signed_out' },
      completed: { status: 'signed_out' },
    }
  }

  const needsYouLoading = input.approvalsState.loading || input.autoRunsState.loading || input.tasksState.loading || input.sessionsState.loading
  const needsYouError = input.approvalsState.error ?? input.autoRunsState.error ?? input.tasksState.error ?? input.sessionsState.error
  const needsYou: CounterValue = needsYouLoading
    ? { status: 'loading' }
    : needsYouError
      ? { status: 'error', error: errorMessage(needsYouError, 'Could not read attention queue.') }
      : {
          status: 'ready',
          count: input.cards.filter((c) => c.bucket === 'needs_you' && (c.kind === 'decision' || c.kind === 'todo')).length,
        }

  const workingLoading = input.sessionsState.loading || input.autoRunsState.loading
  const workingError = input.sessionsState.error ?? input.autoRunsState.error
  const working: CounterValue = workingLoading
    ? { status: 'loading' }
    : workingError
      ? { status: 'error', error: errorMessage(workingError, 'Could not read active runs.') }
      : {
          status: 'ready',
          count: input.sessions.filter((s) => s && s.status === 'running').length + input.runningAutoRuns,
        }

  const completedLoading = input.sessionsState.loading || input.tasksState.loading || input.autoRunsState.loading
  const completedError = input.sessionsState.error ?? input.tasksState.error ?? input.autoRunsState.error
  const completed: CounterValue = completedLoading
    ? { status: 'loading' }
    : completedError
      ? { status: 'error', error: errorMessage(completedError, 'Could not read completed work.') }
      : {
          status: 'ready',
          count:
            input.sessions.filter((s) => s && s.status === 'done').length +
            input.cards.filter((c) => c.kind === 'todo' && c.state === 'completed').length +
            input.cards.filter((c) => c.kind === 'decision' && (c.state === 'approved' || c.state === 'denied')).length +
            input.completedAutoRuns,
        }

  return { needsYou, working, completed }
}

/** Sort cards by urgency: blocking Decisions first, then To-dos, then Reads, newest first within each tier. */
export function sortInboxCards(cards: readonly InboxCard[]): InboxCard[] {
  const rankBucket = (b: InboxBucket) => (b === 'needs_you' ? 0 : b === 'held' ? 1 : 2)
  const rankKind = (k: InboxCardKind) => (k === 'decision' ? 0 : k === 'todo' ? 1 : 2)
  return [...cards].sort((a, b) => {
    const rb = rankBucket(a.bucket) - rankBucket(b.bucket)
    if (rb !== 0) return rb
    const rk = rankKind(a.kind) - rankKind(b.kind)
    if (rk !== 0) return rk
    return (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt)
  })
}

export interface ActionGuard {
  begin: (cardId: string, revision: string | undefined, action: InboxAction) => {
    allowed: boolean
    idempotencyKey: string
    reason?: 'in_flight' | 'already_settled'
  }
  settle: (cardId: string, revision: string | undefined, ok: boolean, action: InboxAction) => void
  isBusy: (cardId: string) => boolean
  settledAction: (cardId: string, revision?: string) => InboxAction | undefined
}

/**
 * Per-card concurrent & post-settlement idempotency guard.
 *
 * - Blocks simultaneous double-clicks (including Approve + Deny clicked together)
 *   for the same card while a mutation is in flight.
 * - Blocks duplicate re-submission once a revision is settled on the server.
 * - Releases the in-flight lock if a transient error occurs so explicit retry still works.
 */
export function createActionGuard(): ActionGuard {
  const inFlight = new Set<string>()
  const settled = new Map<string, InboxAction>()
  const revKey = (cardId: string, revision?: string) => `${cardId}::${revision ?? 'v1'}`

  return {
    begin(cardId, revision, action) {
      const idempotencyKey = `inbox:${cardId}:${revision ?? 'v1'}:${action}`
      if (inFlight.has(cardId)) {
        return { allowed: false, idempotencyKey, reason: 'in_flight' }
      }
      if (settled.has(revKey(cardId, revision))) {
        return { allowed: false, idempotencyKey, reason: 'already_settled' }
      }
      inFlight.add(cardId)
      return { allowed: true, idempotencyKey }
    },
    settle(cardId, revision, ok, action) {
      inFlight.delete(cardId)
      if (ok) settled.set(revKey(cardId, revision), action)
    },
    isBusy(cardId) {
      return inFlight.has(cardId)
    },
    settledAction(cardId, revision) {
      return settled.get(revKey(cardId, revision))
    },
  }
}

export interface ActionResult {
  ok: boolean
  duplicate?: boolean
  idempotencyKey: string
  nextState?: InboxActionState
  nextBucket?: InboxBucket
  error?: string
}

/**
 * Execute an idempotent, scoped Inbox card action against the authoritative backend.
 *
 * - `Decision` cards enforce expiry check before calling `/v1/approvals/:id/decide`,
 *   `/v1/auto/runs/:id/resume`, or `sessions.steer`.
 * - `To-do` cards update `/v1/task/projects/:key/issues/:num`.
 * - `Read` cards ONLY mark read (never invoke approval or policy mutation endpoints).
 */
export async function executeInboxAction(
  client: AiClient | null,
  card: InboxCard,
  action: InboxAction,
  guard: ActionGuard,
  opts?: { orgId?: string | null; note?: string; now?: number },
): Promise<ActionResult> {
  const now = opts?.now ?? Date.now()

  // Read acknowledgement is strictly separate from approval gates.
  if (card.kind === 'read') {
    if (action !== 'acknowledge') {
      return {
        ok: false,
        idempotencyKey: `inbox:${card.id}:invalid:${action}`,
        error: 'Read cards cannot grant approvals or execute actions.',
      }
    }
    const gate = guard.begin(card.id, card.revision, action)
    if (!gate.allowed) {
      return { ok: true, duplicate: true, idempotencyKey: gate.idempotencyKey, nextState: 'read', nextBucket: 'answered' }
    }
    saveAcknowledgedRead(card.id, opts?.orgId ?? card.org)
    guard.settle(card.id, card.revision, true, action)
    return { ok: true, idempotencyKey: gate.idempotencyKey, nextState: 'read', nextBucket: 'answered' }
  }

  if (card.kind === 'decision' && (action === 'approve' || action === 'deny')) {
    if (card.state === 'expired' || (card.expiresAt && card.expiresAt <= now)) {
      return {
        ok: false,
        idempotencyKey: `inbox:${card.id}:expired:${action}`,
        nextState: 'expired',
        nextBucket: 'answered',
        error: 'This approval request has expired.',
      }
    }
  }

  const gate = guard.begin(card.id, card.revision, action)
  if (!gate.allowed) {
    return {
      ok: true,
      duplicate: true,
      idempotencyKey: gate.idempotencyKey,
    }
  }

  if (!client) {
    guard.settle(card.id, card.revision, false, action)
    return { ok: false, idempotencyKey: gate.idempotencyKey, error: 'Sign in to complete this action.' }
  }

  try {
    if (card.kind === 'decision' && (action === 'approve' || action === 'deny')) {
      const headers = { 'Idempotency-Key': gate.idempotencyKey }
      if (card.source === 'approval') {
        await client.http.json({
          method: 'POST',
          path: `/v1/approvals/${encodeURIComponent(card.id)}/decide`,
          headers,
          body: {
            decision: action,
            ...(card.revision ? { revision: card.revision, paramsDigest: card.revision } : {}),
            ...(opts?.note ? { note: opts.note } : {}),
            idempotencyKey: gate.idempotencyKey,
          },
        })
      } else if (card.source === 'auto_run' && card.runId) {
        const params = new URLSearchParams()
        if (card.id && !card.id.startsWith('auto:')) params.set('approval', card.id)
        if (card.revision) params.set('digest', card.revision)
        if (action === 'deny') params.set('decision', 'deny')
        const qs = params.toString()
        await client.http.json({
          method: 'POST',
          path: `/v1/auto/runs/${encodeURIComponent(card.runId)}/resume${qs ? `?${qs}` : ''}`,
          headers,
          body: opts?.note ? { note: opts.note } : {},
        })
      } else if (card.source === 'session' && card.sessionId) {
        await client.sessions.steer(card.sessionId, action === 'approve' ? 'resume' : 'stop', {
          message: opts?.note || (action === 'approve' ? 'Approved from Inbox' : 'Denied from Inbox'),
        })
      } else {
        throw new Error('This decision has no bound approval target.')
      }

      const nextState: InboxActionState = action === 'approve' ? 'approved' : 'denied'
      guard.settle(card.id, card.revision, true, action)
      return { ok: true, idempotencyKey: gate.idempotencyKey, nextState, nextBucket: 'answered' }
    }

    if (card.kind === 'todo' && (action === 'complete' || action === 'hold')) {
      const nextStatus = action === 'complete' ? 'done' : 'backlog'
      if (card.source === 'task' && card.projectKey && card.issueNumber !== undefined) {
        await client.http.json({
          method: 'PATCH',
          path: `/v1/task/projects/${encodeURIComponent(card.projectKey)}/issues/${card.issueNumber}`,
          headers: { 'Idempotency-Key': gate.idempotencyKey },
          body: { status: nextStatus },
        })
      }
      const nextState: InboxActionState = action === 'complete' ? 'completed' : 'pending'
      const nextBucket: InboxBucket = action === 'complete' ? 'answered' : 'held'
      guard.settle(card.id, card.revision, true, action)
      return { ok: true, idempotencyKey: gate.idempotencyKey, nextState, nextBucket }
    }

    guard.settle(card.id, card.revision, false, action)
    return { ok: false, idempotencyKey: gate.idempotencyKey, error: 'Unsupported action for this card.' }
  } catch (err) {
    guard.settle(card.id, card.revision, false, action)
    const status = httpStatus(err)
    const msg =
      status === 409
        ? 'This request was already decided or changed.'
        : status === 410
          ? 'This approval request has expired.'
          : status === 403
            ? 'You are not authorized to decide this request.'
            : errorMessage(err, 'Action could not be completed.')
    return { ok: false, idempotencyKey: gate.idempotencyKey, error: msg }
  }
}

export async function fetchApprovalsSource(
  client: AiClient,
  defaultOrg: string | null,
  signal?: AbortSignal,
): Promise<{ items: InboxCard[]; supported: boolean }> {
  try {
    const raw = await client.http.json<unknown>({ path: '/v1/approvals', signal })
    const envelope = obj(raw)
    const rows = Array.isArray(raw)
      ? raw
      : Array.isArray(envelope.approvals)
        ? envelope.approvals
        : Array.isArray(envelope.items)
          ? envelope.items
          : Array.isArray(envelope.data)
            ? envelope.data
            : []
    const items = rows.map((r) => normalizeApprovalCard(r, defaultOrg)).filter((c): c is InboxCard => c !== null)
    return { items, supported: true }
  } catch (err) {
    if (isUnsupportedStatus(err)) return { items: [], supported: false }
    throw err
  }
}

export async function fetchAutoRunsSource(
  client: AiClient,
  defaultOrg: string | null,
  ackReads: Set<string>,
  signal?: AbortSignal,
): Promise<{ summary: AutoRunsSummary; supported: boolean }> {
  try {
    const raw = await client.http.json<unknown>({ path: '/v1/auto/runs', signal })
    return { summary: normalizeAutoRuns(raw, defaultOrg, ackReads), supported: true }
  } catch (err) {
    if (isUnsupportedStatus(err)) {
      return {
        summary: { cards: [], activities: [], runningCount: 0, completedCount: 0 },
        supported: false,
      }
    }
    throw err
  }
}

export async function fetchTasksSource(
  client: AiClient,
  defaultOrg: string | null,
  signal?: AbortSignal,
): Promise<{ cards: InboxCard[]; activities: ActivityEntry[]; supported: boolean }> {
  try {
    const raw = await client.http.json<unknown>({ path: '/v1/task/board', signal })
    const normalized = normalizeTaskCards(raw, defaultOrg)
    return { ...normalized, supported: true }
  } catch (err) {
    if (isUnsupportedStatus(err)) return { cards: [], activities: [], supported: false }
    throw err
  }
}

function formatScheduleLabel(rawSchedule: unknown): { label: string; cron?: string } {
  if (typeof rawSchedule === 'string' && rawSchedule.trim()) {
    return { label: rawSchedule.trim(), cron: rawSchedule.trim() }
  }
  const s = obj(rawSchedule)
  const says = str(s.says)
  const cronExpr = str(s.cron)
  const kind = str(s.kind)
  const at = str(s.at)
  const day = str(s.day)
  if (says) return { label: says, cron: cronExpr || undefined }
  if (cronExpr) return { label: cronExpr, cron: cronExpr }
  if (kind) {
    const parts = [kind, day, at].filter(Boolean)
    return { label: parts.join(' · ') }
  }
  return { label: 'Manual / on demand' }
}

export async function fetchScheduleRoutines(client: AiClient, signal?: AbortSignal): Promise<ScheduleRoutine[]> {
  try {
    const raw = await client.http.json<unknown>({ path: '/v1/auto/automations', signal })
    const envelope = obj(raw)
    const rows = Array.isArray(raw)
      ? raw
      : Array.isArray(envelope.automations)
        ? envelope.automations
        : Array.isArray(envelope.data)
          ? envelope.data
          : Array.isArray(envelope.items)
            ? envelope.items
            : []
    const routines: ScheduleRoutine[] = []
    for (const item of rows) {
      const o = obj(item)
      const id = str(o.id)
      const name = str(o.name) || str(o.title)
      if (!id || !name) continue
      const sched = formatScheduleLabel(o.schedule ?? o.cron)
      const source = str(o.source) || 'automation'
      const ownerKind: 'agent' | 'human' = source === 'calendar' || source === 'human' ? 'human' : 'agent'
      routines.push({
        id,
        name,
        instructions: str(o.instructions ?? o.prompt) || undefined,
        scheduleLabel: sched.label,
        cron: sched.cron,
        nextRunAt: str(o.nextRunAt ?? o.next_run_at ?? o.next) || null,
        lastRunAt: str(o.lastRunAt ?? o.last_run_at) || null,
        enabled: o.enabled === undefined ? true : Boolean(o.enabled),
        ownerKind,
        ownerName: str(o.agent ?? o.owner) || (ownerKind === 'agent' ? 'Agent automation' : 'You'),
        source,
        href: app(`-/automations/${id}`),
      })
    }
    return routines
  } catch (err) {
    if (isUnsupportedStatus(err)) return []
    throw err
  }
}

export interface PulseDataHook {
  signedIn: boolean
  loading: boolean
  error: string | null
  counters: PulseCounters
  cards: InboxCard[]
  activities: ActivityEntry[]
  busyIds: ReadonlySet<string>
  cardErrors: Readonly<Record<string, string>>
  act: (card: InboxCard, action: InboxAction, note?: string) => Promise<ActionResult>
  reload: () => void
}

/**
 * React hook powering Home (Pulse), Inbox (including `/approvals`), Activity, and Briefing.
 * Aggregates live org-scoped reads with honest loading/error states and idempotent actions.
 */
export function usePulseData(): PulseDataHook {
  const { client } = useAi()
  const { isAuthenticated, isLoading: authLoading } = useIam()
  const { currentOrgId } = useOrganizations()
  const activeOrg = currentOrgId || currentOrg()
  const signedIn = isAuthenticated || hasSession()

  const { sessions, loading: sessionsLoading, error: sessionsError, reload: reloadSessions } = useSessions({ limit: 100 })
  const { channels: transportChannels, reload: reloadTransport } = useInbox({ limit: 50 })

  const [tick, setTick] = useState(0)
  const [approvalsState, setApprovalsState] = useState<SourceState<InboxCard>>({
    loading: false,
    error: null,
    supported: true,
    items: [],
  })
  const [autoRunsState, setAutoRunsState] = useState<{
    loading: boolean
    error: unknown
    supported: boolean
    summary: AutoRunsSummary
  }>({
    loading: false,
    error: null,
    supported: true,
    summary: { cards: [], activities: [], runningCount: 0, completedCount: 0 },
  })
  const [tasksState, setTasksState] = useState<{
    loading: boolean
    error: unknown
    supported: boolean
    cards: InboxCard[]
    activities: ActivityEntry[]
  }>({
    loading: false,
    error: null,
    supported: true,
    cards: [],
    activities: [],
  })

  const [overrides, setOverrides] = useState<Record<string, Partial<InboxCard>>>({})
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set())
  const [cardErrors, setCardErrors] = useState<Record<string, string>>({})
  const [ackReads, setAckReads] = useState<Set<string>>(() => loadAcknowledgedReads(activeOrg))
  const guardRef = useRef<ActionGuard>(createActionGuard())

  useEffect(() => {
    setAckReads(loadAcknowledgedReads(activeOrg))
    setOverrides({})
    setCardErrors({})
    guardRef.current = createActionGuard()
  }, [activeOrg])

  useEffect(() => {
    if (!signedIn || !client) {
      setApprovalsState({ loading: false, error: null, supported: true, items: [] })
      setAutoRunsState({
        loading: false,
        error: null,
        supported: true,
        summary: { cards: [], activities: [], runningCount: 0, completedCount: 0 },
      })
      setTasksState({ loading: false, error: null, supported: true, cards: [], activities: [] })
      return
    }

    const stop = new AbortController()
    const reads = loadAcknowledgedReads(activeOrg)

    setApprovalsState((prev) => ({ ...prev, loading: true, error: null }))
    setAutoRunsState((prev) => ({ ...prev, loading: true, error: null }))
    setTasksState((prev) => ({ ...prev, loading: true, error: null }))

    void fetchApprovalsSource(client, activeOrg, stop.signal)
      .then((res) => {
        if (!stop.signal.aborted) setApprovalsState({ loading: false, error: null, supported: res.supported, items: res.items })
      })
      .catch((err) => {
        if (!stop.signal.aborted) setApprovalsState({ loading: false, error: err, supported: true, items: [] })
      })

    void fetchAutoRunsSource(client, activeOrg, reads, stop.signal)
      .then((res) => {
        if (!stop.signal.aborted) setAutoRunsState({ loading: false, error: null, supported: res.supported, summary: res.summary })
      })
      .catch((err) => {
        if (!stop.signal.aborted) {
          setAutoRunsState({
            loading: false,
            error: err,
            supported: true,
            summary: { cards: [], activities: [], runningCount: 0, completedCount: 0 },
          })
        }
      })

    void fetchTasksSource(client, activeOrg, stop.signal)
      .then((res) => {
        if (!stop.signal.aborted) {
          setTasksState({ loading: false, error: null, supported: res.supported, cards: res.cards, activities: res.activities })
        }
      })
      .catch((err) => {
        if (!stop.signal.aborted) {
          setTasksState({ loading: false, error: err, supported: true, cards: [], activities: [] })
        }
      })

    return () => stop.abort()
  }, [client, signedIn, activeOrg, tick])

  const safeSessions = useMemo(() => (Array.isArray(sessions) ? sessions : []), [sessions])

  const sessionNormalized = useMemo(
    () => normalizeSessions(safeSessions, activeOrg, ackReads),
    [safeSessions, activeOrg, ackReads],
  )

  const transportActivities = useMemo<ActivityEntry[]>(() => {
    if (!Array.isArray(transportChannels)) return []
    return transportChannels.slice(0, 20).map((ch) => {
      const last = ch.messages[0]
      const ts = last ? toMs(last.createdAt) : 0
      return {
        id: `transport:${ch.transport}:${ch.channelId || ch.key}`,
        kind: 'message',
        title: ch.channelId || ch.key || ch.transport,
        detail: last?.text,
        actor: last?.sender || ch.transport,
        actorKind: 'human',
        status: 'needs_you',
        org: activeOrg || undefined,
        href: '/inbox',
        timestamp: ts,
      }
    })
  }, [transportChannels, activeOrg])

  const cards = useMemo(() => {
    const merged: InboxCard[] = [
      ...approvalsState.items,
      ...autoRunsState.summary.cards,
      ...sessionNormalized.cards,
      ...tasksState.cards,
    ].map((card) => {
      const patch = overrides[card.id]
      const isRead = card.kind === 'read' && ackReads.has(card.id)
      const base = isRead ? { ...card, state: 'read' as const, bucket: 'answered' as const, unread: false } : card
      return patch ? { ...base, ...patch } : base
    })
    return sortInboxCards(merged)
  }, [approvalsState.items, autoRunsState.summary.cards, sessionNormalized.cards, tasksState.cards, overrides, ackReads])

  const activities = useMemo(() => {
    const all: ActivityEntry[] = [
      ...autoRunsState.summary.activities,
      ...sessionNormalized.activities,
      ...tasksState.activities,
      ...transportActivities,
    ]
    return all.sort((a, b) => b.timestamp - a.timestamp)
  }, [autoRunsState.summary.activities, sessionNormalized.activities, tasksState.activities, transportActivities])

  const counters = useMemo(
    () =>
      computePulseCounters({
        signedIn,
        cards,
        sessions: safeSessions,
        runningAutoRuns: autoRunsState.summary.runningCount,
        completedAutoRuns: autoRunsState.summary.completedCount,
        approvalsState: { loading: authLoading || approvalsState.loading, error: approvalsState.error },
        autoRunsState: { loading: authLoading || autoRunsState.loading, error: autoRunsState.error },
        tasksState: { loading: authLoading || tasksState.loading, error: tasksState.error },
        sessionsState: { loading: authLoading || sessionsLoading, error: sessionsError },
      }),
    [signedIn, cards, safeSessions, autoRunsState, approvalsState, tasksState, authLoading, sessionsLoading, sessionsError],
  )

  const reload = useCallback(() => {
    setTick((n) => n + 1)
    reloadSessions()
    reloadTransport()
  }, [reloadSessions, reloadTransport])

  const act = useCallback(
    async (card: InboxCard, action: InboxAction, note?: string): Promise<ActionResult> => {
      setCardErrors((prev) => {
        if (!(card.id in prev)) return prev
        const next = { ...prev }
        delete next[card.id]
        return next
      })
      setBusyIds((prev) => new Set(prev).add(card.id))
      try {
        const res = await executeInboxAction(client, card, action, guardRef.current, { orgId: activeOrg, note })
        if (res.ok && !res.duplicate) {
          if (action === 'acknowledge') {
            setAckReads((prev) => new Set(prev).add(card.id))
          }
          if (res.nextState || res.nextBucket) {
            setOverrides((prev) => ({
              ...prev,
              [card.id]: {
                ...(res.nextState ? { state: res.nextState } : {}),
                ...(res.nextBucket ? { bucket: res.nextBucket } : {}),
                ...(action === 'acknowledge' ? { unread: false } : {}),
              },
            }))
          }
        } else if (!res.ok && res.error) {
          setCardErrors((prev) => ({ ...prev, [card.id]: res.error! }))
          if (res.nextState === 'expired') {
            setOverrides((prev) => ({ ...prev, [card.id]: { state: 'expired', bucket: 'answered' } }))
          }
        }
        return res
      } finally {
        setBusyIds((prev) => {
          const next = new Set(prev)
          next.delete(card.id)
          return next
        })
      }
    },
    [client, activeOrg],
  )

  const loading = authLoading || approvalsState.loading || autoRunsState.loading || tasksState.loading || sessionsLoading
  const firstError = approvalsState.error ?? autoRunsState.error ?? tasksState.error ?? sessionsError
  const error = firstError ? errorMessage(firstError, 'Could not load workspace updates.') : null

  return {
    signedIn,
    loading,
    error,
    counters,
    cards,
    activities,
    busyIds,
    cardErrors,
    act,
    reload,
  }
}

export interface ScheduleRoutinesHook {
  signedIn: boolean
  routines: ScheduleRoutine[]
  loading: boolean
  error: string | null
  busyIds: ReadonlySet<string>
  toggle: (routine: ScheduleRoutine) => Promise<void>
  runNow: (routine: ScheduleRoutine) => Promise<void>
  reload: () => void
}

export function useScheduleRoutines(): ScheduleRoutinesHook {
  const { client } = useAi()
  const { isAuthenticated, isLoading: authLoading } = useIam()
  const signedIn = isAuthenticated || hasSession()
  const [tick, setTick] = useState(0)
  const [routines, setRoutines] = useState<ScheduleRoutine[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set())

  useEffect(() => {
    if (!signedIn || !client) {
      setRoutines([])
      setLoading(false)
      setError(null)
      return
    }
    const stop = new AbortController()
    setLoading(true)
    setError(null)
    void fetchScheduleRoutines(client, stop.signal)
      .then((rows) => {
        if (!stop.signal.aborted) {
          setRoutines(rows)
          setLoading(false)
        }
      })
      .catch((err) => {
        if (!stop.signal.aborted) {
          setError(errorMessage(err, 'Could not load scheduled routines.'))
          setLoading(false)
        }
      })
    return () => stop.abort()
  }, [client, signedIn, tick])

  const reload = useCallback(() => setTick((n) => n + 1), [])

  const toggle = useCallback(
    async (routine: ScheduleRoutine) => {
      if (!client || busyIds.has(routine.id)) return
      setBusyIds((prev) => new Set(prev).add(routine.id))
      try {
        await client.http.json({
          method: 'PATCH',
          path: `/v1/auto/automations/${encodeURIComponent(routine.id)}`,
          body: { enabled: !routine.enabled },
        })
        setRoutines((prev) => prev.map((r) => (r.id === routine.id ? { ...r, enabled: !r.enabled } : r)))
      } catch (err) {
        setError(errorMessage(err, 'Could not update schedule.'))
      } finally {
        setBusyIds((prev) => {
          const next = new Set(prev)
          next.delete(routine.id)
          return next
        })
      }
    },
    [client, busyIds],
  )

  const runNow = useCallback(
    async (routine: ScheduleRoutine) => {
      if (!client || busyIds.has(routine.id)) return
      setBusyIds((prev) => new Set(prev).add(routine.id))
      try {
        await client.http.json({
          method: 'POST',
          path: `/v1/auto/automations/${encodeURIComponent(routine.id)}/run`,
          body: {},
        })
        reload()
      } catch (err) {
        setError(errorMessage(err, 'Could not start scheduled routine.'))
      } finally {
        setBusyIds((prev) => {
          const next = new Set(prev)
          next.delete(routine.id)
          return next
        })
      }
    },
    [client, busyIds, reload],
  )

  return {
    signedIn,
    routines,
    loading: authLoading || loading,
    error,
    busyIds,
    toggle,
    runNow,
    reload,
  }
}

/** Greeting based on local wall clock and optional user display name. */
export function pulseGreeting(name?: string | null, hour = new Date().getHours()): string {
  const first = (name ?? '').trim().split(/\s+/)[0]
  const salutation = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  return first ? `${salutation}, ${first}` : salutation
}

/** Re-export chat route helper for delegation prompts. */
export { talk }
