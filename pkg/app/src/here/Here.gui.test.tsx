// @vitest-environment happy-dom
// The view drawn with the real kit: what an agent wrote is text, and no more.
import { createElement } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { mount, type Mounted } from '../../vitest.real'
import { Here } from './Here'

vi.mock('../lib/zap', () => ({ ZapTopic: { PUBSUB_EVENTS: 'pubsub.events' }, subscribeZapTopic: async () => {} }))

let at: Mounted
afterEach(async () => {
  vi.unstubAllGlobals()
  await at?.done()
})

test('shows an agent and its job, markup as plain text', async () => {
  const card = { subject: 'here.a-1', data: btoa(JSON.stringify({ kind: '<img src=x>', host: 'box', jobs: ['j1'] })), sequence: 1 }
  const job = { type: { name: 'job' }, execution: { workflowId: 'j1' }, status: 'ACTIVITY_TASK_STATE_SCHEDULED', input: { title: '<b>fix</b>' } }
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('/stream/here/')) return new Response(JSON.stringify({ messages: [card] }))
    if (url.includes('/stream/msg/')) return new Response('', { status: 404 })
    return new Response(JSON.stringify({ activities: [job] }))
  })
  at = await mount()
  await at.draw(createElement(Here, { apiBase: 'https://x.test', getToken: () => 't', org: 'acme', user: 'usr_1' }))
  expect(at.box.textContent).toContain('a-1')
  expect(at.box.textContent).toContain('<img src=x>')
  expect(at.box.textContent).toContain('<b>fix</b>')
  expect(at.box.querySelector('img, b')).toBeNull()
})
