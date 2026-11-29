// @vitest-environment happy-dom
// UX 032 (hanzo-inc/app issue 361): a draft is kept across tools and across a workspace switch.
// Switching workspace reloads the page (Shell's and App's org menus: `pick` then a reload), so a
// draft held only in this module's memory was lost. Each load of the page is a fresh import here.
import { beforeEach, describe, expect, test, vi } from 'vitest'

const who = vi.hoisted(() => ({ org: 'acme' as string | null, sub: 'u1' as string | undefined }))
vi.mock('./lib/session', () => ({ org: () => who.org, subject: () => who.sub }))

/** The page loaded afresh, as a workspace switch reloads it. */
const load = async () => {
  vi.resetModules()
  return import('./pane')
}

beforeEach(() => {
  sessionStorage.clear()
  who.org = 'acme'
  who.sub = 'u1'
})

describe('a draft and the workspace switcher', () => {
  test('survives the reload a workspace switch makes, and is there on coming back', async () => {
    let pane = await load()
    pane.setDraft('new', 'Draft a reply to the supplier')
    who.org = 'globex'
    pane = await load()
    expect(pane.draftOf('new')).toBe('')
    who.org = 'acme'
    pane = await load()
    expect(pane.draftOf('new')).toBe('Draft a reply to the supplier')
  })

  test('is the workspace’s own: one typed in another workspace stays there', async () => {
    let pane = await load()
    pane.setDraft('thread:t1', 'for acme')
    who.org = 'globex'
    pane = await load()
    pane.setDraft('thread:t1', 'for globex')
    who.org = 'acme'
    pane = await load()
    expect(pane.draftOf('thread:t1')).toBe('for acme')
  })

  test('is the person’s own: someone else signing in on this tab does not see it', async () => {
    let pane = await load()
    pane.setDraft('new', 'mine')
    who.sub = 'u2'
    pane = await load()
    expect(pane.draftOf('new')).toBe('')
  })

  test('an emptied draft, as sending empties it, is not brought back', async () => {
    let pane = await load()
    pane.setDraft('new', 'sent soon')
    pane.setDraft('new', '')
    pane = await load()
    expect(pane.draftOf('new')).toBe('')
  })

  test('a switch that does not reload the page (OrgSwitcher) shows the new workspace’s own draft, not the last one’s', async () => {
    const pane = await load()
    pane.setDraft('new', 'for acme')
    who.org = 'globex'
    expect(pane.draftOf('new')).toBe('')
    who.org = 'acme'
    expect(pane.draftOf('new')).toBe('for acme')
  })
})
