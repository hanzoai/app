import { afterEach, expect, test, vi } from 'vitest'
import { due, labels, move, outcome, queue, save, schedule, types, type Graph, type Item, type State } from './editorial'

vi.mock('../lib/api', () => ({ api: () => 'https://example.test' }))
vi.mock('../lib/session', () => ({ bearer: () => 'opaque' }))
afterEach(() => vi.unstubAllGlobals())
const signal = new AbortController().signal
const graph: Graph = {
  states: Object.keys(labels) as State[], initial: 'draft', live: 'published',
  transitions: { draft: ['in_review'], in_review: ['approved'], approved: ['queued', 'published'],
    queued: ['published'], published: ['archived'], archived: ['draft'] },
}
const item: Item = { name: 'release note', doctype: 'cms.Post', title: 'Launch', status: 'draft', updatedAt: 102 }
const original = { ...item, status: 'Draft', editorial_state: 'draft', slug: 'release-note',
  tags: 'new', body: 'Old', author: 'example', createdAt: 100, docstatus: 0 }
const reply = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status })

test('loads the server graph and all six document types under the active org', async () => {
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    expect(init.headers).toMatchObject({ Authorization: 'Bearer opaque', 'X-Org-Id': 'org' })
    return reply(url.endsWith('/lifecycle') ? graph : { data: Object.keys(types).map(doctype => ({ ...item, doctype })) })
  })
  vi.stubGlobal('fetch', fetch)
  const board = await queue('org', signal)
  expect(board.items).toHaveLength(6)
  expect(board.graph.transitions.draft).toEqual(['in_review'])
  expect(fetch).toHaveBeenCalledTimes(2)
})

test('a full replacement preserves author, tags and slug without sending the framework envelope', async () => {
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe('https://example.test/v1/framework/cms.Post/release%20note')
    if (init.method === 'PUT') expect(JSON.parse(String(init.body))).toEqual({ status: 'Draft', editorial_state: 'draft',
      title: 'Launch', body: 'Edited', author: 'example', tags: 'new', slug: 'release-note' })
    return reply(original)
  })
  vi.stubGlobal('fetch', fetch)
  await save('org', item.doctype, { title: 'Launch', body: 'Edited' }, signal, item, original)
  expect(fetch.mock.calls.map(c => c[1].method)).toEqual(['GET', 'PUT'])
})

test('stale documents never overwrite someone else’s edits', async () => {
  const fetch = vi.fn(async () => reply({ ...original, body: 'Changed' }))
  vi.stubGlobal('fetch', fetch)
  await expect(save('org', item.doctype, { title: 'New' }, signal, item, original)).rejects.toThrow('Another editor')
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('scheduling writes one queue transition in UTC, with no automatic publication', async () => {
  const approved: Item = { ...item, status: 'approved' }
  const doc = { ...original, editorial_state: 'approved' }
  const when = '2100-01-01T12:05'
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (init.method === 'GET') return reply(doc)
    expect(url).toContain('/v1/content/cms.Post/release%20note/transition')
    expect(JSON.parse(String(init.body))).toEqual({ to: 'queued', scheduleAt: new Date(when).toISOString() })
    return reply({ ...item, from: 'approved', to: 'queued' })
  })
  vi.stubGlobal('fetch', fetch)
  expect(outcome(await move('org', graph, approved, doc, 'queued', when, signal))).toContain('Queued')
  const pending: Item = { ...item, status: 'queued', scheduleAt: schedule(when) }
  expect(due(pending)).toBe(false)
  expect(due(pending, Date.parse(pending.scheduleAt!))).toBe(true)
  await expect(move('org', graph, pending, doc, 'published', '', signal)).rejects.toThrow('not arrived')
  await expect(move('org', graph, item, original, 'published', '', signal)).rejects.toThrow('unavailable')
  expect(fetch).toHaveBeenCalledTimes(2)
})

test('role errors remain visible and no empty board is fabricated', async () => {
  vi.stubGlobal('fetch', async () => reply({ error: { message: 'Editor access denied' } }, 403))
  await expect(queue('org', signal)).rejects.toThrow('Editor access denied')
})
