import { expect, it, vi } from 'vitest'
import { scienceUpdates } from './updates'

const event = {
  kind: 'activity.completed',
  namespace: 'gpu-jobs',
  activityId: 'job',
  runId: 'run',
  timestamp: '2026-02-15T00:10:00Z',
  raw: {},
}

const drain = async () => {
  await Promise.resolve()
  await Promise.resolve()
}

it('coalesces a burst into the strongest read, ignores duplicates and foreign namespaces', async () => {
  const refresh = vi.fn(async () => {})
  const u = scienceUpdates({ blocked: () => false, refresh, failed: vi.fn() })
  expect(u.event({ ...event, namespace: 'other' })).toBe(false)
  expect(u.event({ ...event, kind: 'activity.heartbeat' })).toBe(false)
  await drain()
  expect(refresh).not.toHaveBeenCalled()
  for (let i = 0; i < 100; i++) u.event({ ...event, kind: 'activity.started' })
  expect(u.event(event)).toBe(true)
  await drain()
  expect(refresh.mock.calls).toEqual([['results']])
  expect(u.event(event)).toBe(false)
  await drain()
  expect(refresh).toHaveBeenCalledTimes(1)
  expect(u.event({ ...event, runId: 'retry' })).toBe(true)
  u.change('snapshot')
  await drain()
  expect(refresh.mock.calls).toEqual([['results'], ['snapshot']])
  u.close()
})

it('makes one follow-up read for events received during a read', async () => {
  let release!: () => void
  const pending = new Promise<void>((resolve) => { release = resolve })
  const refresh = vi.fn(() => pending)
  const u = scienceUpdates({ blocked: () => false, refresh, failed: vi.fn() })
  u.change('queue')
  await drain()
  for (let i = 0; i < 100; i++) u.change('results')
  expect(refresh.mock.calls).toEqual([['queue']])
  release()
  await drain()
  await drain()
  expect(refresh.mock.calls).toEqual([['queue'], ['results']])
  u.close()
})

it('keeps a dirty flag while hidden and cancels pending reads on unmount', async () => {
  let hidden = true
  const refresh = vi.fn(async () => {})
  const u = scienceUpdates({ blocked: () => hidden, refresh, failed: vi.fn() })
  u.event(event)
  await drain()
  expect(refresh).not.toHaveBeenCalled()
  hidden = false
  u.resume()
  await drain()
  expect(refresh.mock.calls).toEqual([['results']])
  u.change('queue')
  u.close()
  expect(u.event(event)).toBe(false)
  await drain()
  expect(refresh).toHaveBeenCalledTimes(1)
})
