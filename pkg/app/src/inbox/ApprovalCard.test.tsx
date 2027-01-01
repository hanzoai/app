// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { isValidIdempotencyKey, type ApprovalEvidence } from '../lib/inboxMail'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { draw, textarea } = vi.hoisted(() => {
  const draw = ({
    children,
    onClick,
    disabled,
    'data-slot': slot,
    'data-approval-id': approvalId,
    'data-approval-status': status,
    'data-policy-version': policyVersion,
    'data-params-digest': paramsDigest,
    'aria-label': label,
    role,
    render,
  }: {
    children?: ReactNode
    onClick?: () => void
    disabled?: boolean
    'data-slot'?: string
    'data-approval-id'?: string
    'data-approval-status'?: string
    'data-policy-version'?: number
    'data-params-digest'?: string
    'aria-label'?: string
    role?: string
    render?: unknown
  }) => {
    const isButton = render === 'button' || Boolean(onClick)
    return createElement(
      isButton ? 'button' : 'div',
      {
        type: isButton ? 'button' : undefined,
        onClick,
        disabled,
        role,
        'data-slot': slot,
        'data-approval-id': approvalId,
        'data-approval-status': status,
        'data-policy-version': policyVersion,
        'data-params-digest': paramsDigest,
        'aria-label': label,
      },
      children,
    )
  }

  const textarea = ({
    value,
    onChangeText,
    'aria-label': label,
  }: {
    value?: string
    onChangeText?: (next: string) => void
    'aria-label'?: string
  }) =>
    createElement('textarea', {
      'aria-label': label,
      value: value ?? '',
      onChange: (e: { target: { value: string } }) => onChangeText?.(e.target.value),
    })

  return { draw, textarea }
})

vi.mock('@hanzo/i18n/react', () => ({
  useI18n: () => ({
    t: (s: string, a?: Record<string, unknown>) =>
      s.replace(/\{(\w+)\}/g, (all, k) => (a && k in a ? String(a[k]) : all)),
    locale: 'en-US',
    dir: 'ltr',
  }),
}))
vi.mock('@hanzo/ui', () => ({
  Box: draw,
  Separator: () => createElement('hr'),
  Text: draw,
  Textarea: textarea,
  XStack: draw,
  YStack: draw,
}))

const { ApprovalCard } = await import('./ApprovalCard')

function baseApproval(overrides: Partial<ApprovalEvidence> = {}): ApprovalEvidence {
  return {
    id: 'card_approval_1',
    kai_decision_id: 'kai_dec_99',
    risk_level: 'high',
    estimated_cost_micro_usd: 250_000,
    expires_at: Date.now() + 15 * 60 * 1000,
    policy_name: 'sandbox-factory-gate',
    policy_version: 5,
    params_digest: 'sha256:4a7d1ed414474e4033ac29ccb8653d9b',
    scope: 'factory.build.sandbox',
    action_summary: 'Dispatch sandbox Factory build for commit abc123',
    rationale: 'Requires human sign-off before sandbox build execution.',
    proposed_payload: { repo: 'hanzoai/app', sha: 'abc123', image: 'sandbox/app:abc123' },
    status: 'waiting_approval',
    ...overrides,
  }
}

describe('ApprovalCard — authoritative /v1/autopilot/inbox binding & Edit-creates-new-revision', () => {
  let host: HTMLDivElement

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
  })

  afterEach(() => {
    host.remove()
  })

  test('wires Approve strictly to POST /v1/autopilot/inbox/:id/approve with policy_version, params_digest, and UUID Idempotency-Key', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          approvalId: 'card_approval_1',
          decision: 'approved',
          decidedAt: '2026-12-11T02:00:00Z',
        }),
    }) as Response)
    const onDecided = vi.fn()
    const root = createRoot(host)

    act(() => {
      root.render(
        createElement(ApprovalCard, {
          approval: baseApproval(),
          onDecided,
          requestContext: { baseUrl: 'https://api.test', token: 'tok', orgId: 'hanzo', fetchImpl: fetchMock },
        }),
      )
    })

    expect(host.textContent).toContain('v5')
    expect(host.textContent).toContain('sha256:4a7d1ed4144')

    const approveBtn = host.querySelector('[data-slot="approval-approve"]') as HTMLButtonElement
    expect(approveBtn.disabled).toBe(false)

    await act(async () => {
      approveBtn.click()
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.test/v1/autopilot/inbox/card_approval_1/approve')
    expect(init.method).toBe('POST')
    const headers = init.headers as Record<string, string>
    expect(isValidIdempotencyKey(headers['Idempotency-Key']!)).toBe(true)
    expect(JSON.parse(String(init.body))).toEqual({
      policy_version: 5,
      params_digest: 'sha256:4a7d1ed414474e4033ac29ccb8653d9b',
      paramsDigest: 'sha256:4a7d1ed414474e4033ac29ccb8653d9b',
      scope: 'factory.build.sandbox',
    })
    expect(onDecided).toHaveBeenCalledWith(
      expect.objectContaining({
        approval_id: 'card_approval_1',
        status: 'approved',
        policy_version: 5,
        params_digest: 'sha256:4a7d1ed414474e4033ac29ccb8653d9b',
      }),
    )

    act(() => root.unmount())
  })

  test('Edit & Resubmit creates a NEW policy-reviewed revision via POST /v1/autopilot/inbox and NEVER approves mutated payload in place', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 201,
      text: async () =>
        JSON.stringify({
          card: {
            id: 'card_approval_1_rev2',
            type: 'decision',
            status: 'needs_you',
            policyVersion: 6,
            paramsDigest: 'sha256:newdigest999',
            createdAt: '2026-12-11T02:05:00Z',
          },
        }),
    }) as Response)
    const onDecided = vi.fn()
    const onRevised = vi.fn()
    const root = createRoot(host)

    act(() => {
      root.render(
        createElement(ApprovalCard, {
          approval: baseApproval(),
          onDecided,
          onRevised,
          requestContext: { baseUrl: 'https://api.test', token: 'tok', orgId: 'hanzo', fetchImpl: fetchMock },
        }),
      )
    })

    // Never renders an insecure "Edit & Approve" or "Save & Approve" action.
    expect(host.textContent).not.toContain('Edit & Approve')
    expect(host.textContent).toContain('Edit & Resubmit')

    const editBtn = host.querySelector('[data-slot="approval-revise"]') as HTMLButtonElement
    act(() => editBtn.click())

    const submitRevBtn = host.querySelector('[data-slot="approval-submit-revision"]') as HTMLButtonElement
    // Disabled until payload is actually modified.
    expect(submitRevBtn.disabled).toBe(true)

    const editor = host.querySelector('textarea') as HTMLTextAreaElement
    act(() => {
      const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
      nativeValueSetter.call(editor, JSON.stringify({ repo: 'hanzoai/app', sha: 'def456', image: 'sandbox/app:def456' }))
      editor.dispatchEvent(new Event('input', { bubbles: true }))
      editor.dispatchEvent(new Event('change', { bubbles: true }))
    })

    expect(submitRevBtn.disabled).toBe(false)

    await act(async () => {
      submitRevBtn.click()
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.test/v1/autopilot/inbox')
    expect(url).not.toContain('/approve')
    expect(init.method).toBe('POST')
    const headers = init.headers as Record<string, string>
    expect(isValidIdempotencyKey(headers['Idempotency-Key']!)).toBe(true)
    expect(JSON.parse(String(init.body))).toMatchObject({
      type: 'decision',
      supersedes_id: 'card_approval_1',
      parent_approval_id: 'card_approval_1',
      prior_policy_version: 5,
      prior_params_digest: 'sha256:4a7d1ed414474e4033ac29ccb8653d9b',
      proposed_payload: { repo: 'hanzoai/app', sha: 'def456', image: 'sandbox/app:def456' },
      requires_fresh_review: true,
    })

    expect(onDecided).not.toHaveBeenCalled()
    expect(onRevised).toHaveBeenCalledWith(
      expect.objectContaining({
        revision_id: 'card_approval_1_rev2',
        supersedes_id: 'card_approval_1',
        status: 'waiting_approval',
        policy_version: 6,
        params_digest: 'sha256:newdigest999',
      }),
    )

    act(() => root.unmount())
  })

  test('disables Approve and Deny when reviewed policy_version or params_digest is missing', () => {
    const root = createRoot(host)
    act(() => {
      root.render(
        createElement(ApprovalCard, {
          approval: baseApproval({ policy_version: null, params_digest: null }),
          onDecided: vi.fn(),
        }),
      )
    })

    const approveBtn = host.querySelector('[data-slot="approval-approve"]') as HTMLButtonElement
    const denyBtn = host.querySelector('[data-slot="approval-deny"]') as HTMLButtonElement
    expect(approveBtn.disabled).toBe(true)
    expect(denyBtn.disabled).toBe(true)
    expect(host.querySelector('[data-slot="approval-binding-warning"]')).not.toBeNull()

    act(() => root.unmount())
  })
})
