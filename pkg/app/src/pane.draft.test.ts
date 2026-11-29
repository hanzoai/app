// @vitest-environment happy-dom
// UX 032 (hanzo-inc/app issue 361): a draft is kept across tools and across a workspace switch.
// Switching workspace reloads the page (Shell's and App's org menus: `pick`, then a reload), so a
// draft held only in this module's memory was lost. Each load of the page is a fresh import here,
// and the session is the real one (lib/session): a token in storage, `pick`, `own`.
import { beforeEach, describe, expect, test, vi } from 'vitest'

/** A signed-in person with these organizations, as IAM leaves the session in storage. */
function signIn(sub: string, orgs: string[]): void {
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
  const exp = Math.floor(Date.now() / 1000) + 3600
  const claims = { sub, owner: orgs[0], name: sub, orgs: orgs.map((org) => ({ org, role: 'owner' })), aud: 'hanzo-app', exp }
  localStorage.setItem('hanzo_iam_access_token', `${b64({ alg: 'none', typ: 'JWT' })}.${b64(claims)}.x`)
  localStorage.setItem('hanzo_iam_expires_at', String(exp * 1000))
}

/** The page loaded afresh, as a workspace switch reloads it. */
const load = async () => {
  vi.resetModules()
  return { pane: await import('./pane'), session: await import('./lib/session') }
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  signIn('u1', ['acme', 'globex'])
})

describe('a draft and the workspace switcher', () => {
  test('survives the reload a workspace switch makes, and is there on coming back', async () => {
    let { pane, session } = await load()
    session.pick('acme')
    pane.setDraft('new', 'Draft a reply to the supplier')
    session.pick('globex')
    ;({ pane, session } = await load())
    expect(pane.draftOf('new')).toBe('')
    session.pick('acme')
    ;({ pane } = await load())
    expect(pane.draftOf('new')).toBe('Draft a reply to the supplier')
  })

  test('is the workspace’s own: one typed in another workspace stays there', async () => {
    let { pane, session } = await load()
    session.pick('acme')
    pane.setDraft('thread:t1', 'for acme')
    session.pick('globex')
    ;({ pane, session } = await load())
    pane.setDraft('thread:t1', 'for globex')
    session.pick('acme')
    ;({ pane } = await load())
    expect(pane.draftOf('thread:t1')).toBe('for acme')
  })

  test('a switch that does not reload the page (OrgSwitcher) shows the new workspace’s own draft', async () => {
    const { pane, session } = await load()
    session.pick('acme')
    pane.setDraft('new', 'for acme')
    session.pick('globex')
    expect(pane.draftOf('new')).toBe('')
    session.pick('acme')
    expect(pane.draftOf('new')).toBe('for acme')
  })

  test('an emptied draft, as sending empties it, is not brought back', async () => {
    let { pane, session } = await load()
    session.pick('acme')
    pane.setDraft('new', 'sent soon')
    pane.setDraft('new', '')
    ;({ pane } = await load())
    expect(pane.draftOf('new')).toBe('')
  })
})

describe('a draft is the person’s own', () => {
  test('signing out takes this tab’s drafts with it (own)', async () => {
    const { pane, session } = await load()
    // `own` runs where the providers mount, before anything is picked.
    session.own('u1')
    session.pick('acme')
    pane.setDraft('new', 'private words')
    expect(Object.keys(sessionStorage).some((k) => k.startsWith(session.DRAFTS))).toBe(true)
    session.own(undefined)
    expect(Object.keys(sessionStorage).some((k) => k.startsWith(session.DRAFTS))).toBe(false)
  })

  test('someone else signing in on this tab does not see it, and it is cleared for them', async () => {
    let { pane, session } = await load()
    // `own` runs where the providers mount, before anything is picked.
    session.own('u1')
    session.pick('acme')
    pane.setDraft('new', 'mine')
    signIn('u2', ['acme'])
    ;({ pane, session } = await load())
    session.own('u2')
    expect(pane.draftOf('new')).toBe('')
    expect(Object.keys(sessionStorage).some((k) => k.startsWith(session.DRAFTS))).toBe(false)
  })

  test('even on a host that did not call own(), another person signing in sweeps the earlier person’s drafts', async () => {
    let { pane, session } = await load()
    session.pick('acme')
    pane.setDraft('new', 'mine')
    expect(Object.keys(sessionStorage)).toEqual([`${session.DRAFTS}u1:acme:new`])
    signIn('u2', ['acme'])
    expect(pane.draftOf('new')).toBe('')
    expect(Object.keys(sessionStorage).some((k) => k.startsWith(session.DRAFTS))).toBe(false)
  })

  test('signed out, a draft is kept in this page only and never written down', async () => {
    localStorage.clear()
    const { pane } = await load()
    pane.setDraft('new', 'typed before signing in')
    expect(pane.draftOf('new')).toBe('typed before signing in')
    expect(sessionStorage.length).toBe(0)
  })

  test('typed before the workspace is chosen, it is carried onto that workspace’s shelf, not lost', async () => {
    const { pane, session } = await load()
    // Two organizations and no pick yet: no workspace is known.
    expect(session.org()).toBeNull()
    pane.setDraft('new', 'early words')
    expect(sessionStorage.length).toBe(0)
    session.pick('globex')
    expect(pane.draftOf('new')).toBe('early words')
    expect(Object.keys(sessionStorage)).toEqual([`${session.DRAFTS}u1:globex:new`])
  })
})
