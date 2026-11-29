// @vitest-environment happy-dom
// @vitest-environment-options {"url":"https://hanzo.ai/"}
// A production origin: on a developer's own machine every tier opens, which is not what is under test.
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const who = vi.hoisted(() => ({ user: { id: 'ada' } as { id: string } | null, token: true, admin: false }))
const orgs = vi.hoisted(() => [{ name: 'acme' }])
vi.mock('@hanzo/iam/react', () => ({ useIam: () => ({ user: who.user, accessToken: who.token ? 'tok' : null }), useOrganizations: () => ({ organizations: orgs }) }))
vi.mock('./api', () => ({ api: () => 'https://api.test' }))
vi.mock('./session', () => ({ scope: () => ({ Authorization: 'Bearer tok' }), superAdmin: () => who.admin }))

import { useTierAnswer } from './tiers'

type Answer = ReturnType<typeof useTierAnswer>
const seen: Answer[] = []
function Probe() {
  seen.push(useTierAnswer())
  return null
}

async function mount() {
  seen.length = 0
  const at = document.createElement('div')
  document.body.append(at)
  const root = createRoot(at)
  await act(async () => root.render(createElement(Probe)))
  return async () => {
    await act(async () => root.unmount())
    at.remove()
  }
}
const last = () => seen[seen.length - 1]
const settle = () => act(async () => new Promise((r) => setTimeout(r, 0)))

afterEach(() => {
  vi.unstubAllGlobals()
  who.user = { id: 'ada' }
  who.token = true
  who.admin = false
})

describe('the tier answer', () => {
  test('is pending while the flags are read, then the tiers they open', async () => {
    let answer: (v: unknown) => void = () => {}
    vi.stubGlobal('fetch', vi.fn(() => new Promise((r) => (answer = r))))
    const done = await mount()
    expect(last().answer).toBe('pending')
    expect([...last().tiers]).toEqual([])
    await act(async () => answer({ ok: true, status: 200, json: async () => ({ featureFlags: { 'tier.beta': true } }) }))
    await settle()
    expect(last().answer).toBe('answered')
    expect([...last().tiers]).toEqual(['beta'])
    await done()
  })

  test('a refused or unreachable flags read is failed, with no tier open', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({}) }))
    let done = await mount()
    await settle()
    expect(last()).toEqual({ tiers: new Set(), answer: 'failed' })
    await done()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network')))
    done = await mount()
    await settle()
    expect(last().answer).toBe('failed')
    await done()
  })

  test('signed out the answer is the empty set, and nothing is asked', async () => {
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    who.user = null
    who.token = false
    const done = await mount()
    await settle()
    expect(last()).toEqual({ tiers: new Set(), answer: 'answered' })
    expect(fetcher).not.toHaveBeenCalled()
    await done()
  })

  test('signed in with the profile not yet read (IAM holds the token before userinfo answers), the answer is pending, not the stranger’s', async () => {
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    who.user = null
    const done = await mount()
    await settle()
    expect(last()).toEqual({ tiers: new Set(), answer: 'pending' })
    expect(fetcher).not.toHaveBeenCalled()
    await done()
  })

  test('a SuperAdmin has every tier without asking', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    who.admin = true
    const done = await mount()
    await settle()
    expect(last().answer).toBe('answered')
    expect([...last().tiers]).toEqual(['alpha', 'beta'])
    await done()
  })
})
