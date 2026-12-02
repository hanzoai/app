import { beforeEach, describe, expect, test, vi } from 'vitest'

const sessionState = vi.hoisted(() => ({
  token: 'tok_test' as string | null,
  org: 'acme' as string | null,
}))

vi.mock('../lib/session', () => ({
  bearer: () => sessionState.token,
  org: () => sessionState.org,
  ORG: 'hanzo:org',
}))

const { CYBER_TABS, CYBER_TAB_LABELS, cyberPath, parseCyberTab, severityOrder } = await import('./types')
const { cyberApi, cyberHeaders } = await import('./api')

describe('cyber routes, headers, and helpers', () => {
  beforeEach(() => {
    sessionState.token = 'tok_test'
    sessionState.org = 'acme'
  })

  test('parses /cyber and every subtab cleanly including chat', () => {
    expect(parseCyberTab('/cyber')).toBe('overview')
    expect(parseCyberTab('/cyber/')).toBe('overview')
    expect(CYBER_TABS).toContain('chat')
    for (const tab of CYBER_TABS) {
      expect(parseCyberTab(cyberPath(tab))).toBe(tab)
    }
    expect(parseCyberTab('/cyber/chat')).toBe('chat')
    expect(parseCyberTab('/cyber', '?tab=approvals')).toBe('approvals')
    expect(parseCyberTab('/cyber/unknown')).toBe('overview')
  })

  test('uses Approvals (never Kai Approvals) and Chat / Sandbox tab labels', () => {
    expect(CYBER_TAB_LABELS.approvals).toBe('Approvals')
    expect(CYBER_TAB_LABELS.chat).toBe('Chat / Sandbox')
    for (const label of Object.values(CYBER_TAB_LABELS)) {
      expect(label.toLowerCase()).not.toContain('kai')
    }
  })

  test('sends active IAM Bearer token and X-Org-Id without hardcoding hanzo', () => {
    const h = cyberHeaders(true)
    expect(h.Authorization).toBe('Bearer tok_test')
    expect(h['X-Org-Id']).toBe('acme')
    expect(h['Content-Type']).toBe('application/json')

    sessionState.org = null
    const noOrg = cyberHeaders(false)
    expect(noOrg.Authorization).toBe('Bearer tok_test')
    expect(noOrg['X-Org-Id']).toBeUndefined()
    expect(noOrg['Content-Type']).toBeUndefined()
  })

  test('exposes sandbox & chat endpoints and removes seedDemo completely', () => {
    expect(typeof cyberApi.launchSandbox).toBe('function')
    expect(typeof cyberApi.listMessages).toBe('function')
    expect(typeof cyberApi.chat).toBe('function')
    expect('seedDemo' in cyberApi).toBe(false)
  })

  test('orders severities monotonically from critical to info', () => {
    expect(severityOrder('critical')).toBeGreaterThan(severityOrder('high'))
    expect(severityOrder('high')).toBeGreaterThan(severityOrder('medium'))
    expect(severityOrder('medium')).toBeGreaterThan(severityOrder('low'))
    expect(severityOrder('low')).toBeGreaterThan(severityOrder('info'))
  })
})
