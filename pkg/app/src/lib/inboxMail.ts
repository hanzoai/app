/**
 * Unified Inbox (HIP-1452 Approvals + omnichannel inbox) and Hanzo Mail (HIP-1430)
 * API client, idempotency helpers, state transitions, agent mailbox presets, and
 * HTML sanitizer.
 *
 * Canonical first-party API paths only (HIP-0119 / HIP-0128):
 *   - GET  /v1/inbox/items
 *   - GET  /v1/inbox/counts
 *   - POST /v1/inbox/approvals/{id}/decide
 *   - POST /v1/inbox/items/{id}/reply
 *   - POST /v1/agent/{ref}/run
 *   - GET  /v1/mail/accounts
 *   - GET  /v1/mail/threads
 *   - GET  /v1/mail/threads/{id}
 *   - GET  /v1/mail/agent-addresses
 *   - POST /v1/mail/agent-addresses
 *   - POST /v1/mail/drafts
 *   - POST /v1/mail/drafts/{id}/send
 */

import { api } from './api'
import { bearer, org } from './session'

// ── Idempotency ─────────────────────────────────────────────────────────────

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** Check whether `value` is a well-formed RFC 4122 v4 UUID suitable for `Idempotency-Key`. */
export function isValidIdempotencyKey(value: string): boolean {
  return UUID_V4_RE.test(value.trim())
}

/** Generate an RFC 4122 v4 UUID for mutating `Idempotency-Key` headers. */
export function createIdempotencyKey(): string {
  const g = typeof globalThis !== 'undefined' ? (globalThis as { crypto?: Crypto }) : undefined
  if (g?.crypto && typeof g.crypto.randomUUID === 'function') {
    return g.crypto.randomUUID()
  }
  const bytes = new Uint8Array(16)
  if (g?.crypto && typeof g.crypto.getRandomValues === 'function') {
    g.crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

// ── Transport & Request Helpers ─────────────────────────────────────────────

export interface RequestContext {
  baseUrl?: string
  token?: string | null
  orgId?: string | null
  fetchImpl?: typeof fetch
  signal?: AbortSignal
}

export class InboxMailApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly details?: unknown

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message)
    this.name = 'InboxMailApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export function isEndpointUnavailable(error: unknown): boolean {
  if (error instanceof InboxMailApiError) {
    return error.status === 404 || error.status === 405 || error.status === 501 || error.status === 502 || error.status === 503
  }
  const status = (error as { status?: unknown } | null)?.status
  if (typeof status === 'number') {
    return status === 404 || status === 405 || status === 501 || status === 502 || status === 503
  }
  return false
}

function resolveHeaders(ctx: RequestContext, extra?: Record<string, string>): Record<string, string> {
  const token = ctx.token !== undefined ? ctx.token : bearer()
  const orgId = ctx.orgId !== undefined ? ctx.orgId : org()
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...extra,
  }
  if (token) headers.Authorization = `Bearer ${token}`
  if (orgId) headers['X-Org-Id'] = orgId
  return headers
}

async function requestJson<T>(
  path: string,
  init: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
    body?: unknown
    idempotencyKey?: string
  },
  ctx: RequestContext = {},
): Promise<{ status: number; data: T }> {
  const base = (ctx.baseUrl ?? api()).replace(/\/+$/, '')
  const url = `${base}${path.startsWith('/') ? path : `/${path}`}`
  const fetcher = ctx.fetchImpl ?? fetch
  const extraHeaders: Record<string, string> = {}
  if (init.body !== undefined) extraHeaders['Content-Type'] = 'application/json'
  if (init.idempotencyKey) extraHeaders['Idempotency-Key'] = init.idempotencyKey

  const res = await fetcher(url, {
    method: init.method ?? 'GET',
    headers: resolveHeaders(ctx, extraHeaders),
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: ctx.signal,
  })

  const rawText = await res.text()
  let parsed: unknown = null
  if (rawText) {
    try {
      parsed = JSON.parse(rawText)
    } catch {
      parsed = { message: rawText }
    }
  }

  if (!res.ok && res.status !== 202) {
    const errObj = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>
    const nested = (errObj.error && typeof errObj.error === 'object' ? errObj.error : null) as Record<string, unknown> | null
    const message =
      (typeof nested?.message === 'string' && nested.message) ||
      (typeof errObj.message === 'string' && errObj.message) ||
      (typeof errObj.error === 'string' && errObj.error) ||
      `Request failed (${res.status})`
    const code =
      (typeof nested?.code === 'string' && nested.code) ||
      (typeof errObj.code === 'string' && errObj.code) ||
      undefined
    throw new InboxMailApiError(message, res.status, code, parsed)
  }

  return { status: res.status, data: (parsed ?? {}) as T }
}

// ── Unified Inbox Types (HIP-1452) ──────────────────────────────────────────

export type InboxFilter = 'priority' | 'all' | 'unread' | 'mail' | 'approvals' | 'agents' | 'team'

export interface InboxFilterMeta {
  readonly id: InboxFilter
  readonly label: string
}

export const INBOX_FILTERS: readonly InboxFilterMeta[] = [
  { id: 'priority', label: 'Priority' },
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'mail', label: 'Mail' },
  { id: 'approvals', label: 'Approvals' },
  { id: 'agents', label: 'Agents' },
  { id: 'team', label: 'Team' },
]

export type InboxItemKind = 'mail' | 'approval' | 'agent' | 'team' | 'transport'

export type InboxItemStatus =
  | 'open'
  | 'unread'
  | 'waiting_approval'
  | 'approved'
  | 'rejected'
  | 'expired'
  | 'archived'
  | 'resolved'

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical'

export interface ApprovalEvidence {
  id: string
  kai_decision_id?: string | null
  risk_level?: RiskLevel | string | null
  estimated_cost_micro_usd?: number | null
  expires_at?: string | number | null
  policy_name?: string | null
  rationale?: string | null
  action_summary?: string | null
  proposed_payload?: Record<string, unknown> | string | null
  status: 'waiting_approval' | 'approved' | 'rejected' | 'expired'
  decision_id?: string | null
  decided_at?: string | null
  decided_by?: string | null
  idempotency_key?: string | null
  rejection_reason?: string | null
}

export interface InboxThreadMessage {
  id: string
  sender: string
  sender_address?: string | null
  role?: 'user' | 'assistant' | 'agent' | 'external' | 'system'
  text: string
  created_at: number
}

export interface InboxItem {
  id: string
  kind: InboxItemKind
  source: string
  channel_id?: string | null
  thread_id?: string | null
  title: string
  sender: string
  sender_address?: string | null
  preview: string
  unread: boolean
  priority: boolean
  status: InboxItemStatus
  updated_at: number
  agent_ref?: string | null
  approval?: ApprovalEvidence | null
  messages: InboxThreadMessage[]
  /** Present when synthesized from the legacy `/v1/transport/inbox` fallback. */
  transport_fallback?: boolean
}

export interface InboxCounts {
  priority: number
  all: number
  unread: number
  mail: number
  approvals: number
  agents: number
  team: number
}

export type ApprovalDecisionAction = 'approve' | 'reject' | 'edit_approve'

export interface ApprovalDecisionPayload {
  decision: ApprovalDecisionAction
  reason?: string
  edited_payload?: Record<string, unknown> | string
}

export interface ApprovalDecisionResult {
  approval_id: string
  status: 'approved' | 'rejected'
  decision_id: string
  decided_at: string
  decided_by?: string | null
  idempotency_key: string
  edited_payload?: Record<string, unknown> | string | null
}

export interface InboxReplyResult {
  id: string
  item_id: string
  status: 'sent' | 'pending_approval'
  approval_id?: string | null
  kai_decision_id?: string | null
  created_at?: string | null
  idempotency_key: string
}

export interface AgentRunResult {
  run_id: string
  agent_ref: string
  status: string
  output?: string | null
  approval_id?: string | null
  idempotency_key: string
}

// ── Unified Inbox Normalization & Formatting Helpers ────────────────────────

function toUnixMs(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    // Unix seconds (< 1e12) vs milliseconds (>= 1e12)
    return value > 0 && value < 1e12 ? value * 1000 : value
  }
  if (typeof value === 'string' && value.trim()) {
    const num = Number(value)
    if (Number.isFinite(num) && num > 0) return num < 1e12 ? num * 1000 : num
    const parsed = Date.parse(value)
    if (!Number.isNaN(parsed)) return parsed
  }
  return 0
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

export function normalizeRiskLevel(level?: string | null): {
  level: RiskLevel
  label: string
  elevated: boolean
} {
  const clean = (level ?? '').trim().toLowerCase()
  if (clean === 'critical' || clean === 'severe') return { level: 'critical', label: 'Critical risk', elevated: true }
  if (clean === 'high') return { level: 'high', label: 'High risk', elevated: true }
  if (clean === 'medium' || clean === 'moderate') return { level: 'medium', label: 'Medium risk', elevated: false }
  return { level: 'low', label: 'Low risk', elevated: false }
}

/**
 * Format micro-USD (`estimated_cost_micro_usd`, 1 USD = 1,000,000 micro-USD)
 * into a concise human-readable dollar amount.
 */
export function formatMicroUsd(microUsd?: number | null): string {
  if (microUsd === null || microUsd === undefined || !Number.isFinite(microUsd)) return '$0.00'
  const clamped = Math.max(0, microUsd)
  const usd = clamped / 1_000_000
  if (usd === 0) return '$0.00'
  if (usd < 0.001) return `$${usd.toFixed(4)}`
  if (usd < 0.1) return `$${usd.toFixed(3)}`
  return `$${usd.toFixed(2)}`
}

/**
 * Compute remaining time before an approval expires.
 * `urgent` is true when <= 5 minutes remain and not yet expired.
 */
export function formatExpiryCountdown(
  expiresAt?: string | number | null,
  nowMs: number = Date.now(),
): { label: string; expired: boolean; urgent: boolean; remainingMs: number | null } {
  if (expiresAt === null || expiresAt === undefined || expiresAt === '') {
    return { label: 'No expiry', expired: false, urgent: false, remainingMs: null }
  }
  const targetMs = toUnixMs(expiresAt)
  if (!targetMs) {
    return { label: 'No expiry', expired: false, urgent: false, remainingMs: null }
  }
  const remainingMs = targetMs - nowMs
  if (remainingMs <= 0) {
    return { label: 'Expired', expired: true, urgent: false, remainingMs: 0 }
  }
  const totalSec = Math.ceil(remainingMs / 1000)
  const urgent = remainingMs <= 5 * 60 * 1000
  if (totalSec < 60) {
    return { label: `Expires in ${totalSec}s`, expired: false, urgent, remainingMs }
  }
  const totalMin = Math.floor(totalSec / 60)
  const remSec = totalSec % 60
  if (totalMin < 60) {
    return { label: `Expires in ${totalMin}m ${remSec}s`, expired: false, urgent, remainingMs }
  }
  const hours = Math.floor(totalMin / 60)
  const remMin = totalMin % 60
  if (hours < 24) {
    return { label: `Expires in ${hours}h ${remMin}m`, expired: false, urgent: false, remainingMs }
  }
  const days = Math.floor(hours / 24)
  return { label: `Expires in ${days}d ${hours % 24}h`, expired: false, urgent: false, remainingMs }
}

function normalizeApproval(raw: unknown, fallbackId: string, itemStatus?: string): ApprovalEvidence | null {
  if (!raw || typeof raw !== 'object') {
    if (itemStatus !== 'waiting_approval') return null
    return { id: fallbackId, status: 'waiting_approval' }
  }
  const r = raw as Record<string, unknown>
  const rawStatus = asString(r.status, itemStatus ?? 'waiting_approval').toLowerCase()
  const status: ApprovalEvidence['status'] =
    rawStatus === 'approved'
      ? 'approved'
      : rawStatus === 'rejected'
        ? 'rejected'
        : rawStatus === 'expired'
          ? 'expired'
          : 'waiting_approval'

  const payload =
    r.proposed_payload !== undefined
      ? (r.proposed_payload as Record<string, unknown> | string | null)
      : r.payload !== undefined
        ? (r.payload as Record<string, unknown> | string | null)
        : r.draft !== undefined
          ? (r.draft as Record<string, unknown> | string | null)
          : null

  return {
    id: asString(r.id ?? r.approval_id, fallbackId),
    kai_decision_id: asNullableString(r.kai_decision_id ?? r.kaiDecisionId),
    risk_level: asNullableString(r.risk_level ?? r.riskLevel),
    estimated_cost_micro_usd: asNumber(r.estimated_cost_micro_usd ?? r.estimatedCostMicroUsd),
    expires_at: (r.expires_at ?? r.expiresAt ?? null) as string | number | null,
    policy_name: asNullableString(r.policy_name ?? r.policyName ?? r.policy),
    rationale: asNullableString(r.rationale ?? r.reason ?? r.policy_reason),
    action_summary: asNullableString(r.action_summary ?? r.actionSummary ?? r.action ?? r.summary),
    proposed_payload: payload,
    status,
    decision_id: asNullableString(r.decision_id ?? r.decisionId),
    decided_at: asNullableString(r.decided_at ?? r.decidedAt),
    decided_by: asNullableString(r.decided_by ?? r.decidedBy),
    idempotency_key: asNullableString(r.idempotency_key ?? r.idempotencyKey),
    rejection_reason: asNullableString(r.rejection_reason ?? r.rejectionReason),
  }
}

export function normalizeInboxItem(raw: unknown): InboxItem | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = asString(r.id ?? r.item_id)
  if (!id) return null

  const rawStatus = asString(r.status, 'open').toLowerCase()
  const status: InboxItemStatus =
    rawStatus === 'waiting_approval' || rawStatus === 'pending_approval'
      ? 'waiting_approval'
      : rawStatus === 'approved'
        ? 'approved'
        : rawStatus === 'rejected'
          ? 'rejected'
          : rawStatus === 'expired'
            ? 'expired'
            : rawStatus === 'archived'
              ? 'archived'
              : rawStatus === 'resolved'
                ? 'resolved'
                : rawStatus === 'unread'
                  ? 'unread'
                  : 'open'

  const rawKind = asString(r.kind ?? r.category ?? r.type, '').toLowerCase()
  const source = asString(r.source ?? r.transport ?? r.channel_type, rawKind || 'inbox').toLowerCase()
  const kind: InboxItemKind =
    status === 'waiting_approval' || rawKind === 'approval' || Boolean(r.approval)
      ? 'approval'
      : rawKind === 'mail' || source === 'mail' || source === 'email' || source === 'gmail' || source === 'outlook'
        ? 'mail'
        : rawKind === 'agent' || rawKind === 'agents' || Boolean(r.agent_ref ?? r.agentRef)
          ? 'agent'
          : rawKind === 'team' || source === 'team'
            ? 'team'
            : 'transport'

  const approvalRaw =
    r.approval ??
    (status === 'waiting_approval' || r.kai_decision_id || r.kaiDecisionId
      ? {
          id: r.approval_id ?? r.approvalId ?? id,
          kai_decision_id: r.kai_decision_id ?? r.kaiDecisionId,
          risk_level: r.risk_level ?? r.riskLevel,
          estimated_cost_micro_usd: r.estimated_cost_micro_usd ?? r.estimatedCostMicroUsd,
          expires_at: r.expires_at ?? r.expiresAt,
          policy_name: r.policy_name ?? r.policyName,
          rationale: r.rationale ?? r.reason,
          action_summary: r.action_summary ?? r.actionSummary,
          proposed_payload: r.proposed_payload ?? r.payload,
          status,
        }
      : null)

  const approval = normalizeApproval(approvalRaw, asString(r.approval_id ?? r.approvalId, id), status)
  const sender = asString(r.sender ?? r.from ?? r.author ?? r.sender_name, source)
  const title = asString(r.title ?? r.subject, sender || id)
  const preview = asString(r.preview ?? r.snippet ?? r.body ?? r.text, '')
  const updatedAt = toUnixMs(r.updated_at ?? r.updatedAt ?? r.created_at ?? r.createdAt ?? r.last_at ?? r.lastAt)

  const rawMessages = Array.isArray(r.messages) ? r.messages : []
  const messages: InboxThreadMessage[] = rawMessages
    .map((m, idx): InboxThreadMessage | null => {
      if (!m || typeof m !== 'object') return null
      const msg = m as Record<string, unknown>
      return {
        id: asString(msg.id, `${id}-msg-${idx}`),
        sender: asString(msg.sender ?? msg.from ?? msg.author, sender),
        sender_address: asNullableString(msg.sender_address ?? msg.from_address),
        role: (asNullableString(msg.role) as InboxThreadMessage['role']) ?? 'external',
        text: asString(msg.text ?? msg.body ?? msg.content, ''),
        created_at: toUnixMs(msg.created_at ?? msg.createdAt ?? updatedAt),
      }
    })
    .filter((m): m is InboxThreadMessage => Boolean(m))

  if (messages.length === 0 && preview) {
    messages.push({
      id: `${id}-lead`,
      sender,
      sender_address: asNullableString(r.sender_address ?? r.from_address),
      role: kind === 'agent' ? 'agent' : 'external',
      text: preview,
      created_at: updatedAt,
    })
  }

  return {
    id,
    kind,
    source,
    channel_id: asNullableString(r.channel_id ?? r.channelId),
    thread_id: asNullableString(r.thread_id ?? r.threadId),
    title,
    sender,
    sender_address: asNullableString(r.sender_address ?? r.from_address),
    preview,
    unread: Boolean(r.unread ?? status === 'unread'),
    priority: Boolean(r.priority ?? r.is_priority ?? status === 'waiting_approval'),
    status,
    updated_at: updatedAt,
    agent_ref: asNullableString(r.agent_ref ?? r.agentRef),
    approval,
    messages,
  }
}

export function computeInboxCounts(items: readonly InboxItem[]): InboxCounts {
  let priority = 0
  let unread = 0
  let mail = 0
  let approvals = 0
  let agents = 0
  let team = 0

  for (const item of items) {
    const isPendingApproval = item.status === 'waiting_approval' || item.approval?.status === 'waiting_approval'
    if (item.priority || isPendingApproval) priority += 1
    if (item.unread) unread += 1
    if (item.kind === 'mail') mail += 1
    if (isPendingApproval || item.kind === 'approval') approvals += 1
    if (item.kind === 'agent' || Boolean(item.agent_ref)) agents += 1
    if (item.kind === 'team') team += 1
  }

  return {
    priority,
    all: items.length,
    unread,
    mail,
    approvals,
    agents,
    team,
  }
}

export function filterInboxItems(items: readonly InboxItem[], filter: InboxFilter): InboxItem[] {
  switch (filter) {
    case 'priority':
      return items.filter((item) => item.priority || item.status === 'waiting_approval' || item.approval?.status === 'waiting_approval')
    case 'unread':
      return items.filter((item) => item.unread)
    case 'mail':
      return items.filter((item) => item.kind === 'mail')
    case 'approvals':
      return items.filter((item) => item.status === 'waiting_approval' || item.kind === 'approval' || Boolean(item.approval))
    case 'agents':
      return items.filter((item) => item.kind === 'agent' || Boolean(item.agent_ref))
    case 'team':
      return items.filter((item) => item.kind === 'team')
    case 'all':
    default:
      return [...items]
  }
}

/**
 * Pure state transition for HIP-1452 approval decisions.
 * Rejects transitions on terminal states (`approved`, `rejected`, `expired`) so a
 * retry or duplicate click can never double-approve or overwrite a finalized receipt.
 */
export function applyApprovalDecision(
  items: readonly InboxItem[],
  approvalId: string,
  outcome: ApprovalDecisionResult,
  nowMs: number = Date.now(),
): { items: InboxItem[]; applied: boolean; reason?: string } {
  let applied = false
  let reason: string | undefined

  const next = items.map((item) => {
    const matches = item.approval?.id === approvalId || item.id === approvalId
    if (!matches) return item

    const currentStatus = item.approval?.status ?? item.status
    if (currentStatus === 'approved' || currentStatus === 'rejected') {
      reason = `Approval already ${currentStatus}`
      return item
    }
    if (currentStatus === 'expired') {
      reason = 'Approval has expired'
      return item
    }
    const expiry = formatExpiryCountdown(item.approval?.expires_at, nowMs)
    if (expiry.expired) {
      reason = 'Approval has expired'
      return {
        ...item,
        status: 'expired' as const,
        approval: item.approval ? { ...item.approval, status: 'expired' as const } : item.approval,
      }
    }

    applied = true
    return {
      ...item,
      unread: false,
      status: outcome.status,
      approval: {
        ...(item.approval ?? { id: approvalId }),
        id: item.approval?.id ?? approvalId,
        status: outcome.status,
        decision_id: outcome.decision_id,
        decided_at: outcome.decided_at,
        decided_by: outcome.decided_by ?? null,
        idempotency_key: outcome.idempotency_key,
        ...(outcome.edited_payload !== undefined ? { proposed_payload: outcome.edited_payload } : null),
      },
    }
  })

  if (!applied && !reason) {
    reason = 'Approval not found'
  }
  return { items: next, applied, reason }
}

/** Shape compatible with `useConversations()` from `./conversations`. */
export interface TransportFallbackConversation {
  key: string
  title: string
  transport: string
  lastAt: number
  preview: string
  arrival: {
    key: string
    transport: string
    channelId?: string
    messages: { id: string | number; sender?: string; text: string; createdAt: number }[]
  }
}

/** Map legacy `/v1/transport/inbox` arrivals into Unified Inbox items when `/v1/inbox` is unavailable. */
export function mapTransportConversationsToInboxItems(
  conversations: readonly TransportFallbackConversation[],
): InboxItem[] {
  return conversations.map((conv) => {
    const transport = conv.transport.toLowerCase()
    const isMail = transport === 'mail' || transport === 'email' || transport === 'gmail' || transport === 'outlook'
    return {
      id: conv.key,
      kind: isMail ? 'mail' : 'transport',
      source: conv.transport,
      channel_id: conv.arrival.channelId ?? null,
      title: conv.title,
      sender: conv.title,
      preview: conv.preview,
      unread: false,
      priority: false,
      status: 'open',
      updated_at: conv.lastAt,
      messages: [...conv.arrival.messages]
        .sort((a, b) => a.createdAt - b.createdAt)
        .map((m) => ({
          id: String(m.id),
          sender: m.sender || conv.title,
          role: 'external' as const,
          text: m.text,
          created_at: toUnixMs(m.createdAt),
        })),
      transport_fallback: true,
    }
  })
}

/**
 * Parse unified command bar text to detect explicit agent delegation (`@research ...`,
 * `/ask ...`, `/delegate @sales ...`) vs direct reply text.
 */
export function parseCommandBarInput(raw: string): {
  mode: 'delegate' | 'reply'
  agentRef: string
  text: string
} {
  const trimmed = raw.trim()
  const delegateMatch = trimmed.match(/^(?:\/(?:ask|delegate)\s+)?@([a-z0-9][a-z0-9._-]{0,31})\s+([\s\S]+)$/i)
  if (delegateMatch) {
    return {
      mode: 'delegate',
      agentRef: delegateMatch[1]!.toLowerCase(),
      text: delegateMatch[2]!.trim(),
    }
  }
  const slashAsk = trimmed.match(/^\/(?:ask|delegate|hanzo)\s+([\s\S]+)$/i)
  if (slashAsk) {
    return {
      mode: 'delegate',
      agentRef: 'assistant',
      text: slashAsk[1]!.trim(),
    }
  }
  return {
    mode: 'reply',
    agentRef: 'assistant',
    text: trimmed,
  }
}

// ── Unified Inbox API Calls ─────────────────────────────────────────────────

export async function fetchInboxItems(
  opts: { filter?: InboxFilter; limit?: number; cursor?: string } = {},
  ctx: RequestContext = {},
): Promise<{ items: InboxItem[]; nextCursor?: string | null; fallback: boolean }> {
  const params = new URLSearchParams()
  if (opts.filter && opts.filter !== 'all') params.set('filter', opts.filter)
  if (opts.limit) params.set('limit', String(opts.limit))
  if (opts.cursor) params.set('cursor', opts.cursor)
  const qs = params.toString()
  const path = qs ? `/v1/inbox/items?${qs}` : '/v1/inbox/items'

  try {
    const { data } = await requestJson<Record<string, unknown>>(path, { method: 'GET' }, ctx)
    const rawList = Array.isArray(data)
      ? data
      : Array.isArray(data.items)
        ? data.items
        : Array.isArray(data.data)
          ? data.data
          : []
    const items = rawList
      .map(normalizeInboxItem)
      .filter((item): item is InboxItem => Boolean(item))
      .sort((a, b) => b.updated_at - a.updated_at)
    const nextCursor = asNullableString(
      !Array.isArray(data) ? (data.next_cursor ?? data.nextCursor ?? data.cursor) : null,
    )
    return { items, nextCursor, fallback: false }
  } catch (error) {
    if (isEndpointUnavailable(error)) {
      return { items: [], nextCursor: null, fallback: true }
    }
    throw error
  }
}

export async function fetchInboxCounts(
  ctx: RequestContext = {},
): Promise<{ counts: InboxCounts | null; fallback: boolean }> {
  try {
    const { data } = await requestJson<Record<string, unknown>>('/v1/inbox/counts', { method: 'GET' }, ctx)
    const source = (data.counts && typeof data.counts === 'object' ? data.counts : data) as Record<string, unknown>
    return {
      counts: {
        priority: asNumber(source.priority) ?? 0,
        all: asNumber(source.all ?? source.total) ?? 0,
        unread: asNumber(source.unread) ?? 0,
        mail: asNumber(source.mail) ?? 0,
        approvals: asNumber(source.approvals ?? source.waiting_approval) ?? 0,
        agents: asNumber(source.agents) ?? 0,
        team: asNumber(source.team) ?? 0,
      },
      fallback: false,
    }
  } catch (error) {
    if (isEndpointUnavailable(error)) {
      return { counts: null, fallback: true }
    }
    throw error
  }
}

export async function decideApproval(
  approvalId: string,
  payload: ApprovalDecisionPayload,
  opts: { idempotencyKey?: string } = {},
  ctx: RequestContext = {},
): Promise<ApprovalDecisionResult> {
  const idempotencyKey = opts.idempotencyKey ?? createIdempotencyKey()
  const { data } = await requestJson<Record<string, unknown>>(
    `/v1/inbox/approvals/${encodeURIComponent(approvalId)}/decide`,
    {
      method: 'POST',
      idempotencyKey,
      body: {
        decision: payload.decision,
        ...(payload.reason?.trim() ? { reason: payload.reason.trim() } : null),
        ...(payload.edited_payload !== undefined ? { edited_payload: payload.edited_payload } : null),
      },
    },
    ctx,
  )

  const resolvedStatus =
    asString(data.status, '').toLowerCase() === 'rejected' || payload.decision === 'reject'
      ? 'rejected'
      : 'approved'

  return {
    approval_id: asString(data.approval_id ?? data.id, approvalId),
    status: resolvedStatus,
    decision_id: asString(data.decision_id ?? data.decisionId ?? data.id, idempotencyKey),
    decided_at: asString(data.decided_at ?? data.decidedAt, new Date().toISOString()),
    decided_by: asNullableString(data.decided_by ?? data.decidedBy),
    idempotency_key: idempotencyKey,
    edited_payload: payload.edited_payload ?? null,
  }
}

export async function replyToInboxItem(
  itemId: string,
  body: { text: string; channel_id?: string | null },
  opts: { idempotencyKey?: string } = {},
  ctx: RequestContext = {},
): Promise<InboxReplyResult> {
  const idempotencyKey = opts.idempotencyKey ?? createIdempotencyKey()
  const { status, data } = await requestJson<Record<string, unknown>>(
    `/v1/inbox/items/${encodeURIComponent(itemId)}/reply`,
    {
      method: 'POST',
      idempotencyKey,
      body: {
        text: body.text,
        body: body.text,
        ...(body.channel_id ? { channel_id: body.channel_id } : null),
      },
    },
    ctx,
  )

  const pending = status === 202 || asString(data.status, '').toLowerCase() === 'pending_approval'
  return {
    id: asString(data.id ?? data.message_id, idempotencyKey),
    item_id: itemId,
    status: pending ? 'pending_approval' : 'sent',
    approval_id: asNullableString(data.approval_id ?? data.approvalId),
    kai_decision_id: asNullableString(data.kai_decision_id ?? data.kaiDecisionId),
    created_at: asNullableString(data.created_at ?? data.createdAt),
    idempotency_key: idempotencyKey,
  }
}

export async function runAgentDelegation(
  agentRef: string,
  input: { prompt: string; inbox_item_id?: string | null; thread_id?: string | null },
  opts: { idempotencyKey?: string } = {},
  ctx: RequestContext = {},
): Promise<AgentRunResult> {
  const cleanRef = agentRef.trim().replace(/^@/, '') || 'assistant'
  const idempotencyKey = opts.idempotencyKey ?? createIdempotencyKey()
  const { data } = await requestJson<Record<string, unknown>>(
    `/v1/agent/${encodeURIComponent(cleanRef)}/run`,
    {
      method: 'POST',
      idempotencyKey,
      body: {
        input: input.prompt,
        prompt: input.prompt,
        ...(input.inbox_item_id ? { inbox_item_id: input.inbox_item_id } : null),
        ...(input.thread_id ? { thread_id: input.thread_id } : null),
      },
    },
    ctx,
  )

  return {
    run_id: asString(data.run_id ?? data.id, idempotencyKey),
    agent_ref: cleanRef,
    status: asString(data.status, 'queued'),
    output: asNullableString(data.output ?? data.message ?? data.summary),
    approval_id: asNullableString(data.approval_id ?? data.approvalId),
    idempotency_key: idempotencyKey,
  }
}

// ── Hanzo Mail Types & Agent Mailbox Presets (HIP-1430) ─────────────────────

export type MailFolder = 'inbox' | 'drafts' | 'sent' | 'archive' | 'spam'

export interface MailFolderMeta {
  readonly id: MailFolder
  readonly label: string
}

export const MAIL_FOLDERS: readonly MailFolderMeta[] = [
  { id: 'inbox', label: 'Inbox' },
  { id: 'drafts', label: 'Drafts' },
  { id: 'sent', label: 'Sent' },
  { id: 'archive', label: 'Archive' },
  { id: 'spam', label: 'Spam' },
]

export type AgentAutonomyPolicy = 'manual' | 'draft_only' | 'approve_external' | 'autonomous'

export interface AgentMailboxPreset {
  readonly handle: 'research' | 'sales' | 'support' | 'engineering' | 'assistant' | 'finance'
  readonly name: string
  readonly summary: string
  readonly defaultAutonomy: AgentAutonomyPolicy
  readonly defaultApprovalPolicy: string
  readonly defaultSpendLimitMicroUsd: number
}

export const AGENT_MAILBOX_PRESETS: readonly AgentMailboxPreset[] = [
  {
    handle: 'research',
    name: 'Research',
    summary: 'Literature triage, citation digests, and dataset intake',
    defaultAutonomy: 'draft_only',
    defaultApprovalPolicy: 'Draft replies · Approval on external send',
    defaultSpendLimitMicroUsd: 250_000,
  },
  {
    handle: 'sales',
    name: 'Sales',
    summary: 'Inbound leads, qualification follow-ups, and proposal drafts',
    defaultAutonomy: 'approve_external',
    defaultApprovalPolicy: 'Approve all external outbound',
    defaultSpendLimitMicroUsd: 500_000,
  },
  {
    handle: 'support',
    name: 'Support',
    summary: 'Customer tickets, SLA routing, and known-issue replies',
    defaultAutonomy: 'approve_external',
    defaultApprovalPolicy: 'Auto-triage · Gate refunds & escalations',
    defaultSpendLimitMicroUsd: 250_000,
  },
  {
    handle: 'engineering',
    name: 'Engineering',
    summary: 'Incident alerts, security advisories, and CI notifications',
    defaultAutonomy: 'draft_only',
    defaultApprovalPolicy: 'Auto-label · Human approval on reply',
    defaultSpendLimitMicroUsd: 250_000,
  },
  {
    handle: 'assistant',
    name: 'Assistant',
    summary: 'Executive triage, scheduling requests, and daily summaries',
    defaultAutonomy: 'approve_external',
    defaultApprovalPolicy: 'Draft & approve before sending',
    defaultSpendLimitMicroUsd: 250_000,
  },
  {
    handle: 'finance',
    name: 'Finance',
    summary: 'Invoices, vendor billing, receipts, and spend approvals',
    defaultAutonomy: 'manual',
    defaultApprovalPolicy: 'Strict human approval required',
    defaultSpendLimitMicroUsd: 0,
  },
]

export interface MailAccount {
  id: string
  address: string
  display_name?: string | null
  provider: string
  status: 'connected' | 'syncing' | 'error' | 'disconnected'
}

export interface AgentMailboxAddress {
  id: string
  handle: string
  address: string
  display_name: string
  autonomy_policy: AgentAutonomyPolicy
  approval_policy: string
  agent_ref: string
  active: boolean
  unread_count?: number
}

export interface MailAttachment {
  id: string
  filename: string
  content_type?: string | null
  size_bytes?: number | null
}

export interface MailMessage {
  id: string
  thread_id: string
  from: string
  from_name?: string | null
  to: string[]
  cc?: string[]
  subject: string
  text_body?: string | null
  html_body?: string | null
  created_at: number
  is_draft?: boolean
  attachments?: MailAttachment[]
}

export interface MailThread {
  id: string
  folder: MailFolder
  subject: string
  participants: string[]
  snippet: string
  unread: boolean
  updated_at: number
  message_count: number
  account_address?: string | null
  agent_address?: string | null
  pending_approval_id?: string | null
  labels?: string[]
  messages?: MailMessage[]
}

export interface MailDraftPayload {
  id?: string
  from_address?: string
  to: string[]
  cc?: string[]
  bcc?: string[]
  subject: string
  body: string
  thread_id?: string
  in_reply_to?: string
}

export interface MailDraftRecord {
  id: string
  to: string[]
  cc?: string[]
  bcc?: string[]
  subject: string
  body: string
  from_address?: string | null
  updated_at: string
}

export type MailSendResult =
  | {
      status: 'sent'
      httpStatus: number
      message_id: string
      thread_id?: string | null
      idempotency_key: string
    }
  | {
      status: 'pending_approval'
      httpStatus: 202
      approval_id: string
      kai_decision_id?: string | null
      message: string
      idempotency_key: string
    }

// ── Agent Preset Formatting Helpers ─────────────────────────────────────────

export function formatAgentPreset(
  preset: Pick<AgentMailboxPreset, 'handle' | 'name' | 'defaultAutonomy' | 'defaultApprovalPolicy'>,
  domain?: string | null,
): {
  addressLabel: string
  autonomyBadge: string
  approvalSummary: string
} {
  const cleanDomain = (domain ?? '').trim().replace(/^@+/, '')
  const addressLabel = cleanDomain ? `${preset.handle}@${cleanDomain}` : `${preset.handle}@`
  return {
    addressLabel,
    autonomyBadge: formatAutonomyBadge(preset.defaultAutonomy),
    approvalSummary: preset.defaultApprovalPolicy,
  }
}

export function formatAutonomyBadge(policy: AgentAutonomyPolicy | string): string {
  switch ((policy ?? '').toLowerCase()) {
    case 'manual':
      return 'Manual · Strict approval'
    case 'draft_only':
      return 'Draft only'
    case 'approve_external':
      return 'Approve external'
    case 'autonomous':
      return 'Autonomous'
    default:
      return 'Approval gated'
  }
}

export function normalizeAgentHandle(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/@.*$/, '')
    .replace(/[^a-z0-9._-]/g, '')
}

export function buildCreateAgentAddressPayload(input: {
  handle: string
  domain?: string
  display_name?: string
  autonomy_policy: AgentAutonomyPolicy
  approval_policy?: string
  agent_ref?: string
}): {
  handle: string
  address: string
  display_name: string
  autonomy_policy: AgentAutonomyPolicy
  approval_policy: string
  agent_ref: string
} {
  const handle = normalizeAgentHandle(input.handle)
  if (!handle) {
    throw new Error('Agent mailbox handle is required.')
  }
  const cleanDomain = (input.domain ?? '').trim().replace(/^@+/, '')
  const address = cleanDomain ? `${handle}@${cleanDomain}` : `${handle}@`
  const preset = AGENT_MAILBOX_PRESETS.find((p) => p.handle === handle)
  return {
    handle,
    address,
    display_name: input.display_name?.trim() || preset?.name || `${handle.charAt(0).toUpperCase()}${handle.slice(1)}`,
    autonomy_policy: input.autonomy_policy,
    approval_policy: input.approval_policy?.trim() || preset?.defaultApprovalPolicy || formatAutonomyBadge(input.autonomy_policy),
    agent_ref: input.agent_ref?.trim() || handle,
  }
}

// ── Mail Sanitization ───────────────────────────────────────────────────────

const BLOCKED_TAG_BLOCKS = [
  /<script\b[^>]*>[\s\S]*?<\/script>/gi,
  /<style\b[^>]*>[\s\S]*?<\/style>/gi,
  /<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi,
  /<object\b[^>]*>[\s\S]*?<\/object>/gi,
  /<embed\b[^>]*>[\s\S]*?<\/embed>/gi,
  /<form\b[^>]*>[\s\S]*?<\/form>/gi,
  /<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi,
  /<svg\b[^>]*>[\s\S]*?<\/svg>/gi,
]

/**
 * Strip dangerous tags, inline event handlers, scriptable URLs, and 1x1 tracking
 * pixels from untrusted email HTML.
 */
export function sanitizeMailHtml(rawHtml: string): string {
  let clean = rawHtml
  for (const pattern of BLOCKED_TAG_BLOCKS) {
    clean = clean.replace(pattern, '')
  }
  // Remove self-closing dangerous tags and tracking pixel images
  clean = clean.replace(/<(?:script|iframe|object|embed|meta|link|base)\b[^>]*\/?>/gi, '')
  clean = clean.replace(/<img\b[^>]*(?:width=["']?1["']?|height=["']?1["']?)[^>]*\/?>/gi, '')
  // Strip inline event handlers (onclick=, onerror=, etc.)
  clean = clean.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  // Neutralize javascript:, vbscript:, and data:text/html URIs
  clean = clean.replace(/(href|src)\s*=\s*(["'])\s*(?:javascript|vbscript|data\s*:\s*text\/html)[\s\S]*?\2/gi, '$1="#"')
  clean = clean.replace(/(href|src)\s*=\s*(?:javascript|vbscript):[^\s>]+/gi, '$1="#"')
  return clean.trim()
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
}

/**
 * Convert an email message (plain text or untrusted HTML) into safe plain-text
 * paragraphs + optional quoted reply text for zero-XSS React rendering.
 */
export function extractSafeMailBody(message: Pick<MailMessage, 'text_body' | 'html_body'>): {
  body: string
  quoted: string | null
  hadSanitizedHtml: boolean
} {
  let raw = ''
  let hadSanitizedHtml = false

  if (message.text_body && message.text_body.trim()) {
    raw = message.text_body
  } else if (message.html_body && message.html_body.trim()) {
    hadSanitizedHtml = true
    const sanitized = sanitizeMailHtml(message.html_body)
    raw = decodeHtmlEntities(
      sanitized
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(?:p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
        .replace(/<li\b[^>]*>/gi, '• ')
        .replace(/<[^>]+>/g, ''),
    )
  }

  const normalized = raw.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  const lines = normalized.split('\n')
  const quoteStart = lines.findIndex((line) => line.trim().startsWith('>') || /^On .+ wrote:$/.test(line.trim()))
  if (quoteStart > 0) {
    return {
      body: lines.slice(0, quoteStart).join('\n').trim(),
      quoted: lines.slice(quoteStart).join('\n').trim(),
      hadSanitizedHtml,
    }
  }
  return { body: normalized, quoted: null, hadSanitizedHtml }
}

// ── Hanzo Mail Normalization & API Calls ────────────────────────────────────

function normalizeStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((v) => (typeof v === 'string' ? v.trim() : '')).filter(Boolean)
  }
  if (typeof value === 'string' && value.trim()) {
    return value
      .split(/[,;]+/)
      .map((v) => v.trim())
      .filter(Boolean)
  }
  return []
}

function normalizeMailMessage(raw: unknown, threadId: string, idx: number): MailMessage | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  return {
    id: asString(r.id ?? r.message_id, `${threadId}-m-${idx}`),
    thread_id: asString(r.thread_id ?? r.threadId, threadId),
    from: asString(r.from ?? r.sender ?? r.from_address, 'unknown'),
    from_name: asNullableString(r.from_name ?? r.sender_name),
    to: normalizeStringList(r.to ?? r.recipients),
    cc: normalizeStringList(r.cc),
    subject: asString(r.subject, '(No subject)'),
    text_body: asNullableString(r.text_body ?? r.text ?? r.body ?? r.plain),
    html_body: asNullableString(r.html_body ?? r.html),
    created_at: toUnixMs(r.created_at ?? r.createdAt ?? r.sent_at ?? r.received_at ?? r.date),
    is_draft: Boolean(r.is_draft ?? r.draft),
    attachments: Array.isArray(r.attachments)
      ? r.attachments
          .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
          .map((a, aIdx) => ({
            id: asString(a.id, `${threadId}-att-${aIdx}`),
            filename: asString(a.filename ?? a.name, 'attachment'),
            content_type: asNullableString(a.content_type ?? a.mime_type),
            size_bytes: asNumber(a.size_bytes ?? a.size),
          }))
      : [],
  }
}

export function normalizeMailThread(raw: unknown, fallbackFolder: MailFolder = 'inbox'): MailThread | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = asString(r.id ?? r.thread_id)
  if (!id) return null

  const rawFolder = asString(r.folder ?? r.mailbox, fallbackFolder).toLowerCase()
  const folder: MailFolder =
    rawFolder === 'drafts' || rawFolder === 'sent' || rawFolder === 'archive' || rawFolder === 'spam'
      ? rawFolder
      : 'inbox'

  const rawMsgs = Array.isArray(r.messages) ? r.messages : []
  const messages = rawMsgs
    .map((m, i) => normalizeMailMessage(m, id, i))
    .filter((m): m is MailMessage => Boolean(m))
    .sort((a, b) => a.created_at - b.created_at)

  const participants = normalizeStringList(r.participants ?? r.from ?? r.senders)
  return {
    id,
    folder,
    subject: asString(r.subject, '(No subject)'),
    participants: participants.length > 0 ? participants : messages.map((m) => m.from_name || m.from),
    snippet: asString(r.snippet ?? r.preview ?? messages[messages.length - 1]?.text_body, ''),
    unread: Boolean(r.unread ?? (typeof r.unread_count === 'number' && r.unread_count > 0)),
    updated_at: toUnixMs(r.updated_at ?? r.updatedAt ?? r.last_message_at ?? messages[messages.length - 1]?.created_at),
    message_count: asNumber(r.message_count ?? r.count) ?? Math.max(1, messages.length),
    account_address: asNullableString(r.account_address ?? r.account),
    agent_address: asNullableString(r.agent_address ?? r.agentAddress),
    pending_approval_id: asNullableString(r.pending_approval_id ?? r.approval_id),
    labels: normalizeStringList(r.labels),
    messages: messages.length > 0 ? messages : undefined,
  }
}

export async function fetchMailAccounts(ctx: RequestContext = {}): Promise<{ accounts: MailAccount[]; unavailable: boolean }> {
  try {
    const { data } = await requestJson<Record<string, unknown>>('/v1/mail/accounts', { method: 'GET' }, ctx)
    const list = Array.isArray(data) ? data : Array.isArray(data.accounts) ? data.accounts : Array.isArray(data.items) ? data.items : []
    const accounts: MailAccount[] = list
      .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
      .map((a, i) => ({
        id: asString(a.id, `acc-${i}`),
        address: asString(a.address ?? a.email, ''),
        display_name: asNullableString(a.display_name ?? a.name),
        provider: asString(a.provider, 'hanzo'),
        status: (asString(a.status, 'connected') as MailAccount['status']),
      }))
      .filter((a) => Boolean(a.address))
    return { accounts, unavailable: false }
  } catch (error) {
    if (isEndpointUnavailable(error)) return { accounts: [], unavailable: true }
    throw error
  }
}

export async function fetchAgentAddresses(
  ctx: RequestContext = {},
): Promise<{ addresses: AgentMailboxAddress[]; unavailable: boolean }> {
  try {
    const { data } = await requestJson<Record<string, unknown>>('/v1/mail/agent-addresses', { method: 'GET' }, ctx)
    const list = Array.isArray(data)
      ? data
      : Array.isArray(data.addresses)
        ? data.addresses
        : Array.isArray(data.items)
          ? data.items
          : []
    const addresses: AgentMailboxAddress[] = list
      .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
      .map((a, i) => {
        const rawAddr = asString(a.address ?? a.email, '')
        const handle = normalizeAgentHandle(asString(a.handle ?? a.local_part, rawAddr))
        const preset = AGENT_MAILBOX_PRESETS.find((p) => p.handle === handle)
        const autonomy = (asString(a.autonomy_policy ?? a.autonomy, preset?.defaultAutonomy ?? 'approve_external') as AgentAutonomyPolicy)
        return {
          id: asString(a.id, handle || `agent-${i}`),
          handle,
          address: rawAddr || `${handle}@`,
          display_name: asString(a.display_name ?? a.name, preset?.name ?? handle),
          autonomy_policy: autonomy,
          approval_policy: asString(a.approval_policy ?? a.policy, preset?.defaultApprovalPolicy ?? formatAutonomyBadge(autonomy)),
          agent_ref: asString(a.agent_ref ?? a.agentRef, handle || 'assistant'),
          active: a.active !== false,
          unread_count: asNumber(a.unread_count ?? a.unread) ?? 0,
        }
      })
      .filter((a) => Boolean(a.handle || a.address))
    return { addresses, unavailable: false }
  } catch (error) {
    if (isEndpointUnavailable(error)) return { addresses: [], unavailable: true }
    throw error
  }
}

export async function createAgentAddress(
  input: Parameters<typeof buildCreateAgentAddressPayload>[0],
  opts: { idempotencyKey?: string } = {},
  ctx: RequestContext = {},
): Promise<AgentMailboxAddress> {
  const payload = buildCreateAgentAddressPayload(input)
  const idempotencyKey = opts.idempotencyKey ?? createIdempotencyKey()
  const { data } = await requestJson<Record<string, unknown>>(
    '/v1/mail/agent-addresses',
    {
      method: 'POST',
      idempotencyKey,
      body: payload,
    },
    ctx,
  )
  return {
    id: asString(data.id, payload.handle),
    handle: normalizeAgentHandle(asString(data.handle, payload.handle)),
    address: asString(data.address, payload.address),
    display_name: asString(data.display_name, payload.display_name),
    autonomy_policy: (asString(data.autonomy_policy, payload.autonomy_policy) as AgentAutonomyPolicy),
    approval_policy: asString(data.approval_policy, payload.approval_policy),
    agent_ref: asString(data.agent_ref, payload.agent_ref),
    active: data.active !== false,
    unread_count: 0,
  }
}

export async function fetchMailThreads(
  opts: { folder?: MailFolder; account?: string | null; agentAddress?: string | null; query?: string } = {},
  ctx: RequestContext = {},
): Promise<{ threads: MailThread[]; unavailable: boolean }> {
  const params = new URLSearchParams()
  const folder = opts.folder ?? 'inbox'
  params.set('mailbox', folder)
  if (opts.account) params.set('account', opts.account)
  if (opts.agentAddress) params.set('agent_address', opts.agentAddress)
  if (opts.query?.trim()) params.set('q', opts.query.trim())

  try {
    const { data } = await requestJson<Record<string, unknown>>(`/v1/mail/threads?${params.toString()}`, { method: 'GET' }, ctx)
    const rawList = Array.isArray(data) ? data : Array.isArray(data.threads) ? data.threads : Array.isArray(data.items) ? data.items : []
    const threads = rawList
      .map((item) => normalizeMailThread(item, folder))
      .filter((t): t is MailThread => Boolean(t))
      .sort((a, b) => b.updated_at - a.updated_at)
    return { threads, unavailable: false }
  } catch (error) {
    if (isEndpointUnavailable(error)) return { threads: [], unavailable: true }
    throw error
  }
}

export async function fetchMailThread(
  threadId: string,
  ctx: RequestContext = {},
): Promise<MailThread | null> {
  const { data } = await requestJson<Record<string, unknown>>(
    `/v1/mail/threads/${encodeURIComponent(threadId)}`,
    { method: 'GET' },
    ctx,
  )
  const source = (data.thread && typeof data.thread === 'object' ? data.thread : data) as Record<string, unknown>
  return normalizeMailThread(source)
}

export async function saveMailDraft(
  draft: MailDraftPayload,
  opts: { idempotencyKey?: string } = {},
  ctx: RequestContext = {},
): Promise<MailDraftRecord> {
  const idempotencyKey = opts.idempotencyKey ?? createIdempotencyKey()
  const { data } = await requestJson<Record<string, unknown>>(
    '/v1/mail/drafts',
    {
      method: 'POST',
      idempotencyKey,
      body: {
        ...(draft.id ? { id: draft.id } : null),
        ...(draft.from_address ? { from_address: draft.from_address } : null),
        to: draft.to,
        ...(draft.cc?.length ? { cc: draft.cc } : null),
        ...(draft.bcc?.length ? { bcc: draft.bcc } : null),
        subject: draft.subject,
        body: draft.body,
        text_body: draft.body,
        ...(draft.thread_id ? { thread_id: draft.thread_id } : null),
        ...(draft.in_reply_to ? { in_reply_to: draft.in_reply_to } : null),
      },
    },
    ctx,
  )
  return {
    id: asString(data.id ?? data.draft_id, draft.id ?? idempotencyKey),
    to: normalizeStringList(data.to ?? draft.to),
    cc: normalizeStringList(data.cc ?? draft.cc),
    bcc: normalizeStringList(data.bcc ?? draft.bcc),
    subject: asString(data.subject, draft.subject),
    body: asString(data.body ?? data.text_body, draft.body),
    from_address: asNullableString(data.from_address ?? draft.from_address),
    updated_at: asString(data.updated_at ?? data.updatedAt, new Date().toISOString()),
  }
}

export async function sendMailDraft(
  draftId: string,
  opts: { idempotencyKey?: string } = {},
  ctx: RequestContext = {},
): Promise<MailSendResult> {
  const idempotencyKey = opts.idempotencyKey ?? createIdempotencyKey()
  const { status, data } = await requestJson<Record<string, unknown>>(
    `/v1/mail/drafts/${encodeURIComponent(draftId)}/send`,
    {
      method: 'POST',
      idempotencyKey,
      body: {},
    },
    ctx,
  )

  const pending = status === 202 || asString(data.status, '').toLowerCase() === 'pending_approval'
  if (pending) {
    return {
      status: 'pending_approval',
      httpStatus: 202,
      approval_id: asString(data.approval_id ?? data.approvalId ?? data.id, draftId),
      kai_decision_id: asNullableString(data.kai_decision_id ?? data.kaiDecisionId),
      message: asString(
        data.message,
        'Queued for approval under your outbound mail policy. Approve or edit it in Inbox.',
      ),
      idempotency_key: idempotencyKey,
    }
  }

  return {
    status: 'sent',
    httpStatus: status,
    message_id: asString(data.message_id ?? data.id, draftId),
    thread_id: asNullableString(data.thread_id ?? data.threadId),
    idempotency_key: idempotencyKey,
  }
}
