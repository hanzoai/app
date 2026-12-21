// @vitest-environment happy-dom
import { createElement } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { mount, press, tap, type Mounted } from '../../vitest.real'
import { parseWorkflowActivity } from './api'
import { fleetWorker } from './fleet'
import { QueueWatch } from './QueueWatch'
import { NOW, wireDevices, wireFleet, wireJobs } from './queue.fixture'

vi.mock('../lib/api', () => ({ api: () => 'https://api.hanzo.ai' }))
vi.mock('../lib/session', () => ({ bearer: () => 'tok-queue-gui', org: () => 'hanzo' }))

const jobs = wireJobs.map((j) => parseWorkflowActivity(j))
const workers = wireFleet.map((w) => fleetWorker(parseWorkflowActivity(w)))
const view = (over: Record<string, unknown> = {}) =>
  createElement(QueueWatch, { jobs, workers, devices: wireDevices, schedules: [], stale: false, refreshed: NOW, navigate: () => {}, ...over } as never)
const slot = (s: string) => document.querySelector(`[data-slot="${s}"]`)

let at: Mounted
afterEach(async () => {
  await at?.done()
  vi.restoreAllMocks()
})

describe('Queue and fleet view', () => {
  test('shows what needs attention first, then the fleet, then the queue as a table', async () => {
    at = await mount()
    await at.draw(view())
    const order = ['queue-attention', 'fleet-strip', 'queue-table'].map((s) => slot(s))
    expect(order.every(Boolean)).toBe(true)
    expect(order[0]!.compareDocumentPosition(order[1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(order[1]!.compareDocumentPosition(order[2]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(slot('attention-job-005')?.textContent).toContain('can never be admitted')
    expect(slot('attention-job-003')?.textContent).toContain('Turned away 640 times')
    expect(slot('fleet-machine-gpu-b')?.textContent).toContain('GPU held by job-001')
    expect(slot('fleet-machine-gpu-c')?.textContent).toContain('Not taking jobs')
    const table = document.querySelector('[role="table"]')!
    expect(table.querySelectorAll('[role="columnheader"]').length).toBe(7)
    expect(table.querySelectorAll('[role="row"]').length).toBe(15)
  })

  test('says nothing needs attention when nothing does', async () => {
    at = await mount()
    await at.draw(view({ jobs: jobs.filter((j) => ['job-001', 'job-010'].includes(j.activityId)) }))
    expect(slot('queue-attention')?.textContent).toContain('Nothing needs attention')
  })

  test('a row opens its panel from the keyboard; a failed log fetch says so and shows nothing', async () => {
    globalThis.fetch = vi.fn(async () => new Response('missing', { status: 404 })) as typeof fetch
    at = await mount()
    await at.draw(view())
    const row = slot('queue-row-job-011') as HTMLElement
    expect(row.getAttribute('tabindex')).toBe('0')
    row.focus()
    expect(document.activeElement).toBe(row)
    await press('Enter')
    const panel = () => slot('queue-job-panel')
    expect(panel()).not.toBeNull()
    expect(panel()?.textContent).toContain('Exit code 52')
    expect(panel()?.textContent).toContain('The command exited with status 52.')
    await vi.waitFor(() => expect(slot('job-log-missing')?.textContent).toBe('Log not available from the cloud yet.'))
    expect(panel()?.querySelector('[data-slot="job-log"]')?.textContent).not.toContain('FLEET')
    await press('Escape')
    await vi.waitFor(() => expect(panel()).toBeNull())
  })

  test('the long inline payload is collapsed until asked for', async () => {
    at = await mount()
    await at.draw(view())
    await tap(slot('queue-row-job-005')!)
    expect(slot('queue-job-panel')?.textContent).toContain('‹inline payload')
    expect(slot('queue-job-panel')?.textContent).not.toContain('QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo')
  })

  test('a fleet card filters the queue to its machine; filters can be cleared', async () => {
    at = await mount()
    await at.draw(view())
    await tap(slot('fleet-machine-mac-a')!)
    expect(document.querySelectorAll('[role="row"][data-slot^="queue-row-"]').length).toBe(3)
    await tap(slot('fleet-machine-mac-a')!)
    expect(document.querySelectorAll('[role="row"][data-slot^="queue-row-"]').length).toBe(14)
  })

  test('loading, error and empty states are drawn for the queue', async () => {
    at = await mount()
    await at.draw(view({ refreshed: null }))
    expect(slot('queue-loading')).not.toBeNull()
    await at.draw(view({ refreshed: null, stale: true, onRetry: () => {} }))
    expect(slot('queue-error')?.textContent).toContain('The queue could not be read.')
    expect(slot('queue-table')).toBeNull()
    await at.draw(view({ jobs: [] }))
    expect(slot('queue-empty')?.textContent).toContain('The queue holds no jobs.')
    await at.draw(view({ devices: null }))
    expect(slot('devices-missing')).not.toBeNull()
  })
})
