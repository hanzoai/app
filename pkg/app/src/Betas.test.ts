// @vitest-environment happy-dom
// @vitest-environment-options {"url":"https://hanzo.ai/"}
// A DOM at a production origin: on a developer's own machine every app opens, which is not what is under test.
import { createElement, type ReactNode } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({ token: 't1' }))

// The drawing libraries are not under test and do not load outside a bundler: each
// element draws its children and keeps its data-* marks, which is what is read.
const draw = ({ children, ...props }: { children?: ReactNode } & Record<string, unknown>) =>
  createElement('div', Object.fromEntries(Object.entries(props).filter(([k]) => k.startsWith('data-'))), children)
const press = ({ children, onPress, ...props }: { children?: ReactNode; onPress?: () => void } & Record<string, unknown>) =>
  createElement('button', { ...Object.fromEntries(Object.entries(props).filter(([k]) => k.startsWith('data-'))), onClick: onPress }, children)
vi.mock('@hanzo/ui', () => ({
  Button: press,
  Dialog: draw,
  DialogContent: draw,
  DialogTitle: draw,
  Input: ({ value, onChangeText, ...props }: { value?: string; onChangeText?: (v: string) => void } & Record<string, unknown>) =>
    createElement('input', {
      ...Object.fromEntries(Object.entries(props).filter(([k]) => k.startsWith('data-'))),
      value: value ?? '',
      onChange: (e: { target?: { value?: string } }) => onChangeText?.(e.target?.value ?? ''),
    }),
  Text: draw,
  XStack: draw,
  YStack: draw,
}))
vi.mock('lucide-react', () => ({ ArrowUpRight: () => null, Compass: () => null, FlaskConical: () => null }))
vi.mock('@hanzo/iam/react', () => ({ useIam: () => ({ accessToken: state.token }) }))
vi.mock('./lib/api', () => ({ api: () => 'https://api.test' }))
// A reader who is not Hanzo's own: no home org, no orgs, no name. `hanzoAdmin()` reads all
// three, and a Hanzo admin has every beta open, which is not what these tests ask about.
vi.mock('./lib/session', () => ({
  bearer: () => state.token,
  scope: () => ({ Authorization: `Bearer ${state.token}` }),
  superAdmin: () => false,
  home: () => null,
  orgs: () => [],
  named: () => null,
}))

/** The cloud, as these routes answer: one switch on, one ask on file, and which betas are public. */
const cloud = (flags: Record<string, boolean>, opted: { on: boolean; blocked: boolean; public: string[] }) =>
  vi.fn(async (url: string) => {
    const path = new URL(url).pathname
    const json = path === '/v1/flag/platform' ? { flags } : path === '/v1/marketing/beta' ? { betas: ['crm'] } : path === '/v1/flag/optin' ? opted : {}
    return { ok: true, status: 200, json: async () => json }
  })

const row = (id: string) => document.querySelector(`[data-beta="${id}"]`)?.textContent ?? ''

async function draws(go?: (href: string) => void) {
  const { BetasList } = await import('./Betas')
  const at = document.createElement('div')
  document.body.append(at)
  const root = createRoot(at)
  await act(async () => root.render(createElement(BetasList, { go })))
  await act(async () => new Promise((r) => setTimeout(r, 0)))
  return async () => {
    await act(async () => root.unmount())
    at.remove()
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('the Betas list', () => {
  test('a public beta reads as one, is in for an opted-in reader the cloud opened it to, and a private one keeps Request access', async () => {
    state.token = 't1'
    vi.stubGlobal('fetch', cloud({ 'beta.koma': true }, { on: true, blocked: false, public: ['koma', 'iro'] }))
    const done = await draws()
    expect(row('koma')).toContain('Public beta')
    expect(row('koma')).toContain('You’re in')
    // Public, but the cloud has not opened it for this reader: how to turn it on, never a request.
    expect(row('iro')).toContain('Public beta')
    expect(row('iro')).toContain('Turn on experimental features in Settings')
    expect(row('iro')).not.toContain('Request access')
    expect(row('crm')).toContain('Requested')
    expect(row('erp')).toContain('Request access')
    expect(row('erp')).not.toContain('Public beta')
    await done()
  })

  test('an organization that turned experimental features off is said so on a public beta', async () => {
    state.token = 't2'
    vi.stubGlobal('fetch', cloud({}, { on: false, blocked: true, public: ['mori'] }))
    const done = await draws()
    expect(row('mori')).toContain('Public beta')
    expect(row('mori')).toContain('Turned off by your organization')
    await done()
  })
})

describe('asking for an app in beta', () => {
  // Ask is the one control that asks (the Betas list and Settings › Starter packs both draw it),
  // so a refusal it hides is hidden everywhere.
  test('a request the cloud refuses is said on the row, and the button is there to ask again', async () => {
    state.token = 't5'
    const answered = cloud({}, { on: false, blocked: false, public: [] })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) =>
        new URL(url).pathname === '/v1/marketing/beta/request' && init?.method === 'POST' ? { ok: false, status: 500, json: async () => ({}) } : answered(url),
      ),
    )
    const done = await draws()
    const ask = () => document.querySelector('[data-beta="erp"] [data-slot="beta-request"]') as HTMLElement | null
    expect(ask()).not.toBeNull()
    await act(async () => void ask()!.click())
    await act(async () => new Promise((r) => setTimeout(r, 0)))
    expect(row('erp')).toContain('The request was not taken (500).')
    expect(row('erp')).not.toContain('Requested')
    expect(ask()).not.toBeNull()
    await done()
  })
})

describe('opening an app from the list', () => {
  test('one that draws inside the app opens there, at /apps/<id>; any other at its own host', async () => {
    state.token = 't3'
    vi.stubGlobal('fetch', cloud({ 'beta.crm': true, 'beta.finance': true }, { on: false, blocked: false, public: [] }))
    const went: string[] = []
    const done = await draws((href) => went.push(href))
    for (const id of ['crm', 'finance']) await act(async () => void (document.querySelector(`[data-beta="${id}"] [data-slot="beta-open"]`) as HTMLElement).click())
    expect(went).toEqual(['/apps/crm', 'https://finance.hanzo.ai'])
    await done()
  })
})

describe('progressive beta unlock & 99-app spotlight', () => {
  test('an admitted member with available slots sees Unlock and unlocks a HIP-1418 catalog app', async () => {
    state.token = 't6'
    const calls: Array<{ path: string; body?: string }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const path = new URL(url).pathname
        calls.push({ path, body: typeof init?.body === 'string' ? init.body : undefined })
        if (path === '/v1/flag/platform') return { ok: true, status: 200, json: async () => ({ flags: {} }) }
        if (path === '/v1/flag/optin') return { ok: true, status: 200, json: async () => ({ on: false, blocked: false, public: [] }) }
        if (path === '/v1/marketing/beta') {
          return {
            ok: true,
            status: 200,
            json: async () => ({ betas: [], status: 'admitted', unlocked: [], availableSlots: 3, initialPicks: 3, dailyRate: 1, totalApps: 99 }),
          }
        }
        if (path === '/v1/marketing/beta/unlock') {
          return {
            ok: true,
            status: 200,
            json: async () => ({ betas: [], status: 'admitted', unlocked: ['film'], availableSlots: 2, initialPicks: 3, dailyRate: 1, totalApps: 99 }),
          }
        }
        return { ok: true, status: 200, json: async () => ({}) }
      }),
    )
    const done = await draws()
    const unlockBtn = document.querySelector('[data-beta="film"] [data-slot="beta-unlock"]') as HTMLElement | null
    expect(unlockBtn).not.toBeNull()
    await act(async () => void unlockBtn!.click())
    await act(async () => new Promise((r) => setTimeout(r, 0)))
    expect(calls.some((c) => c.path === '/v1/marketing/beta/unlock' && c.body === JSON.stringify({ appId: 'film' }))).toBe(true)
    expect(row('film')).toContain('You’re in')
    await done()
  })

  test('renders a spotlight card when focusApp targets a catalog app', async () => {
    state.token = 't7'
    vi.stubGlobal('fetch', cloud({}, { on: false, blocked: false, public: [] }))
    const { BetasList } = await import('./Betas')
    const at = document.createElement('div')
    document.body.append(at)
    const root = createRoot(at)
    await act(async () => root.render(createElement(BetasList, { focusApp: 'cad' })))
    await act(async () => new Promise((r) => setTimeout(r, 0)))
    const spotlight = document.querySelector('[data-slot="beta-spotlight"]')
    expect(spotlight?.textContent).toContain('CAD')
    expect(spotlight?.textContent).toContain('HIP-1514')
    await act(async () => root.unmount())
    at.remove()
  })
})
