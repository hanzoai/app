// @vitest-environment happy-dom
// UX 030 (hanzo-inc/app issue 359): a failed upload can be recovered, and what a message carried is known.
// Signed in, a file held on the composer goes up to the workspace's storage; here the stand-in
// platform serves no storage (`GET /v1/s3/buckets` answers 404 "not found"), so every upload fails.
import { act } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { type Mounted } from '../vitest.real'
import { ask, button, drawChat, field, platform, press, settle, signIn, type Platform } from '../vitest.chat'
import { drop, paneOf } from './pane'

let at: Mounted | undefined
let api: Platform

beforeAll(async () => {
  signIn()
  api = platform()
  await (await drawChat()).done()
}, 60_000)
afterAll(() => new Promise((done) => setTimeout(done, 400)))
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  signIn()
  api = platform()
})
afterEach(async () => {
  // The held files are the module's, per conversation: each test starts with none.
  for (const one of paneOf('new').held) drop('new', one.id)
  await at?.done()
  at = undefined
  await new Promise((r) => setTimeout(r, 250))
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Pastes files into the composer, as a person does. */
const attach = async (...files: File[]) => {
  await act(async () => {
    const paste = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(paste, 'clipboardData', { value: { files, items: [], getData: () => '' } })
    field().dispatchEvent(paste)
  })
}
const until = async (ready: () => boolean) => {
  for (let i = 0; i < 100 && !ready(); i++) await settle(50)
  expect(ready()).toBe(true)
}
const note = () => new File(['hello from the file'], 'notes.txt', { type: 'text/plain' })
const held = () => document.querySelector('[data-slot="composer-attached"]')
const failed = () => document.querySelector('[data-slot="file-chip"][data-state="failed"]')
const completions = () => api.calls.filter((c) => c.path === '/v1/chat/completions').length

describe('a file whose upload failed', () => {
  test('says why in words on the screen, not only in a hover title a phone never shows', async () => {
    at = await drawChat()
    await attach(note())
    await until(() => Boolean(failed()))
    // The reason is read, not hovered: it is in the chip's text and announced.
    expect(held()?.textContent).toContain('not found')
    expect(held()?.querySelector('[role="alert"]')?.textContent).toContain('not found')
    // Recovery stays at hand: Retry and Remove, by name.
    expect(button('Retry notes.txt')).toBeTruthy()
    expect(button('Remove notes.txt')).toBeTruthy()
  })

  test('that fails while Send is pressed stops the send: nothing goes, the words and the file stay, and it says so', async () => {
    // Storage answers only when the test says, so the upload is still on its way when Send is pressed.
    const answer: (() => void)[] = []
    const platformFetch = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (new URL(href, 'http://localhost/').pathname === '/v1/s3/buckets') await new Promise<void>((r) => answer.push(r))
      return platformFetch(input, init)
    })
    at = await drawChat()
    await attach(note())
    await until(() => answer.length > 0)
    await ask('Summarise the file')
    await settle(60)
    // Now the upload fails.
    await act(async () => void answer.splice(0).forEach((go) => go()))
    await until(() => Boolean(failed()))
    await settle(120)
    expect(completions()).toBe(0)
    expect(field().value).toBe('Summarise the file')
    expect(held()?.textContent).toContain('notes.txt')
    const stopped = 'notes.txt did not upload, so nothing was sent. Retry or remove it, then send again.'
    expect(document.body.textContent).toContain(stopped)
    // Removing the file is dealing with it: the sentence goes with it, and the words can be sent alone.
    await press('Remove notes.txt')
    await settle(60)
    expect(held()?.textContent ?? '').not.toContain('notes.txt')
    expect(document.body.textContent).not.toContain(stopped)
  })
})
