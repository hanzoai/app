// @vitest-environment happy-dom
// Settings › Starter packs, mounted with the kit stood in and the workspace's
// answers served by a fake Base: each row says what the workspace answered,
// and Set up installs what is missing once, after a confirm that names it.
import { act, createElement, type ReactElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { part, betas, tiers, router, iam } = vi.hoisted(() => {
  type Part = { children?: ReactNode; role?: string; onClick?: () => void; disabled?: boolean; render?: unknown } & Record<string, unknown>
  /** An element of the kit as its markup: its tag, its role, its aria-* and data-* marks, its press. */
  const part =
    (tag: string) =>
    ({ children, role, onClick, disabled, render, ...rest }: Part) => {
      const marks = Object.fromEntries(Object.entries(rest).filter(([k]) => k.startsWith('aria-') || k.startsWith('data-')))
      const props = { role, onClick, disabled, ...marks }
      // A gui element drawn as another (`render={<button />}`) keeps that element's own props.
      if (render && typeof render === 'object') {
        const el = render as ReactElement<Record<string, unknown>>
        return createElement(el.type as string, { ...el.props, ...props, disabled: (el.props.disabled as boolean | undefined) ?? disabled }, children)
      }
      return createElement(tag, props, children)
    }
  const betas = { ready: true, open: new Set<string>() }
  const tiers = { set: new Set<string>(), answer: 'answered' as 'pending' | 'answered' | 'failed' }
  const router = { push: vi.fn(), replace: vi.fn() }
  const iam = { signed: true }
  return { part, betas, tiers, router, iam }
})

vi.mock('@hanzo/ui', () => ({ Box: part('div'), Button: part('button'), Text: part('span'), XStack: part('div'), YStack: part('div') }))
vi.mock('lucide-react', () => ({ Check: () => null }))
vi.mock('@hanzo/i18n/react', () => ({
  useI18n: () => ({ t: (s: string, v?: Record<string, string>) => (v ? s.replace(/{(\w+)}/g, (_, k) => v[k] ?? '') : s) }),
}))
vi.mock('@hanzo/iam/react', () => ({ useIam: () => ({ isAuthenticated: iam.signed, accessToken: iam.signed ? 'tok' : null }) }))
vi.mock('./Betas', () => ({
  useBetas: () => ({ ready: betas.ready, open: (id: string) => betas.open.has(id), asked: () => false, promoted: () => false, blocked: false, request: async () => {} }),
  // Betas' one control that asks (Betas.test covers what it says, refusal included); here, only that a locked row draws it.
  Ask: ({ beta }: { beta: { id: string } }) => createElement('span', { 'data-slot': 'ask', 'data-beta': beta.id }),
}))
vi.mock('./Confirm', () => ({
  Confirm: ({ open, title, detail, yes, onYes }: { open: boolean; title: string; detail?: ReactNode; yes: string; onYes: () => void }) =>
    open ? createElement('div', { 'data-slot': 'confirm' }, createElement('span', null, title), detail, createElement('button', { onClick: onYes }, yes)) : null,
}))
vi.mock('./lib/tiers', () => ({ useTierAnswer: () => ({ tiers: tiers.set, answer: tiers.answer }) }))
vi.mock('./host', () => ({ useHost: () => ({ router, path: null, route: '/', Link: 'a' }) }))
vi.mock('./lib/api', () => ({ api: () => 'https://api.test' }))
vi.mock('./lib/session', async (actual) => ({ ...(await actual<object>()), scope: () => ({ Authorization: 'Bearer tok', 'X-Org-Id': 'acme' }) }))
vi.mock('./Shell', () => ({
  // The rail's own places, as Shell.tsx `PLACES` has them (its own test pins these): Calendar for everyone, Board alpha, Drive beta.
  placeOf: (id: string) =>
    ({ cal: { id, route: '/cal', label: 'Calendar' }, tasks: { id, route: '/board', label: 'Board', tier: 'alpha' }, drive: { id, route: '/drive', label: 'Drive', tier: 'beta' } })[id],
  opensPlace: (p: { tier?: string }, set: Set<string>) => !p.tier || set.has(p.tier),
}))

import { Packs } from './Packs'

/** A Base that offers the crm module, installed or not; `list` and `post` answer with these statuses when given. */
function base(opts: { installed?: boolean; list?: number; post?: number; hold?: boolean } = {}) {
  let installed = opts.installed ?? false
  const calls: string[] = []
  let release: () => void = () => {}
  const held = new Promise<void>((r) => (release = r))
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push(`${method} ${url.replace('https://api.test', '')}`)
    if (method === 'POST') {
      if (opts.hold) await held
      if (opts.post) return { ok: false, status: opts.post, json: async () => ({}) }
      installed = true
      return { ok: true, status: 200, json: async () => ({ module: 'crm', created: [], grown: [] }) }
    }
    if (opts.list) return { ok: false, status: opts.list, json: async () => ({}) }
    return { ok: true, status: 200, json: async () => [{ name: 'crm', title: 'CRM', description: 'Companies, people and opportunities', installed }] }
  })
  vi.stubGlobal('fetch', fetcher)
  return { calls, release: () => release() }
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
const states = () => [...host.querySelectorAll('[role="listitem"]')].map((li) => li.getAttribute('data-state'))
const row = (name: string) => [...host.querySelectorAll('[role="listitem"]')].find((li) => li.textContent?.startsWith(name))!
const button = (label: string, within: ParentNode = host) => [...within.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement | undefined
const press = async (b: HTMLButtonElement | undefined) => {
  expect(b).toBeDefined()
  await act(async () => b!.click())
  await flush()
}
const group = () => host.querySelector('[role="group"]')!
const choose = (name: string) => press(button(name, group()))
const confirm = () => host.querySelector('[data-slot="confirm"]')!

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  betas.ready = true
  betas.open = new Set()
  tiers.set = new Set()
  tiers.answer = 'answered'
  iam.signed = true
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
    expect(states()).toEqual(['ready', 'locked', 'ready'])
    expect(row('Calendar').textContent).toBe('CalendarYour schedule · ReadyOpen')
    expect(row('Board').textContent).toBe('BoardYour tasks · Not open to you yet')
    expect(calls).toEqual([])
  })

  test('the chooser is two toggle buttons, the chosen one pressed', async () => {
    base()
    await mount()
    expect([...group().querySelectorAll('button')].map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['Personal', 'true'],
      ['Business', 'false'],
    ])
    await choose('Business')
    expect(button('Business', group())!.getAttribute('aria-pressed')).toBe('true')
  })

  test('while the tiers are being read, a tiered app is checking, never locked; an app with no tier is ready', async () => {
    base()
    tiers.answer = 'pending'
    await mount()
    expect(states()).toEqual(['ready', 'waiting', 'waiting'])
  })

  test('a tiers read that failed says so, rather than that the app is closed', async () => {
    base()
    tiers.answer = 'failed'
    await mount()
    expect(states()).toEqual(['ready', 'unavailable', 'unavailable'])
    expect(row('Board').textContent).toContain('Whether this is open to you could not be read.')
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

  test('Business: Set up names what it installs, installs it once on yes, and the row turns ready', async () => {
    const { calls } = base({ installed: false })
    betas.open = new Set(['crm', 'cms'])
    await mount()
    await choose('Business')
    expect(states()).toEqual(['install', 'ready', 'locked', 'locked'])
    expect(row('CRM').textContent).toContain('Needs setting up')

    await press(button('Set up what Business needs'))
    // Nothing is installed until the confirm is answered, and it names the module as Base describes it.
    expect(calls).toEqual(['GET /v1/base/modules'])
    expect(confirm().textContent).toContain('Set up Business?')
    expect(confirm().textContent).toContain('Companies, people and opportunities')

    await press(button('Set up', confirm()))
    expect(calls).toEqual(['GET /v1/base/modules', 'POST /v1/base/modules/crm', 'GET /v1/base/modules'])
    expect(states()[0]).toBe('ready')
    // Nothing is left to set up, so nothing can be installed twice.
    expect(button('Set up what Business needs')).toBeUndefined()
    expect(button('Install')).toBeUndefined()
  })

  test('a row’s Install asks first too', async () => {
    const { calls } = base({ installed: false })
    betas.open = new Set(['crm'])
    await mount()
    await choose('Business')
    await press(button('Install', row('CRM')))
    expect(host.querySelector('[data-slot="confirm"]')).not.toBeNull()
    expect(calls.filter((c) => c.startsWith('POST'))).toEqual([])
  })

  test('an app that is already set up is ready and offers no install', async () => {
    const { calls } = base({ installed: true })
    betas.open = new Set(['crm'])
    await mount()
    await choose('Business')
    expect(states()[0]).toBe('ready')
    expect(calls.filter((c) => c.startsWith('POST'))).toEqual([])
  })

  test('a member who is not an org admin can still open the CRM, and is told only an admin can check it', async () => {
    base({ list: 403 })
    betas.open = new Set(['crm'])
    await mount()
    await choose('Business')
    expect(states()[0]).toBe('unchecked')
    expect(row('CRM').textContent).toContain('Only an admin of this organization can check whether it is set up.')
    expect(button('Open', row('CRM'))).toBeDefined()
    expect(button('Install')).toBeUndefined()
    expect(button('Set up what Business needs')).toBeUndefined()
  })

  test('a Base that is not running here says so rather than drawing the CRM as ready', async () => {
    base({ list: 404 })
    betas.open = new Set(['crm'])
    await mount()
    await choose('Business')
    expect(states()[0]).toBe('unavailable')
    expect(row('CRM').textContent).toContain('Base is not running for this workspace')
    expect(button('Open', row('CRM'))).toBeUndefined()
  })

  test('an admin whose install Base refuses is told why, not that only an admin may', async () => {
    base({ installed: false, post: 403 })
    betas.open = new Set(['crm'])
    await mount()
    await choose('Business')
    await press(button('Set up what Business needs'))
    await press(button('Set up', confirm()))
    expect(host.querySelector('[role="alert"]')!.textContent).toBe('Nothing was installed: this module changes something only a Hanzo administrator can set up.')
    expect(states()[0]).toBe('install')
  })

  test('while an install runs the chooser is held, so its outcome is said under the pack it was asked from', async () => {
    const { release } = base({ installed: false, post: 500, hold: true })
    betas.open = new Set(['crm'])
    await mount()
    await choose('Business')
    await press(button('Set up what Business needs'))
    await press(button('Set up', confirm()))
    expect(button('Personal', group())!.disabled).toBe(true)
    await act(async () => release())
    await flush()
    expect(button('Personal', group())!.disabled).toBe(false)
    expect(button('Business', group())!.getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector('[role="alert"]')!.textContent).toBe('Nothing was installed. Try again in a moment.')
  })

  test('an app in beta the reader does not have draws Betas’ own Ask', async () => {
    base({ installed: true })
    betas.open = new Set(['crm'])
    await mount()
    await choose('Business')
    expect([...host.querySelectorAll('[data-slot="ask"]')].map((a) => a.getAttribute('data-beta'))).toEqual(['cms', 'analytics', 'erp'])
  })

  test('until the beta switches are read, a hosted app is checking, never locked or ready', async () => {
    base()
    betas.ready = false
    await mount()
    await choose('Business')
    expect(states()).toEqual(['waiting', 'waiting', 'waiting', 'waiting'])
  })

  test('signed out, one line says to sign in, and nothing is read or drawn as checking', async () => {
    const { calls } = base()
    iam.signed = false
    await mount()
    expect(host.textContent).toBe('Sign in to see the starter packs and what is ready in your workspace.')
    expect(host.querySelectorAll('[role="listitem"]').length).toBe(0)
    expect(calls).toEqual([])
  })
})
