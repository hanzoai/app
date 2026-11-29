// @vitest-environment happy-dom
// UX 028 (hanzo-inc/app issue 357): an active chat can be stopped, retried, and recovered after a
// lost connection. Stop and a stalled stream are covered in Chat.gui.test.tsx; these are the two
// ways a connection is lost — before the answer starts, and in the middle of it — and the way back.
import { act } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { type Mounted } from '../vitest.real'
import { ask, drawChat, platform, settle, shown, signIn, type Platform } from '../vitest.chat'
import { tap } from '../vitest.real'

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
  await at?.done()
  at = undefined
  await new Promise((r) => setTimeout(r, 250))
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const COMPLETIONS = '/v1/chat/completions'
const pathOf = (input: RequestInfo | URL) =>
  new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, 'http://localhost/').pathname
const completions = () => api.calls.filter((c) => c.path === COMPLETIONS).length
/** The failed turn's own Try again, not any button that says so. */
const retry = () => document.querySelector<HTMLElement>('[data-slot="failure"] [data-slot="failure-retry"]')
const until = async (ready: () => boolean) => {
  for (let i = 0; i < 100 && !ready(); i++) await settle(50)
  expect(ready()).toBe(true)
}
const enc = new TextEncoder()
const words = (text: string) =>
  enc.encode(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })}\n\n`)

describe('a lost connection', () => {
  test('before the answer starts: it says the conversation could not be reached, and Try again answers', async () => {
    const online = globalThis.fetch
    let tries = 0
    // The network is down for the next turn, as a phone that lost its signal is.
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (pathOf(input) === COMPLETIONS) {
        tries++
        throw new TypeError('Failed to fetch')
      }
      return online(input, init)
    })
    at = await drawChat()
    await ask('What is the VAT rate in Ireland?')
    await settle(200)
    expect(shown()).toContain('What is the VAT rate in Ireland?')
    expect(shown()).toContain('Could not reach this conversation.')
    // It waits for the person: nothing is re-sent on its own.
    await settle(300)
    expect(tries).toBe(1)
    // The signal is back.
    vi.stubGlobal('fetch', online)
    await tap(retry()!)
    const turn = await api.turn()
    expect(completions()).toBe(1)
    expect(JSON.stringify(turn.asked.messages?.at(-1))).toContain('What is the VAT rate in Ireland?')
    await turn.say('23% is the standard rate.')
    await turn.end()
    await settle(100)
    expect(shown()).toContain('23% is the standard rate.')
    expect(shown()).not.toContain('Could not reach')
    expect(retry()).toBeNull()
  })

  test('in the middle of the answer: the question stays with Try again, and Try again answers it whole', async () => {
    const online = globalThis.fetch
    let stream!: ReadableStreamDefaultController<Uint8Array>
    let tries = 0
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (pathOf(input) !== COMPLETIONS) return online(input, init)
      tries++
      const body = new ReadableStream<Uint8Array>({ start: (c) => void (stream = c) })
      return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
    })
    at = await drawChat()
    await ask('Write a short thank-you note')
    await settle(100)
    await act(async () => {
      stream.enqueue(words('Dear team, '))
      await new Promise((r) => setTimeout(r, 50))
    })
    // The answer had begun: its first words are on the screen.
    await until(() => shown().includes('Dear team, '))
    // The connection drops mid-answer.
    await act(async () => {
      stream.error(new TypeError('network error'))
      await new Promise((r) => setTimeout(r, 50))
    })
    await until(() => shown().includes('Could not reach this conversation.'))
    expect(shown()).toContain('Write a short thank-you note')
    await settle(300)
    expect(tries).toBe(1)
    vi.stubGlobal('fetch', online)
    await tap(retry()!)
    const turn = await api.turn()
    expect(completions()).toBe(1)
    expect(JSON.stringify(turn.asked.messages?.at(-1))).toContain('Write a short thank-you note')
    await turn.say('Dear team, thank you for everything.')
    await turn.end()
    await settle(100)
    // Answered whole, once: no cut-off copy left beside it, and no failure left over.
    expect(shown().split('Dear team, ').length).toBe(2)
    expect(shown()).toContain('Dear team, thank you for everything.')
    expect(shown()).not.toContain('Could not reach')
    expect(retry()).toBeNull()
  })
})

describe('a stopped answer', () => {
  test('Stop then Regenerate asks the same question again', async () => {
    at = await drawChat()
    await ask('Name three Irish rivers')
    const first = await api.turn()
    await first.say('The Shannon')
    await tap([...document.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.trim() === 'Stop' || b.getAttribute('aria-label') === 'Stop')!)
    await settle(60)
    expect(first.cancelled).toBe(true)
    await tap(document.querySelector<HTMLElement>('button[aria-label="Regenerate response"]')!)
    const again = await api.turn()
    expect(JSON.stringify(again.asked.messages?.at(-1))).toContain('Name three Irish rivers')
    await again.say('The Shannon, the Liffey and the Boyne.')
    await again.end()
    await settle(100)
    expect(shown()).toContain('The Shannon, the Liffey and the Boyne.')
  })
})
