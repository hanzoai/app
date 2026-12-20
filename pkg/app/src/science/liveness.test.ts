import { expect, test } from 'vitest'
import { fleetWorker, fleetRows, isLive } from './fleet'
import { jobBeat, workerBeat, nextExpiry, stalled, reconcileJobs, reconcileWorkers } from './liveness'
import { lanesOf, queueSnapshot } from './queue'
import type { WorkflowActivity, WorkflowSseEvent } from './types'

const NOW = Date.parse('2026-12-20T01:00:00Z')
const iso = (age: number) => new Date(NOW - age).toISOString()
const job: WorkflowActivity = {
  id: 'a', activityId: 'a', runId: 'r', attempt: 2, taskQueue: 'gpu:node-a', activityType: 'research.bench',
  status: 'ACTIVITY_TASK_STATE_STARTED', workerIdentity: 'node-a', deferCount: 0, lastBusyReason: '',
  startedTime: iso(4 * 86400000), heartbeat: '2026-12-16T06:02:03Z', heartbeatTimeout: '60s',
}
const worker = fleetWorker({ ...job, activityType: 'fleet.worker', input: { hostname: 'node-a' }, heartbeat: iso(5000) })
const event = (namespace = 'gpu-jobs', age = 10): WorkflowSseEvent => ({
  namespace, activityId: 'a', runId: 'r', kind: 'activity.heartbeat', timestamp: iso(age), raw: { at: iso(age) },
})

test('STARTED with a missing lease and expired heartbeat cannot claim a worker or a running lane', () => {
  const view = lanesOf([job], NOW)
  expect(view.running.total).toBe(0)
  expect(view.stalled.total).toBe(1)
  expect(view.stalled.rows[0].detail).toContain('Heartbeat overdue')
  expect(queueSnapshot([job], [], NOW).counts.stalled).toBe(1)
  expect(fleetRows([worker], [job], NOW).live[0].job).toBeNull()
  expect(job.status).toBe('ACTIVITY_TASK_STATE_STARTED')
})

test('lease trumps heartbeat and terminal or deferred lifecycle always wins', () => {
  expect(stalled({ ...job, leaseExpiry: iso(-1) }, NOW)).toBeNull()
  expect(stalled({ ...job, heartbeat: iso(0), leaseExpiry: iso(1) }, NOW)).toBe('lease_expired')
  expect(stalled({ ...job, heartbeat: iso(60_000) }, NOW)).toBeNull()
  expect(stalled({ ...job, heartbeat: iso(60_001) }, NOW)).toBe('heartbeat_overdue')
  expect(stalled({ ...job, heartbeat: iso(7200000), heartbeatTimeout: '2h30m0.5s' }, NOW)).toBeNull()
  for (const status of ['SCHEDULED', 'DEFERRED', 'FAILED', 'COMPLETED', 'CANCELED']) {
    expect(stalled({ ...job, status, leaseExpiry: iso(1) }, NOW)).toBeNull()
  }
  for (const timeout of ['', '0s', '-2s', '60', '5s ', 'INF', 'soon']) {
    expect(stalled({ ...job, heartbeatTimeout: timeout }, NOW)).toBeNull()
  }
  expect(stalled({ ...job, heartbeat: undefined }, NOW)).toBeNull()
})

test('worker freshness matches Cloud and excludes closed and future beats', () => {
  expect(isLive({ ...worker, heartbeatMs: NOW - 90000 }, NOW)).toBe(true)
  expect(isLive({ ...worker, heartbeatMs: NOW - 90001 }, NOW)).toBe(false)
  expect(isLive({ ...worker, heartbeatMs: NOW + 1 }, NOW)).toBe(false)
  expect(isLive({ ...worker, status: 'COMPLETED' }, NOW)).toBe(false)
  expect(isLive({ ...worker, status: 'UNKNOWN' }, NOW)).toBe(false)
})

test('deadline changes require one repaint, no new measurement or synthetic lease', () => {
  const renewal = jobBeat([{ ...job, leaseExpiry: iso(6000) }], event(), NOW)
  expect(renewal[0].leaseExpiry).toBe(iso(6000))
  expect(renewal[0].result).toBeUndefined()
  expect(stalled(renewal[0], NOW)).toBeNull()
  const first = nextExpiry([worker], renewal, NOW)!
  expect(first).toBe(NOW + 59991)
  expect(stalled(renewal[0], first)).toBe('heartbeat_overdue')
  expect(nextExpiry([worker], renewal, first)).toBe(NOW + 85001)
  expect(nextExpiry([worker], renewal, NOW + 90001)).toBeNull()
})

test('future clock skew cannot mask a valid next beat or extend a lease without a known timeout', () => {
  const future = [{ ...worker, heartbeatMs: NOW + 600000 }]
  expect(workerBeat(future, event('fleet'), NOW)[0].heartbeatMs).toBe(NOW - 10)
  expect(reconcileWorkers([worker], future, NOW)).toEqual([worker])
  const noTtl = jobBeat([{ ...job, heartbeatTimeout: undefined, leaseExpiry: iso(6000) }], event(), NOW)
  expect(stalled(noTtl[0], NOW)).toBe('lease_expired')
})

test('replays, different runs and missing server timestamps never revive a job', () => {
  const current = jobBeat([job], event(), NOW)
  for (const ev of [event('gpu-jobs', 11), event('gpu-jobs', -1), event('fleet'),
    { ...event(), runId: 'old' }, { ...event(), raw: {} }, { ...event(), activityId: 'other' }]) {
    expect(jobBeat(current, ev, NOW)).toBe(current)
  }
  const closed = [{ ...job, status: 'COMPLETED' }]
  expect(jobBeat(closed, event(), NOW)).toBe(closed)
  expect(reconcileJobs(closed, current)).toEqual(closed)
  expect(reconcileJobs([{ ...job, attempt: 3 }], current)[0].heartbeatSignalMs).toBeUndefined()
  expect(reconcileJobs([job], current)).toEqual(current)
  const snapshot = { ...job, heartbeat: iso(0), leaseExpiry: iso(-10000) }
  expect(reconcileJobs([snapshot], current)[0]).toBe(snapshot)
})

test('fleet heartbeats cannot change another worker, another run, or completed work', () => {
  const rows = [worker, { ...worker, id: 'b' }]
  const next = workerBeat(rows, event('fleet'), NOW)
  expect(next[0].heartbeatMs).toBe(NOW - 10)
  expect(next[1]).toBe(rows[1])
  expect(workerBeat(next, event('fleet', 11), NOW)).toBe(next)
  expect(workerBeat(next, event(), NOW)).toBe(next)
  expect(workerBeat(next, { ...event('fleet'), runId: 'x' }, NOW)).toBe(next)
  expect(reconcileWorkers(rows, next, NOW)).toEqual(next)
  const closed = [{ ...worker, status: 'COMPLETED' }]
  expect(reconcileWorkers(closed, next)).toEqual(closed)
})
