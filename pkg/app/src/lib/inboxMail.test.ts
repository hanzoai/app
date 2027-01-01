import { describe, expect, test, vi } from 'vitest'
import {
  AGENT_MAILBOX_PRESETS,
  acknowledgeAutoInboxItem,
  applyApprovalDecision,
  applyApprovalRevision,
  buildCreateAgentAddressPayload,
  computeInboxCounts,
  createAgentAddress,
  createIdempotencyKey,
  decideApproval,
  extractSafeMailBody,
  fetchAgentAddresses,
  fetchInboxCounts,
  fetchInboxItems,
  fetchMailThreads,
  filterInboxItems,
  formatAgentPreset,
  formatAutonomyBadge,
  formatExpiryCountdown,
  formatMicroUsd,
  INBOX_FILTERS,
  isValidIdempotencyKey,
  MAIL_FOLDERS,
  mapMailThreadsToInboxItems,
  mapTransportConversationsToInboxItems,
  normalizeInboxItem,
  parseCommandBarInput,
  runAgentDelegation,
  sanitizeMailHtml,
  saveMailDraft,
  sendMailDraft,
  submitApprovalRevision,
  type InboxItem,
} from './inboxMail'

function mockFetch(response: { status?: number; body?: unknown }) {
  const fn = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
    const status = response.status ?? 200
    const text = response.body === undefined ? '' : JSON.stringify(response.body)
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => text,
    } as Response
  })
  return fn
}

describe('idempotency keys (HIP-1430 / HIP-1452)', () => {
  test('generates unique valid RFC 4122 v4 UUIDs', () => {
    const a = createIdempotencyKey()
    const b = createIdempotencyKey()
    expect(isValidIdempotencyKey(a)).toBe(true)
    expect(isValidIdempotencyKey(b)).toBe(true)
    expect(a).not.toBe(b)
    expect(isValidIdempotencyKey('not-a-uuid')).toBe(false)
    expect(isValidIdempotencyKey('')).toBe(false)
  })

  test('falls back cleanly to RFC 4122 v4 UUID when crypto.randomUUID is unavailable', () => {
    const originalCrypto = globalThis.crypto
    vi.stubGlobal('crypto', {
      getRandomValues: (arr: Uint8Array) => {
        for (let i = 0; i < arr.length; i += 1) arr[i] = (i * 17 + 3) & 0xff
        return arr
      },
    })
    try {
      const key = createIdempotencyKey()
      expect(isValidIdempotencyKey(key)).toBe(true)
    } finally {
      vi.stubGlobal('crypto', originalCrypto)
    }
  })
})

describe('HIP-1452 approval state transitions and evidence formatting', () => {
  const futureExpiry = Date.now() + 10 * 60 * 1000
  const baseApprovalItem: InboxItem = {
    id: 'item-1',
    kind: 'approval',
    source: 'mail',
    title: 'Send outbound reply to customer',
    sender: 'sales@acme.com',
    preview: 'Proposed outbound quote reply',
    unread: true,
    priority: true,
    status: 'waiting_approval',
    updated_at: Date.now(),
    approval: {
      id: 'appr-1',
      kai_decision_id: 'kai_dec_01abc',
      risk_level: 'high',
      estimated_cost_micro_usd: 125_000,
      expires_at: futureExpiry,
      policy_name: 'outbound-mail-gate',
      policy_version: 3,
      params_digest: 'sha256:9f86d081884c7d659a2feaa0c55ad015',
      scope: 'mail.send.external',
      action_summary: 'Send email via sales@acme.com',
      proposed_payload: { to: ['buyer@example.com'], subject: 'Quote' },
      status: 'waiting_approval',
    },
    messages: [],
  }

  test('formats micro-USD costs cleanly across scales', () => {
    expect(formatMicroUsd(0)).toBe('$0.00')
    expect(formatMicroUsd(null)).toBe('$0.00')
    expect(formatMicroUsd(400)).toBe('$0.0004')
    expect(formatMicroUsd(12_500)).toBe('$0.013')
    expect(formatMicroUsd(125_000)).toBe('$0.13')
    expect(formatMicroUsd(2_500_000)).toBe('$2.50')
  })

  test('computes expiry countdown states (active, urgent, expired, none)', () => {
    const now = 1_700_000_000_000
    expect(formatExpiryCountdown(null, now)).toEqual({
      label: 'No expiry',
      expired: false,
      urgent: false,
      remainingMs: null,
    })
    expect(formatExpiryCountdown(now - 1000, now)).toMatchObject({
      label: 'Expired',
      expired: true,
      urgent: false,
      remainingMs: 0,
    })
    expect(formatExpiryCountdown(now + 95_000, now)).toMatchObject({
      label: 'Expires in 1m 35s',
      expired: false,
      urgent: true,
    })
    expect(formatExpiryCountdown(now + 2 * 3600 * 1000 + 15 * 60 * 1000, now)).toMatchObject({
      label: 'Expires in 2h 15m',
      expired: false,
      urgent: false,
    })
  })

  test('transitions waiting_approval -> approved and prevents double-approval on retry', () => {
    const key1 = createIdempotencyKey()
    const first = applyApprovalDecision([baseApprovalItem], 'appr-1', {
      approval_id: 'appr-1',
      status: 'approved',
      decision_id: 'dec-1',
      decided_at: '2026-12-11T00:00:00Z',
      idempotency_key: key1,
      policy_version: 3,
      params_digest: 'sha256:9f86d081884c7d659a2feaa0c55ad015',
    })
    expect(first.applied).toBe(true)
    expect(first.items[0]?.status).toBe('approved')
    expect(first.items[0]?.unread).toBe(false)
    expect(first.items[0]?.approval?.status).toBe('approved')
    expect(first.items[0]?.approval?.idempotency_key).toBe(key1)

    // Retry against already-approved item must be rejected cleanly without mutating receipt.
    const second = applyApprovalDecision(first.items, 'appr-1', {
      approval_id: 'appr-1',
      status: 'denied',
      decision_id: 'dec-2',
      decided_at: '2026-12-11T00:01:00Z',
      idempotency_key: createIdempotencyKey(),
      policy_version: 3,
      params_digest: 'sha256:9f86d081884c7d659a2feaa0c55ad015',
    })
    expect(second.applied).toBe(false)
    expect(second.reason).toContain('already approved')
    expect(second.items[0]?.approval?.decision_id).toBe('dec-1')
  })

  test('supersedes original approval and queues a fresh waiting_approval revision when edited', () => {
    const revKey = createIdempotencyKey()
    const revised = applyApprovalRevision([baseApprovalItem], 'appr-1', {
      revision_id: 'appr-1-rev2',
      supersedes_id: 'appr-1',
      status: 'waiting_approval',
      policy_version: 4,
      params_digest: 'sha256:newdigest000000000000000000000',
      proposed_payload: { to: ['buyer@example.com'], subject: 'Revised Quote' },
      created_at: '2026-12-11T00:02:00Z',
      idempotency_key: revKey,
    })
    expect(revised.applied).toBe(true)
    expect(revised.items).toHaveLength(2)
    expect(revised.items[0]?.id).toBe('appr-1-rev2')
    expect(revised.items[0]?.status).toBe('waiting_approval')
    expect(revised.items[0]?.approval?.supersedes_id).toBe('appr-1')
    expect(revised.items[1]?.status).toBe('superseded')
    expect(revised.items[1]?.approval?.superseded_by_id).toBe('appr-1-rev2')

    // Original superseded item can no longer be approved.
    const attemptOld = applyApprovalDecision(revised.items, 'appr-1', {
      approval_id: 'appr-1',
      status: 'approved',
      decision_id: 'dec-stale',
      decided_at: '2026-12-11T00:03:00Z',
      idempotency_key: createIdempotencyKey(),
      policy_version: 3,
      params_digest: 'sha256:9f86d081884c7d659a2feaa0c55ad015',
    })
    expect(attemptOld.applied).toBe(false)
    expect(attemptOld.reason).toContain('superseded')
  })

  test('blocks approval transition once expiry timestamp has passed', () => {
    const expiredAt = 1_700_000_000_000
    const item: InboxItem = {
      ...baseApprovalItem,
      approval: { ...baseApprovalItem.approval!, expires_at: expiredAt - 5000 },
    }
    const res = applyApprovalDecision(
      [item],
      'appr-1',
      {
        approval_id: 'appr-1',
        status: 'approved',
        decision_id: 'dec-late',
        decided_at: '2026-12-11T00:00:00Z',
        idempotency_key: createIdempotencyKey(),
        policy_version: 3,
        params_digest: 'sha256:9f86d081884c7d659a2feaa0c55ad015',
      },
      expiredAt,
    )
    expect(res.applied).toBe(false)
    expect(res.reason).toContain('expired')
    expect(res.items[0]?.status).toBe('expired')
    expect(res.items[0]?.approval?.status).toBe('expired')
  })
})

describe('Unified Inbox filtering, counts, fallback mapping, and command bar parsing', () => {
  test('exposes all 7 canonical filter tabs in order', () => {
    expect(INBOX_FILTERS.map((f) => f.id)).toEqual([
      'all',
      'priority',
      'unread',
      'mail',
      'approvals',
      'agents',
      'team',
    ])
  })

  test('computes counts and filters items accurately', () => {
    const items = [
      normalizeInboxItem({ id: 'm1', kind: 'mail', source: 'mail', title: 'Invoice', unread: true, priority: true }),
      normalizeInboxItem({ id: 'a1', kind: 'approval', status: 'waiting_approval', title: 'Approve send', kai_decision_id: 'kai_1' }),
      normalizeInboxItem({ id: 'ag1', kind: 'agent', agent_ref: 'research', title: 'Digest ready', unread: true }),
      normalizeInboxItem({ id: 't1', kind: 'team', source: 'team', title: 'Release notes' }),
    ].filter((x): x is InboxItem => Boolean(x))

    expect(computeInboxCounts(items)).toEqual({
      priority: 2,
      all: 4,
      unread: 2,
      mail: 1,
      approvals: 1,
      agents: 1,
      team: 1,
    })

    expect(filterInboxItems(items, 'approvals').map((i) => i.id)).toEqual(['a1'])
    expect(filterInboxItems(items, 'mail').map((i) => i.id)).toEqual(['m1'])
    expect(filterInboxItems(items, 'agents').map((i) => i.id)).toEqual(['ag1'])
    expect(filterInboxItems(items, 'team').map((i) => i.id)).toEqual(['t1'])
    expect(filterInboxItems(items, 'unread').map((i) => i.id)).toEqual(['m1', 'ag1'])
  })

  test('maps legacy /v1/social/transport/inbox conversations cleanly for fallback mode', () => {
    const mapped = mapTransportConversationsToInboxItems([
      {
        key: 'net:slack:C123',
        title: '@alice',
        transport: 'slack',
        lastAt: 1_700_000_000_000,
        preview: 'Checking in',
        arrival: {
          key: 'slack:C123',
          transport: 'slack',
          channelId: 'C123',
          messages: [{ id: 'msg-1', sender: 'alice', text: 'Checking in', createdAt: 1_700_000_000 }],
        },
      },
    ])
    expect(mapped).toHaveLength(1)
    expect(mapped[0]).toMatchObject({
      id: 'net:slack:C123',
      source: 'slack',
      channel_id: 'C123',
      transport_fallback: true,
    })
  })

  test('parses @agent delegation vs /ask vs direct reply in the command bar', () => {
    expect(parseCommandBarInput('@research summarize this thread')).toEqual({
      mode: 'delegate',
      agentRef: 'research',
      text: 'summarize this thread',
    })
    expect(parseCommandBarInput('/ask draft a polite decline')).toEqual({
      mode: 'delegate',
      agentRef: 'assistant',
      text: 'draft a polite decline',
    })
    expect(parseCommandBarInput('Thanks, looks good to me!')).toEqual({
      mode: 'reply',
      agentRef: 'assistant',
      text: 'Thanks, looks good to me!',
    })
  })
})

describe('Hanzo Mail agent presets and HTML sanitization (HIP-1430)', () => {
  test('includes all 6 canonical agent mailbox presets and formats them with domain and policy', () => {
    expect(MAIL_FOLDERS.map((f) => f.id)).toEqual(['inbox', 'drafts', 'sent', 'archive', 'spam'])
    expect(AGENT_MAILBOX_PRESETS.map((p) => p.handle)).toEqual([
      'research',
      'sales',
      'support',
      'engineering',
      'assistant',
      'finance',
    ])

    const research = AGENT_MAILBOX_PRESETS[0]!
    expect(formatAgentPreset(research)).toEqual({
      addressLabel: 'research@',
      autonomyBadge: 'Draft only',
      approvalSummary: 'Draft replies · Approval on external send',
    })
    expect(formatAgentPreset(research, 'hanzo.ai').addressLabel).toBe('research@hanzo.ai')
    expect(formatAutonomyBadge('manual')).toBe('Manual · Strict approval')
    expect(formatAutonomyBadge('approve_external')).toBe('Approve external')

    const payload = buildCreateAgentAddressPayload({
      handle: 'Finance@ignored.com',
      domain: 'acme.io',
      autonomy_policy: 'manual',
    })
    expect(payload).toMatchObject({
      handle: 'finance',
      address: 'finance@acme.io',
      display_name: 'Finance',
      autonomy_policy: 'manual',
      agent_ref: 'finance',
    })
  })

  test('sanitizes untrusted email HTML and strips scripts, iframes, handlers, javascript: links, and tracking pixels', () => {
    const hostile = [
      '<p onclick="alert(1)">Hello team</p>',
      '<script>fetch("https://evil.example/steal")</script>',
      '<iframe src="https://evil.example"></iframe>',
      '<a href="javascript:alert(2)">Click</a>',
      '<img src="https://track.example/pixel.gif" width="1" height="1" onerror="evil()" />',
    ].join('')

    const sanitized = sanitizeMailHtml(hostile)
    expect(sanitized).not.toMatch(/<script/i)
    expect(sanitized).not.toMatch(/<iframe/i)
    expect(sanitized).not.toMatch(/onclick|onerror/i)
    expect(sanitized).not.toMatch(/javascript:/i)
    expect(sanitized).not.toMatch(/pixel\.gif/i)

    const extracted = extractSafeMailBody({
      text_body: null,
      html_body: '<div>Hello &amp; welcome!<br/>On Mon, Alice wrote:<br/>&gt; Earlier message</div><script>evil()</script>',
    })
    expect(extracted.hadSanitizedHtml).toBe(true)
    expect(extracted.body).toBe('Hello & welcome!')
    expect(extracted.quoted).toContain('Earlier message')
    expect(extracted.body).not.toContain('evil()')
  })
})

describe('API client endpoints & HTTP 202 / 404 contracts', () => {
  test('fetchInboxItems and fetchInboxCounts degrade cleanly to fallback on 404', async () => {
    const fetch404 = mockFetch({ status: 404, body: { error: 'not found' } })
    const itemsRes = await fetchInboxItems({}, { baseUrl: 'https://api.test', token: 'tok', fetchImpl: fetch404 })
    expect(itemsRes.fallback).toBe(true)
    expect(itemsRes.items).toEqual([])

    const countsRes = await fetchInboxCounts({ baseUrl: 'https://api.test', token: 'tok', fetchImpl: fetch404 })
    expect(countsRes.fallback).toBe(true)
    expect(countsRes.counts).toBeNull()
  })

  test('decideApproval posts strictly to /v1/autopilot/inbox/{id}/approve and /deny with policy_version, params_digest, and UUID Idempotency-Key', async () => {
    const fetchApprove = mockFetch({
      status: 200,
      body: { approvalId: 'appr-42', decision: 'approved', decision_id: 'dec-99', decided_at: '2026-12-11T01:00:00Z' },
    })
    const key = createIdempotencyKey()
    const res = await decideApproval(
      'appr-42',
      {
        decision: 'approve',
        policy_version: 2,
        params_digest: 'sha256:abcdef123456',
        scope: 'factory.build.sandbox',
      },
      { idempotencyKey: key },
      { baseUrl: 'https://api.test', token: 'tok', orgId: 'acme', fetchImpl: fetchApprove },
    )
    expect(res.status).toBe('approved')
    expect(res.decision_id).toBe('dec-99')
    expect(res.idempotency_key).toBe(key)
    expect(res.policy_version).toBe(2)
    expect(res.params_digest).toBe('sha256:abcdef123456')

    const [url, init] = fetchApprove.mock.calls[0]!
    expect(url).toBe('https://api.test/v1/autopilot/inbox/appr-42/approve')
    expect(init?.method).toBe('POST')
    expect((init?.headers as Record<string, string>)['Idempotency-Key']).toBe(key)
    expect((init?.headers as Record<string, string>)['X-Org-Id']).toBe('acme')
    expect(JSON.parse(String(init?.body))).toEqual({
      policy_version: 2,
      params_digest: 'sha256:abcdef123456',
      paramsDigest: 'sha256:abcdef123456',
      scope: 'factory.build.sandbox',
    })

    const fetchDeny = mockFetch({
      status: 200,
      body: { approvalId: 'appr-42', decision: 'denied', decided_at: '2026-12-11T01:01:00Z' },
    })
    const denyKey = createIdempotencyKey()
    const denied = await decideApproval(
      'appr-42',
      {
        decision: 'deny',
        policy_version: 2,
        params_digest: 'sha256:abcdef123456',
        reason: 'Wrong target branch',
      },
      { idempotencyKey: denyKey },
      { baseUrl: 'https://api.test', token: 'tok', orgId: 'acme', fetchImpl: fetchDeny },
    )
    expect(denied.status).toBe('denied')
    expect(fetchDeny.mock.calls[0]?.[0]).toBe('https://api.test/v1/autopilot/inbox/appr-42/deny')
    expect(JSON.parse(String(fetchDeny.mock.calls[0]?.[1]?.body))).toMatchObject({
      policy_version: 2,
      params_digest: 'sha256:abcdef123456',
      note: 'Wrong target branch',
    })

    // Fail-closed: rejects missing policy_version, missing params_digest, or in-place edited_payload mutations.
    await expect(
      decideApproval(
        'appr-42',
        { decision: 'approve', policy_version: 0, params_digest: 'sha256:abc' },
        {},
        { baseUrl: 'https://api.test', token: 'tok', fetchImpl: fetchApprove },
      ),
    ).rejects.toThrow('policy_version')
    await expect(
      decideApproval(
        'appr-42',
        { decision: 'approve', policy_version: 2, params_digest: '   ' },
        {},
        { baseUrl: 'https://api.test', token: 'tok', fetchImpl: fetchApprove },
      ),
    ).rejects.toThrow('params_digest')
    await expect(
      decideApproval(
        'appr-42',
        {
          decision: 'approve',
          policy_version: 2,
          params_digest: 'sha256:abc',
          edited_payload: { subject: 'Mutated in place' },
        } as unknown as Parameters<typeof decideApproval>[1],
        {},
        { baseUrl: 'https://api.test', token: 'tok', fetchImpl: fetchApprove },
      ),
    ).rejects.toThrow('In-place edited approval is forbidden')
  })

  test('submitApprovalRevision creates a NEW policy-reviewed revision via POST /v1/autopilot/inbox (never approves in place)', async () => {
    const fetchRevise = mockFetch({
      status: 201,
      body: {
        card: {
          id: 'card_rev_2',
          type: 'decision',
          status: 'needs_you',
          policyVersion: 3,
          paramsDigest: 'sha256:revised999',
          createdAt: '2026-12-11T01:05:00Z',
        },
      },
    })
    const key = createIdempotencyKey()
    const rev = await submitApprovalRevision(
      {
        id: 'card_orig_1',
        action_summary: 'Send quarterly report',
        rationale: 'Requires external send approval',
        scope: 'mail.send.external',
        policy_version: 2,
        params_digest: 'sha256:orig111',
      },
      { to: ['board@acme.com'], subject: 'Q4 Report (Updated)' },
      { idempotencyKey: key },
      { baseUrl: 'https://api.test', token: 'tok', orgId: 'acme', fetchImpl: fetchRevise },
    )
    expect(rev).toMatchObject({
      revision_id: 'card_rev_2',
      supersedes_id: 'card_orig_1',
      status: 'waiting_approval',
      policy_version: 3,
      params_digest: 'sha256:revised999',
      idempotency_key: key,
    })
    const [url, init] = fetchRevise.mock.calls[0]!
    expect(url).toBe('https://api.test/v1/autopilot/inbox')
    expect(init?.method).toBe('POST')
    expect((init?.headers as Record<string, string>)['Idempotency-Key']).toBe(key)
    expect(JSON.parse(String(init?.body))).toMatchObject({
      type: 'decision',
      supersedes_id: 'card_orig_1',
      parent_approval_id: 'card_orig_1',
      prior_policy_version: 2,
      prior_params_digest: 'sha256:orig111',
      proposed_payload: { to: ['board@acme.com'], subject: 'Q4 Report (Updated)' },
      requires_fresh_review: true,
    })
  })

  test('acknowledgeAutoInboxItem, mapMailThreadsToInboxItems, and runAgentDelegation use canonical /v1 paths', async () => {
    const fetchAck = mockFetch({ status: 200, body: { ok: true } })
    const ack = await acknowledgeAutoInboxItem(
      'card_read_9',
      {},
      { baseUrl: 'https://api.test', token: 'tok', fetchImpl: fetchAck },
    )
    expect(ack.status).toBe('read')
    expect(isValidIdempotencyKey(ack.idempotency_key)).toBe(true)
    expect(fetchAck.mock.calls[0]?.[0]).toBe('https://api.test/v1/autopilot/inbox/card_read_9/read')

    const mappedMail = mapMailThreadsToInboxItems([
      {
        id: 'thr_1',
        folder: 'inbox',
        subject: 'Contract review',
        participants: ['legal@acme.com'],
        snippet: 'Please review the attached redlines',
        unread: true,
        updated_at: 1_700_000_000_000,
        message_count: 1,
      },
    ])
    expect(mappedMail[0]).toMatchObject({
      id: 'mail:thr_1',
      kind: 'mail',
      source: 'mail',
      thread_id: 'thr_1',
      unread: true,
    })

    const fetchAgent = mockFetch({ status: 200, body: { run_id: 'run-7', status: 'queued' } })
    const run = await runAgentDelegation(
      '@research',
      { prompt: 'Summarize thread', inbox_item_id: 'item-9' },
      {},
      { baseUrl: 'https://api.test', token: 'tok', fetchImpl: fetchAgent },
    )
    expect(run.agent_ref).toBe('research')
    expect(run.run_id).toBe('run-7')
    expect(fetchAgent.mock.calls[0]?.[0]).toBe('https://api.test/v1/agent/research/run')
  })

  test('saveMailDraft and sendMailDraft handle both 200 Sent and 202 Pending Approval with Idempotency-Key', async () => {
    const fetchDraft = mockFetch({ status: 200, body: { id: 'drf-1', to: ['a@b.com'], subject: 'Hi', body: 'Hello' } })
    const saved = await saveMailDraft(
      { to: ['a@b.com'], subject: 'Hi', body: 'Hello' },
      {},
      { baseUrl: 'https://api.test', token: 'tok', fetchImpl: fetchDraft },
    )
    expect(saved.id).toBe('drf-1')
    expect(fetchDraft.mock.calls[0]?.[0]).toBe('https://api.test/v1/notify/mail/drafts')

    const key202 = createIdempotencyKey()
    const fetch202 = mockFetch({
      status: 202,
      body: {
        status: 'pending_approval',
        approval_id: 'appr-mail-1',
        kai_decision_id: 'kai_mail_1',
        message: 'External mail requires approval',
      },
    })
    const pending = await sendMailDraft(
      'drf-1',
      { idempotencyKey: key202 },
      { baseUrl: 'https://api.test', token: 'tok', fetchImpl: fetch202 },
    )
    expect(pending).toEqual({
      status: 'pending_approval',
      httpStatus: 202,
      approval_id: 'appr-mail-1',
      kai_decision_id: 'kai_mail_1',
      message: 'External mail requires approval',
      idempotency_key: key202,
    })
    expect((fetch202.mock.calls[0]?.[1]?.headers as Record<string, string>)['Idempotency-Key']).toBe(key202)

    const fetch200 = mockFetch({ status: 200, body: { message_id: 'msg-100', thread_id: 'thr-1' } })
    const sent = await sendMailDraft('drf-1', {}, { baseUrl: 'https://api.test', token: 'tok', fetchImpl: fetch200 })
    expect(sent.status).toBe('sent')
    if (sent.status === 'sent') {
      expect(sent.message_id).toBe('msg-100')
      expect(isValidIdempotencyKey(sent.idempotency_key)).toBe(true)
    }
  })

  test('fetchAgentAddresses, createAgentAddress, and fetchMailThreads call canonical /v1/notify/mail endpoints', async () => {
    const fetchList = mockFetch({
      status: 200,
      body: { addresses: [{ id: 'ag-1', handle: 'sales', address: 'sales@acme.com', autonomy_policy: 'approve_external' }] },
    })
    const list = await fetchAgentAddresses({ baseUrl: 'https://api.test', token: 'tok', fetchImpl: fetchList })
    expect(list.unavailable).toBe(false)
    expect(list.addresses[0]).toMatchObject({ handle: 'sales', address: 'sales@acme.com', autonomy_policy: 'approve_external' })

    const fetchCreate = mockFetch({
      status: 201,
      body: { id: 'ag-2', handle: 'support', address: 'support@acme.com', autonomy_policy: 'draft_only' },
    })
    const created = await createAgentAddress(
      { handle: 'support', domain: 'acme.com', autonomy_policy: 'draft_only' },
      {},
      { baseUrl: 'https://api.test', token: 'tok', fetchImpl: fetchCreate },
    )
    expect(created.address).toBe('support@acme.com')
    expect(fetchCreate.mock.calls[0]?.[0]).toBe('https://api.test/v1/notify/mail/agent-addresses')

    const fetchThreads = mockFetch({
      status: 200,
      body: { threads: [{ id: 'thr-1', subject: 'Welcome', participants: ['a@b.com'], snippet: 'Hello', unread: true }] },
    })
    const threads = await fetchMailThreads(
      { folder: 'inbox', agentAddress: 'sales@acme.com' },
      { baseUrl: 'https://api.test', token: 'tok', fetchImpl: fetchThreads },
    )
    expect(threads.threads).toHaveLength(1)
    expect(String(fetchThreads.mock.calls[0]?.[0])).toContain('/v1/notify/mail/threads?mailbox=inbox&agent_address=sales%40acme.com')
  })
})
