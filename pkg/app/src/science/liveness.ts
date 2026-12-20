import type { FleetWorker, WorkflowActivity, WorkflowSseEvent } from './types'

/** Same freshness window as the worker views in Compute, CLI and MCP. */
export const LIVE_WITHIN_MS = 90_000

const units: Record<string, number> = { h: 3600000, m: 60000, s: 1000, ms: 1, us: .001, 'µs': .001, 'μs': .001, ns: .000001 }

/** Positive Go durations only. A missing contract never implies a deadline. */
function timeoutMs(value = '') {
  if (value.length > 128) return null
  let rest = value.replace(/^\+/, '')
  let total = 0
  while (rest) {
    const match = /^(\d+(?:\.\d*)?|\.\d+)(ms|us|µs|μs|ns|s|m|h)/.exec(rest)
    if (!match) return null
    total += Number(match[1]) * units[match[2]]
    rest = rest.slice(match[0].length)
  }
  return total > 0 && total <= 9223372036854.775 ? total : null
}

export function started(job: WorkflowActivity) {
  return /^(?:ACTIVITY_TASK_STATE_)?(?:STARTED|RUNNING)$/i.test(job.status)
}

/** Timestamps here describe liveness only. Never synthesize a claim or outcome. */
export function jobDeadline(job: WorkflowActivity) {
  if (!started(job)) return null
  const ttl = timeoutMs(job.heartbeatTimeout)
  if (job.leaseExpiry && (job.heartbeatSignalMs === undefined || ttl === null)) {
    const at = Date.parse(job.leaseExpiry)
    return Number.isFinite(at) ? { at, reason: 'lease_expired' as const } : null
  }
  const last = job.heartbeatSignalMs ?? Date.parse(job.heartbeat ?? '')
  return Number.isFinite(last) && ttl !== null ? { at: last + ttl, reason: 'heartbeat_overdue' as const } : null
}

export function stalled(job: WorkflowActivity, now: number) {
  const due = jobDeadline(job)
  return due && now > due.at ? due.reason : null
}

export function workerRegistered(w: FleetWorker) {
  return /^(?:ACTIVITY_TASK_STATE_)?(?:STARTED|SCHEDULED)$/i.test(w.status ?? '')
}

// Use the server timestamp. Receipt time would revive old packets after a reconnect.
function beat(ev: WorkflowSseEvent, ns: string, now: number) {
  if (ev.kind !== 'activity.heartbeat' || ev.namespace !== ns || !ev.activityId || !ev.runId) return null
  const raw = ev.raw.at ?? ev.raw.timestamp ?? ev.raw.time
  const at = typeof raw === 'string' ? Date.parse(raw) : NaN
  return Number.isFinite(at) && at <= now ? at : null
}

export function workerBeat(rows: FleetWorker[], ev: WorkflowSseEvent, now: number) {
  const at = beat(ev, 'fleet', now)
  if (at === null) return rows
  const index = rows.findIndex(w => w.id === ev.activityId && w.runId === ev.runId)
  const worker = rows[index]
  if (!worker || !workerRegistered(worker)) return rows
  if (worker.heartbeatMs !== null && worker.heartbeatMs <= now && worker.heartbeatMs >= at) return rows
  const next = rows.slice()
  next[index] = { ...worker, heartbeatMs: at }
  return next
}

export function jobBeat(rows: WorkflowActivity[], ev: WorkflowSseEvent, now: number) {
  const at = beat(ev, 'gpu-jobs', now)
  if (at === null) return rows
  const index = rows.findIndex(j => j.activityId === ev.activityId && j.runId === ev.runId)
  const job = rows[index]
  if (!job || !started(job)) return rows
  const last = job.heartbeatSignalMs ?? Date.parse(job.heartbeat ?? job.startedTime ?? '')
  if (Number.isFinite(last) && last <= now && last >= at) return rows
  // Preserve the last reported lease. A signal can extend displayed freshness
  // only when the job declares a heartbeat timeout.
  const next = rows.slice()
  next[index] = { ...job, heartbeatSignalMs: at }
  return next
}

// An event can arrive while a snapshot is in flight. Preserve a newer signal
// only for the same run and attempt. The snapshot always owns lifecycle state.
export function reconcileJobs(jobs: WorkflowActivity[], prev: WorkflowActivity[]) {
  const signals = new Map(prev.filter(j => j.heartbeatSignalMs !== undefined)
    .map(j => [JSON.stringify([j.activityId, j.runId, j.attempt]), j.heartbeatSignalMs]))
  if (!signals.size) return jobs
  return jobs.map(job => {
    const signal = signals.get(JSON.stringify([job.activityId, job.runId, job.attempt]))
    const last = Date.parse(job.heartbeat ?? job.startedTime ?? '')
    return signal !== undefined && started(job) && (!Number.isFinite(last) || signal > last)
      ? { ...job, heartbeatSignalMs: signal } : job
  })
}

export function reconcileWorkers(workers: FleetWorker[], prev: FleetWorker[], now = Date.now()) {
  const last = new Map(prev.map(w => [JSON.stringify([w.id, w.runId]), w.heartbeatMs]))
  return workers.map(w => {
    const at = last.get(JSON.stringify([w.id, w.runId]))
    return at != null && at <= now && at > (w.heartbeatMs ?? -Infinity) && workerRegistered(w)
      ? { ...w, heartbeatMs: at } : w
  })
}

/** One local repaint when the next known deadline passes. No network requests. */
export function nextExpiry(workers: readonly FleetWorker[], jobs: readonly WorkflowActivity[], now: number) {
  let next = Infinity
  for (const worker of workers) {
    if (worker.heartbeatMs === null || !workerRegistered(worker) || worker.heartbeatMs > now) continue
    const at = worker.heartbeatMs + LIVE_WITHIN_MS
    if (at >= now) next = Math.min(next, at)
  }
  for (const job of jobs) {
    const due = jobDeadline(job)
    if (due && due.at >= now) next = Math.min(next, due.at)
  }
  return Number.isFinite(next) ? Math.floor(next) + 1 : null
}
