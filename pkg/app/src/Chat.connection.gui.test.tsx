// @vitest-environment happy-dom
// UX 028 (hanzo-inc/app issue 357): an active chat can be stopped, retried, and recovered after a
// lost connection. Stop and a stalled stream are covered in Chat.gui.test.tsx; these are the two
// ways a connection is lost — before the answer starts, and in the middle of it — and the way back.
import { act } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { type Mounted } from '../vitest.real'
import { ask, button, drawChat, platform, press, settle, shown, signIn, type Platform } from '../vitest.chat'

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
const enc = new TextEncoder()
const words = (text: string) =>
  enc.encode(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })}\n\n`)

describe('a lost connection', () => {
  test('before the answer starts: it says the conversation could not be reached, and Try again answers', async () => {
    const online = globalThis.fetch
    // The network is down for the next turn, as a phone that lost its signal is.
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (pathOf(input) === COMPLETIONS) throw new TypeError('Failed to fetch')
      return online(input, init)
    })
    at = await drawChat()
    await ask('What is the VAT rate in Ireland?')
    await settle(200)
    expect(shown()).toContain('What is the VAT rate in Ireland?')
    expect(shown()).toContain('Could not reach this conversation.')
    expect(button('Try again')).toBeTruthy()
    // The signal is back.
    vi.stubGlobal('fetch', online)
    await press('Try again')
    const turn = await api.turn()
    expect(JSON.stringify(turn.asked.messages?.at(-1))).toContain('What is the VAT rate in Ireland?')
    await turn.say('23% is the standard rate.')
    await turn.end()
    await settle(100)
    expect(shown()).toContain('23% is the standard rate.')
    expect(shown()).not.toContain('Could not reach')
  })

  test('in the middle of the answer: the question stays with Try again, and Try again answers it whole', async () => {
    const online = globalThis.fetch
    let stream!: ReadableStreamDefaultController<Uint8Array>
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (pathOf(input) !== COMPLETIONS) return online(input, init)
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
    // The connection drops mid-answer.
    await act(async () => {
      stream.error(new TypeError('network error'))
      await new Promise((r) => setTimeout(r, 50))
    })
    await settle(200)
    expect(shown()).toContain('Write a short thank-you note')
    expect(button('Try again')).toBeTruthy()
    vi.stubGlobal('fetch', online)
    await press('Try again')
    const turn = await api.turn()
    await turn.say('Dear team, thank you for everything.')
    await turn.end()
    await settle(100)
    expect(shown()).toContain('Dear team, thank you for everything.')
    expect(button('Try again')).toBeFalsy()
  })

  test('Stop then Regenerate asks the same question again', async () => {
    at = await drawChat()
    await ask('Name three Irish rivers')
    const first = await api.turn()
    await first.say('The Shannon')
    await press('Stop')
    await settle(60)
    expect(first.cancelled).toBe(true)
    await press('Regenerate response')
    const again = await api.turn()
    expect(JSON.stringify(again.asked.messages?.at(-1))).toContain('Name three Irish rivers')
    await again.say('The Shannon, the Liffey and the Boyne.')
    await again.end()
    await settle(100)
    expect(shown()).toContain('The Shannon, the Liffey and the Boyne.')
  })
})
