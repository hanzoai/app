// @vitest-environment happy-dom
// Settings › Starter packs, mounted with the kit stood in and the workspace's
// answers served by a fake Base: each row says what the workspace answered,
// and Set up installs what is missing once.
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { part, betas, tiers, router } = vi.hoisted(() => {
  type Part = { children?: ReactNode; role?: string; 'aria-label'?: string; 'aria-checked'?: boolean; 'data-slot'?: string; 'data-state'?: string; onClick?: () => void; disabled?: boolean }
  const part = (tag: string) =>
    ({ children, role, onClick, disabled, ...rest }: Part) =>
      createElement(tag, { role, onClick, disabled, 'aria-label': rest['aria-label'], 'aria-checked': rest['aria-checked'], 'data-slot': rest['data-slot'], 'data-state': rest['data-state'] }, children)
  const betas = { ready: true, open: new Set<string>(), asked: new Set<string>(), request: vi.fn(async (_ids: string[]) => {}) }
  const tiers = { set: new Set<string>() }
  const router = { push: vi.fn(), replace: vi.fn() }
  return { part, betas, tiers, router }
})

vi.mock('@hanzo/ui', () => ({ Box: part('button'), Button: part('button'), Text: part('span'), XStack: part('div'), YStack: part('div') }))
vi.mock('@hanzo/i18n/react', () => ({
  useI18n: () => ({ t: (s: string, v?: Record<string, string>) => (v ? s.replace(/{(\w+)}/g, (_, k) => v[k] ?? '') : s) }),
}))
vi.mock('@hanzo/iam/react', () => ({ useIam: () => ({ isAuthenticated: true, accessToken: 'tok' }) }))
vi.mock('./Betas', () => ({
  useBetas: () => ({
    ready: betas.ready,
    open: (id: string) => betas.open.has(id),
    asked: (id: string) => betas.asked.has(id),
    promoted: () => false,
    blocked: false,
    request: betas.request,
  }),
}))
vi.mock('./lib/tiers', () => ({ useTiers: () => tiers.set }))
vi.mock('./host', () => ({ useHost: () => ({ router, path: null, route: '/', Link: 'a' }) }))
vi.mock('./lib/api', () => ({ api: () => 'https://api.test' }))
vi.mock('./lib/session', async (actual) => ({ ...(await actual<object>()), scope: () => ({ Authorization: 'Bearer tok', 'X-Org-Id': 'acme' }) }))
vi.mock('./Shell', () => ({
  // The rail's own places, as Shell.tsx `PLACES` has them: Calendar for everyone, Board alpha, Drive beta.
  placeOf: (id: string) =>
    ({ cal: { id, route: '/cal', label: 'Calendar' }, tasks: { id, route: '/board', label: 'Board', tier: 'alpha' }, drive: { id, route: '/drive', label: 'Drive', tier: 'beta' } })[id],
  opensPlace: (p: { tier?: string }, set: Set<string>) => !p.tier || set.has(p.tier),
}))

import { Packs } from './Packs'

/** A Base that holds the crm module, installed or not, answering as the org admin unless told otherwise. */
function base(opts: { installed?: boolean; status?: number } = {}) {
  let installed = opts.installed ?? false
  const calls: string[] = []
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push(`${method} ${url.replace('https://api.test', '')}`)
    if (opts.status) return { ok: false, status: opts.status, json: async () => ({}) }
    if (method === 'POST' && url.endsWith('/v1/base/modules/crm')) {
      const was = installed
      installed = true
      return { ok: true, status: 200, json: async () => ({ module: 'crm', created: was ? [] : ['companies', 'people'], grown: [] }) }
    }
    return { ok: true, status: 200, json: async () => [{ name: 'crm', title: 'CRM', description: '', installed }] }
  })
  vi.stubGlobal('fetch', fetcher)
  return { calls }
}

let root: Root
let host: HTMLDivElement

const flush = async () => {
  for (let i = 0; i < 5; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)))
}
const mount = async () => {
  await act(async () => root.render(createElement(Packs)))
  await flush()
}
const rows = () => [...host.querySelectorAll('[role="listitem"]')].map((li) => ({ text: li.textContent ?? '', state: li.getAttribute('data-state') }))
const button = (label: string, within: ParentNode = host) => [...within.querySelectorAll('button')].find((b) => b.textContent === label)
const row = (name: string) => [...host.querySelectorAll('[role="listitem"]')].find((li) => li.textContent?.startsWith(name))!
const press = async (b: HTMLButtonElement | undefined) => {
  expect(b).toBeDefined()
  await act(async () => b!.click())
  await flush()
}
const choose = (name: string) => press(button(name, host.querySelector('[role="radiogroup"]')!))

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  betas.ready = true
  betas.open = new Set()
  betas.asked = new Set()
  betas.request.mockClear()
  tiers.set = new Set()
  router.push.mockClear()
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

describe('Settings › Starter packs', () => {
  test('Personal shows each app as the rail opens it for this reader, and reads nothing from Base', async () => {
    const { calls } = base()
    tiers.set = new Set(['beta'])
    await mount()
    expect(rows()).toEqual([
      { text: 'CalendarYour schedule · Ready' + 'Open', state: 'ready' },
      { text: 'BoardYour tasks · Not open to you yet', state: 'locked' },
      { text: 'DriveYour documents · Ready' + 'Open', state: 'ready' },
    ])
    expect(calls).toEqual([])
    expect(button('Set up Personal')).toBeUndefined()
  })

  test('Open moves to the app at its own address: a page of the host by its router, a hosted app inside this one', async () => {
    base({ installed: true })
    betas.open = new Set(['crm'])
    await mount()
    await press(button('Open', row('Calendar')))
    expect(router.push).toHaveBeenCalledWith('/cal')
    await choose('Business')
    const before = window.location.pathname
    await press(button('Open', row('CRM')))
    expect(window.location.pathname).toBe('/apps/crm')
    window.history.replaceState(null, '', before)
  })

  test('Business: the CRM needs its Base module; Set up installs it once and the row turns ready', async () => {
    const { calls } = base({ installed: false })
    betas.open = new Set(['crm', 'cms'])
    await mount()
    await choose('Business')
    expect(rows().map((r) => r.state)).toEqual(['install', 'ready', 'locked', 'locked'])
    expect(row('CRM').textContent).toContain('Needs setting up')

    await press(button('Set up Business'))
    expect(calls).toEqual(['GET /v1/base/modules', 'POST /v1/base/modules/crm', 'GET /v1/base/modules'])
    expect(rows()[0].state).toBe('ready')
    // Nothing is left to set up, so nothing can be installed twice.
    expect(button('Set up Business')).toBeUndefined()
    expect(button('Install')).toBeUndefined()
  })

  test('an app that is already set up is ready and offers no install', async () => {
    const { calls } = base({ installed: true })
    betas.open = new Set(['crm'])
    await mount()
    await choose('Business')
    expect(rows()[0].state).toBe('ready')
    expect(calls.filter((c) => c.startsWith('POST'))).toEqual([])
  })

  test('a member who is not an org admin is told so, and is offered no install', async () => {
    base({ status: 403 })
    betas.open = new Set(['crm'])
    await mount()
    await choose('Business')
    expect(rows()[0].state).toBe('unavailable')
    expect(row('CRM').textContent).toContain('Only an admin of this organization can see or install Base modules.')
    expect(button('Install')).toBeUndefined()
    expect(button('Set up Business')).toBeUndefined()
  })

  test('a Base that is not running here says so rather than drawing the CRM as ready', async () => {
    base({ status: 404 })
    betas.open = new Set(['crm'])
    await mount()
    await choose('Business')
    expect(rows()[0]).toMatchObject({ state: 'unavailable' })
    expect(row('CRM').textContent).toContain('Base is not running for this workspace')
  })

  test('an app in private beta asks for access, and says when it was asked', async () => {
    base({ installed: true })
    betas.open = new Set(['crm'])
    betas.asked = new Set(['cms'])
    await mount()
    await choose('Business')
    expect(row('CMS').textContent).toContain('Access requested')
    expect(button('Ask for access', row('CMS'))).toBeUndefined()
    await press(button('Ask for access', row('Analytics')))
    expect(betas.request).toHaveBeenCalledWith(['analytics'])
  })

  test('until the beta switches are read, a hosted app is checking, never locked or ready', async () => {
    base()
    betas.ready = false
    await mount()
    await choose('Business')
    expect(rows().map((r) => r.state)).toEqual(['waiting', 'waiting', 'waiting', 'waiting'])
  })
})
