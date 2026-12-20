// @vitest-environment happy-dom
import { createElement } from 'react'
import { expect, test, vi } from 'vitest'
import { mount, tap } from '../../vitest.real'
import { EditorialQueue } from './EditorialQueue'

vi.mock('../lib/api', () => ({ api: () => 'https://example.test' }))
vi.mock('../lib/session', () => ({ bearer: () => 'test-session' }))
vi.mock('../host', () => ({ useOrg: () => ({ id: 'workspace' }) }))

test('an editor must confirm publication, and the queue displays partial distribution failures', async () => {
  const app = await mount()
  const calls: string[] = []
  let status = 'approved'
  const item = () => ({ name: 'post', doctype: 'marketing.SocialPost', title: 'Example', status, updatedAt: 100 })
  const graph = { states: ['draft', 'approved', 'published'], initial: 'draft', live: 'published',
    transitions: { draft: ['approved'], approved: ['published'], published: ['draft'] } }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    calls.push(init.method + ' ' + url)
    const json = (d: unknown) => new Response(JSON.stringify(d))
    if (url.endsWith('/lifecycle')) return json(graph)
    if (url.includes('/board?')) return json({ data: [item()] })
    if (url.includes('/framework/')) return json({ ...item(), channels: 'x,mastodon' })
    if (url.endsWith('/transition')) {
      status = 'published'
      return json({ ...item(), from: 'approved', to: status, distribution: { status: 'distributed',
        results: [{ channel: 'mastodon', status: 'failed', error: 'Channel offline' }] } })
    }
    throw Error('Unexpected request')
  }))
  try {
    await app.draw(createElement(EditorialQueue))
    const el = (slot: string) => app.box.querySelector('[data-slot="cms-' + slot + '"]')!
    await vi.waitFor(() => expect(el('item')).toBeTruthy())
    await tap(el('item'))
    await vi.waitFor(() => expect(el('move-published')).toBeTruthy())
    await tap(el('move-published'))
    expect(el('confirm')?.textContent).toContain('x,mastodon')
    expect(calls.some(c => c.startsWith('POST'))).toBe(false)
    await tap(el('confirm-action'))
    await vi.waitFor(() => expect(app.box.textContent).toContain('Channel offline'))
    expect(calls.filter(c => c.startsWith('POST'))).toEqual(['POST https://example.test/v1/content/marketing.SocialPost/post/transition'])
  } finally { vi.unstubAllGlobals(); await app.done() }
})
