// @vitest-environment happy-dom
// @vitest-environment-options {"url":"https://hanzo.ai/beta"}
// Real-kit GUI test for the 99-app Interactive /beta Progressive Unlock Game.
import { createElement } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { mount, tap, type Mounted } from '../vitest.real'
import { BetasPane, resetBetasCache } from './Betas'

const state = vi.hoisted(() => ({ token: 'gui-t1' }))

vi.mock('@hanzo/iam/react', () => ({ useIam: () => ({ accessToken: state.token }) }))
vi.mock('./lib/api', () => ({ api: () => 'https://api.test' }))
vi.mock('./lib/session', () => ({
  bearer: () => state.token,
  scope: () => ({ Authorization: `Bearer ${state.token}` }),
  superAdmin: () => false,
  home: () => null,
  org: () => null,
  orgs: () => [],
  named: () => null,
}))

type FetchCall = { method: string; path: string; body?: unknown }

function stubCloud(
  betaPayload: Record<string, unknown>,
  options: {
    flags?: Record<string, boolean>
    apply?: () => Record<string, unknown>
    unlock?: (body: { appIds: string[] }) => Record<string, unknown>
    complete?: (body: { appId: string; completed?: boolean }) => Record<string, unknown>
  } = {},
) {
  const calls: FetchCall[] = []
  const fn = vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const method = (init?.method ?? 'GET').toUpperCase()
    const path = new URL(url).pathname
    const body = init?.body ? JSON.parse(init.body) : undefined
    calls.push({ method, path, body })
    if (path === '/v1/flag/platform') return { ok: true, status: 200, json: async () => ({ flags: options.flags ?? {} }) }
    if (path === '/v1/flag/optin') return { ok: true, status: 200, json: async () => ({ on: false, blocked: false, public: [] }) }
    if (path === '/v1/marketing/beta' && method === 'GET') return { ok: true, status: 200, json: async () => betaPayload }
    if (path === '/v1/marketing/beta/apply' && method === 'POST') {
      return { ok: true, status: 200, json: async () => (options.apply ? options.apply() : { status: 'pending', queuePosition: 17 }) }
    }
    if (path === '/v1/marketing/beta/unlock' && method === 'POST') {
      const json = options.unlock ? options.unlock(body) : { status: 'admitted', unlocked: body.appIds, availableSlots: 0 }
      return { ok: true, status: 200, json: async () => json }
    }
    if (path === '/v1/marketing/beta/complete' && method === 'POST') {
      const json = options.complete ? options.complete(body) : { completed: body.completed ? [body.appId] : [] }
      return { ok: true, status: 200, json: async () => json }
    }
    return { ok: true, status: 200, json: async () => ({}) }
  })
  vi.stubGlobal('fetch', fn)
  return calls
}

let at: Mounted | null = null

afterEach(async () => {
  if (at) {
    await at.done()
    at = null
  }
  resetBetasCache()
  vi.unstubAllGlobals()
})

const slot = (name: string) => document.querySelector(`[data-slot="${name}"]`) as HTMLElement | null

describe('BetasPane real-kit GUI flows', () => {
  test('renders all 99 apps with honest Live/Beta badges, filters by suite, and handles Apply -> Pending', async () => {
    state.token = 'gui-waitlist'
    const calls = stubCloud({ status: 'none', unlocked: [], completed: [], initialPicks: 3, dailyRate: 1, availableSlots: 0, totalApps: 99 })
    at = await mount()
    await at.draw(createElement(BetasPane, {}))

    const allCards = [...document.querySelectorAll('[data-catalog-app]')]
    expect(allCards.length).toBe(99)
    const iconSigs = new Set(
      allCards.map((card) => {
        const id = card.getAttribute('data-catalog-app')!
        return card.querySelector(`svg[data-hanzo-app-icon="${id}"] g`)?.innerHTML ?? ''
      }),
    )
    expect(iconSigs.has('')).toBe(false)
    expect(iconSigs.size).toBe(99)
    expect(document.querySelector('[data-catalog-app="chat"] [data-slot="beta-badge-live"]')).not.toBeNull()
    expect(document.querySelector('[data-catalog-app="docs"] [data-slot="beta-badge-beta"]')).not.toBeNull()

    // Filter to Office suite (9 apps)
    await tap(slot('beta-suite-office')!)
    expect(document.querySelectorAll('[data-catalog-app]').length).toBe(9)

    // Apply for Beta -> transitions to Pending with queue position
    await tap(slot('beta-apply')!)
    expect(calls.some((c) => c.method === 'POST' && c.path === '/v1/marketing/beta/apply')).toBe(true)
    expect(slot('beta-pending')?.textContent).toContain('You’re on the Beta list')
    expect(slot('beta-queue-position')?.textContent).toContain('#17')
  }, 60_000)

  test('admitted initial 3-pick flow enforces max 3 and unlocks via POST /v1/marketing/beta/unlock', async () => {
    state.token = 'gui-onboard'
    const calls = stubCloud(
      { status: 'admitted', unlocked: [], completed: [], initialPicks: 3, dailyRate: 1, availableSlots: 3, totalApps: 99 },
      {
        unlock: ({ appIds }) => ({
          status: 'admitted',
          unlocked: appIds,
          completed: [],
          initialPicks: 3,
          dailyRate: 1,
          availableSlots: 0,
          nextUnlockAt: new Date(Date.now() + 13 * 3600_000 + 42 * 60_000).toISOString(),
          totalApps: 99,
        }),
      },
    )
    at = await mount()
    await at.draw(createElement(BetasPane, {}))

    expect(slot('beta-onboarding')).not.toBeNull()
    await tap(slot('beta-suite-office')!)
    for (const id of ['docs', 'sheets', 'slides', 'pdf']) {
      const btn = document.querySelector(`[data-catalog-app="${id}"] [data-slot="beta-card-select"]`)!
      await tap(btn)
    }
    expect(slot('beta-selection-counter')?.textContent).toContain('3 / 3 ready')
    expect(document.querySelector('[data-catalog-app="pdf"]')?.getAttribute('data-app-selected')).toBe('false')

    await tap(slot('beta-unlock-selected')!)
    const unlockCall = calls.find((c) => c.method === 'POST' && c.path === '/v1/marketing/beta/unlock')
    expect(unlockCall?.body).toEqual({ appIds: ['docs', 'sheets', 'slides'] })
    expect(slot('beta-progression')).not.toBeNull()
    expect(slot('beta-countdown')?.textContent).toContain('Next beta unlock in')
  }, 60_000)

  test('daily progression: 1-click unlock and Mark tried toggle work end-to-end', async () => {
    state.token = 'gui-daily'
    const calls = stubCloud(
      {
        status: 'admitted',
        unlocked: ['docs', 'sheets', 'slides'],
        completed: [],
        initialPicks: 3,
        dailyRate: 1,
        availableSlots: 1,
        nextUnlockAt: null,
        totalApps: 99,
      },
      {
        unlock: ({ appIds }) => ({
          status: 'admitted',
          unlocked: ['docs', 'sheets', 'slides', ...appIds],
          completed: [],
          initialPicks: 3,
          dailyRate: 1,
          availableSlots: 0,
          nextUnlockAt: new Date(Date.now() + 10 * 3600_000).toISOString(),
          totalApps: 99,
        }),
        complete: ({ appId, completed }) => ({
          completed: completed ? [appId] : [],
        }),
      },
    )
    const navigated: string[] = []
    at = await mount()
    await at.draw(createElement(BetasPane, { go: (href) => navigated.push(href) }))

    expect(slot('beta-daily-banner')?.textContent).toContain('You have 1 new beta unlock ready today')
    await tap(slot('beta-suite-science-engineering')!)
    await tap(document.querySelector('[data-catalog-app="cad"] [data-slot="beta-card-unlock"]')!)
    expect(calls.some((c) => c.method === 'POST' && c.path === '/v1/marketing/beta/unlock')).toBe(true)

    // Newly unlocked card shows Open and Mark tried
    const openBtn = document.querySelector('[data-catalog-app="cad"] [data-slot="beta-card-open"]')!
    expect(openBtn).not.toBeNull()
    await tap(openBtn)
    expect(navigated).toContain('/beta?app=cad')

    const completeBtn = document.querySelector('[data-catalog-app="cad"] [data-slot="beta-card-complete"]')!
    await tap(completeBtn)
    expect(calls.some((c) => c.method === 'POST' && c.path === '/v1/marketing/beta/complete')).toBe(true)
    expect(document.querySelector('[data-catalog-app="cad"] [data-slot="beta-card-complete"]')?.textContent).toContain('Tried')
  }, 60_000)

  test('degrades cleanly when legacy cloud omits progressive unlock fields', async () => {
    state.token = 'gui-legacy'
    stubCloud({ betas: ['crm'] }, { flags: { 'beta.docs': true } })
    at = await mount()
    await at.draw(createElement(BetasPane, {}))

    expect(document.querySelectorAll('[data-catalog-app]').length).toBe(99)
    expect(slot('beta-pending')).not.toBeNull()
    expect(document.querySelector('[data-catalog-app="docs"] [data-slot="beta-card-open"]')).not.toBeNull()
  }, 60_000)

  test('Contribute button on any app card opens Made for you. Built with you. Co-Scientist dialog with honest disclosure', async () => {
    state.token = 'gui-coscientist'
    stubCloud({ status: 'none', unlocked: [], completed: [], initialPicks: 3, dailyRate: 1, availableSlots: 0, totalApps: 99 })
    const navigated: string[] = []
    at = await mount()
    await at.draw(createElement(BetasPane, { go: (href) => navigated.push(href) }))

    await tap(slot('beta-suite-office')!)
    const contributeBtn = document.querySelector('[data-catalog-app="docs"] [data-slot="beta-card-contribute"]')!
    expect(contributeBtn).not.toBeNull()
    await tap(contributeBtn)

    const dlg = slot('coscientist-dialog')
    expect(dlg).not.toBeNull()
    expect(dlg?.querySelector('svg[data-hanzo-app-icon="docs"]')).not.toBeNull()
    expect(dlg?.textContent).toContain('Made for you. Built with you.')
    expect(dlg?.textContent).toContain('HIP-1421')
    expect(dlg?.textContent).toContain('Research & Development Objectives')
    expect(dlg?.textContent).toContain('Ideas & expertise')
    expect(dlg?.textContent).toContain('My AI agents')
    expect(dlg?.textContent).toContain("My machine's compute")
    expect(slot('coscientist-disclosure')?.textContent).toContain(
      'Prepares a scoped contribution proposal; does not enroll your agents or machine.',
    )

    await tap(slot('coscientist-open-evolution')!)
    expect(navigated).toContain('/science/evolution/docs')
  }, 60_000)

  test('every one of the 99 cards exposes both Contribute and Publish, and Publish opens Publish with Hanzo with Local only default', async () => {
    state.token = 'gui-publish'
    stubCloud({ status: 'none', unlocked: [], completed: [], initialPicks: 3, dailyRate: 1, availableSlots: 0, totalApps: 99 })
    at = await mount()
    await at.draw(createElement(BetasPane, {}))

    expect(document.querySelectorAll('[data-slot="beta-card-contribute"]').length).toBe(99)
    expect(document.querySelectorAll('[data-slot="beta-card-publish"]').length).toBe(99)

    await tap(slot('beta-suite-science-engineering')!)
    const publishBtn = document.querySelector('[data-catalog-app="science"] [data-slot="beta-card-publish"]')!
    expect(publishBtn).not.toBeNull()
    await tap(publishBtn)

    const dlg = slot('publish-dialog')
    expect(dlg).not.toBeNull()
    expect(dlg?.getAttribute('data-publish-app')).toBe('science')
    expect(dlg?.getAttribute('data-publish-mode')).toBe('local-only')
    expect(slot('publish-manifest-yaml')?.textContent).toContain('minimum: 1')

    await tap(slot('publish-mode-public-decentralized')!)
    await tap(slot('publish-replicas-5')!)
    const yaml = slot('publish-manifest-yaml')?.textContent ?? ''
    expect(yaml).toContain('placement: [community-mesh, hanzo-cloud]')
    expect(yaml).toContain('minimum: 5')
    expect(yaml).toContain('credentials: never-replicate')
  }, 60_000)
})
