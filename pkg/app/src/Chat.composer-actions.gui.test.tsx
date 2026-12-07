// @vitest-environment happy-dom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { tap, type Mounted } from '../vitest.real'
import { ask, drawChat, platform, settle, signIn, type Platform } from '../vitest.chat'
import { CHAT_COMPOSER_STYLE_ID } from './chatLayout'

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

describe('Chat composer layout, monochrome stop button, and message/block hover actions', () => {
  test('streaming sets data-busy on composer-shell & talk, keeps full-width field, and injects monochrome stop CSS', async () => {
    at = await drawChat()
    await ask('Write a clear, concise draft for launch')
    const turn = await api.turn()
    await settle()

    const styleEl = document.getElementById(CHAT_COMPOSER_STYLE_ID)
    expect(styleEl).not.toBeNull()

    const talk = document.querySelector('[data-slot="talk"]') as HTMLElement | null
    const shell = document.querySelector('[data-slot="composer-shell"]') as HTMLElement | null
    const field = document.querySelector('[data-slot="composer-field"]') as HTMLTextAreaElement | null
    const stopBtn = document.querySelector('[data-slot="composer-send"]') as HTMLElement | null

    expect(talk?.getAttribute('data-busy')).toBe('true')
    expect(shell?.getAttribute('data-busy')).toBe('true')
    expect(field).not.toBeNull()
    expect(stopBtn?.getAttribute('aria-label')).toBe('Stop')

    await turn.say('Done.')
    await turn.end()
    await settle()

    expect(talk?.getAttribute('data-busy')).toBe('false')
    expect(shell?.getAttribute('data-busy')).toBeNull()
  })

  test('completed user and assistant turns expose Copy, Branch, Share, and More options, and per-block hover actions quote and branch cleanly', async () => {
    api.on('POST /v1/agents/chat/conversations', {
      status: 200,
      body: { id: 'conv-branched-1', title: 'Branched chat' },
    })
    api.on('PATCH /v1/agents/chat/conversations/conv-branched-1', {
      status: 200,
      body: { id: 'conv-branched-1', title: 'Draft (branch)' },
    })

    at = await drawChat()
    await ask('Explain branching in chat')
    const turn = await api.turn()
    await turn.say('First paragraph explanation.\n\n```ts\nconst branched = true\n```')
    await turn.end()
    await settle(60)

    // User turn hover bar: Copy, Edit, Branch, Share, More options
    expect(document.querySelector('[data-slot="user-turn-copy"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="user-turn-edit"]')).not.toBeNull()
    const userBranch = document.querySelector('[data-slot="user-turn-branch"]') as HTMLElement | null
    expect(userBranch).not.toBeNull()
    expect(userBranch?.getAttribute('title')).toBe('Branch chat from here')
    expect(document.querySelector('[data-slot="user-turn-share"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="user-turn-more"]')).not.toBeNull()

    // Assistant turn hover bar: Copy, Branch, Share, Regenerate, More options
    expect(document.querySelector('[data-slot="assistant-turn-copy"]')).not.toBeNull()
    const assistantBranch = document.querySelector('[data-slot="assistant-turn-branch"]') as HTMLElement | null
    expect(assistantBranch).not.toBeNull()
    expect(assistantBranch?.getAttribute('title')).toBe('Branch chat from here')
    expect(document.querySelector('[data-slot="assistant-turn-share"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="assistant-turn-regenerate"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="assistant-turn-more"]')).not.toBeNull()

    // Per-block hover actions on prose paragraph and fenced code block
    const blockQuoteBtn = document.querySelector('[data-slot="prose-block-actions"] [data-slot="prose-block-quote"]') as HTMLElement | null
    expect(blockQuoteBtn).not.toBeNull()
    expect(document.querySelector('[data-slot="prose-block-actions"] [data-slot="prose-block-branch"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="prose-block-actions"] [data-slot="prose-block-share"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="prose-block-actions"] [data-slot="prose-block-more"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="code-block-extra-actions"]')).not.toBeNull()

    // Clicking Quote on a prose block inserts the blockquoted text into the composer field
    await tap(blockQuoteBtn!)
    await settle()
    const field = document.querySelector('[data-slot="composer-field"]') as HTMLTextAreaElement | null
    expect(field?.value).toContain('> First paragraph explanation.')

    // Clicking Branch forks the conversation up to this turn
    await tap(assistantBranch!)
    await settle(60)
    const createCall = api.calls.find(
      (c) => c.method === 'POST' && c.path === '/v1/agents/chat/conversations',
    )
    expect(createCall).toBeDefined()
  })
})
