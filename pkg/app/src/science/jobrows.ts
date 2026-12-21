import { isCpuOnly, machineOf, targetOf, type Machine } from './machines'
import { normalizeBackendBadge, phase, queueOf, type BackendBadge } from './queue'
import { explainFailure, explainReason, type Failure, type Reason } from './reasons'
import type { WorkflowActivity } from './types'
import { length } from './when'

export type JobState = 'waiting' | 'running' | 'completed' | 'failed' | 'cancelled' | 'unknown'
export const JOB_STATES: readonly JobState[] = ['waiting', 'running', 'completed', 'failed', 'cancelled']

/** A job turned away this many times is stuck, whatever the reason. */
export const STUCK_DEFERRALS = 100
/** A refusal for memory repeated this often will not clear by itself. */
export const BLOCKED_DEFERRALS = 20
/** A waiting job is stuck once it has waited this many times its time limit, but never less than the floor. */
export const STUCK_LIMIT_FACTOR = 2
export const STUCK_FLOOR_MS = 10 * 60_000

export function jobState(job: WorkflowActivity): JobState {
  switch (phase(job)) {
    case 'queued':
    case 'deferred': return 'waiting'
    case 'running': return 'running'
    case 'completed': return 'completed'
    case 'failed': return 'failed'
    case 'cancelled': return 'cancelled'
    default: return 'unknown'
  }
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null
const ms = (iso?: string) => {
  const t = Date.parse(iso ?? '')
  return Number.isFinite(t) ? t : null
}

export interface LogRef {
  path: string
  sha256: string
  bytes: number | null
}

export interface QueueRow {
  id: string
  job: WorkflowActivity
  state: JobState
  /** Benchmark, else study, else the job id: what a person calls the job. */
  title: string
  study: string
  benchmark: string
  klass: string
  /** Machine name when known, else the target id as given, else `any machine`. */
  target: string
  targetKnown: boolean
  machine: Machine | null
  memoryGb: number | null
  backend: BackendBadge | null
  cpuOnly: boolean
  submitter: string
  /** Waiting or running: time since it started; finished: time since it closed. */
  sinceMs: number | null
  startedMs: number | null
  closedMs: number | null
  timeLimitMs: number | null
  deferCount: number
  reason: Reason | null
  notBeforeMs: number | null
  exitCode: number | null
  durationMs: number | null
  failure: Failure | null
  /** A GPU job that asks to skip the host's idle gate. Normal for CPU-only work. */
  overridesIdleGate: boolean
  log: LogRef | null
}

export function buildRow(job: WorkflowActivity, machines: readonly Machine[], now: number): QueueRow {
  const input = job.input ?? {}
  const state = jobState(job)
  const machine = machineOf(job, machines)
  const target = targetOf(job)
  const started = ms(job.startedTime) ?? ms(job.scheduledTime)
  const closed = ms(job.closedTime)
  const result = job.result && typeof job.result === 'object' ? (job.result as Record<string, unknown>) : {}
  const exit = num(result.exit_code ?? result.exitCode)
  const dur = num(result.duration_ms ?? result.durationMs) ?? (job.durationMs ?? null)
  const limit = num(input.max_compute_seconds) ?? job.timeLimitSeconds ?? null
  const finished = state === 'completed' || state === 'failed' || state === 'cancelled'
  const artifacts = Array.isArray(result.artifacts) ? (result.artifacts as Record<string, unknown>[]) : []
  const logArt = artifacts.find((a) => text(a.path).endsWith('.log') && text(a.sha256))
  const cpuOnly = isCpuOnly(job)
  const klass = text(input.class).toLowerCase() || queueOf(job.taskQueue).klass
  const study = text(input.study_id) || text(input.study)
  const benchmark = text(input.benchmark)
  return {
    id: job.activityId,
    job,
    state,
    title: benchmark || study || job.activityId,
    study,
    benchmark,
    klass,
    target: machine?.name ?? target ?? 'any machine',
    targetKnown: Boolean(machine) || target === null,
    machine,
    memoryGb: num(input.memory_gb ?? input.min_memory_gb),
    backend: normalizeBackendBadge(input.required_backend ?? input.backend),
    cpuOnly,
    submitter: text(input._submitter),
    sinceMs: finished ? (closed === null ? null : Math.max(0, now - closed)) : started === null ? null : Math.max(0, now - started),
    startedMs: started,
    closedMs: closed,
    timeLimitMs: limit === null ? null : limit * 1000,
    deferCount: job.deferCount,
    reason: explainReason(job.lastBusyReason),
    notBeforeMs: ms(job.notBefore),
    exitCode: exit,
    durationMs: dur,
    failure: job.failure ? explainFailure(job.failure, exit) : null,
    overridesIdleGate: !cpuOnly && input.allow_when_busy === true,
    log: logArt ? { path: text(logArt.path), sha256: text(logArt.sha256), bytes: num(logArt.bytes) } : null,
  }
}

export type AttentionKind = 'never' | 'machine' | 'memory' | 'stuck'

export interface Attention {
  kind: AttentionKind
  row: QueueRow
  /** One plain sentence: what is wrong. */
  why: string
  /** One plain sentence: what to change. */
  fix: string
}

const gb = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} GB`
const backendName = (b: BackendBadge) => (b === 'ROCM' ? 'ROCm' : b === 'METAL' ? 'Metal' : b === 'VULKAN' ? 'Vulkan' : b)

/** At most one finding per waiting job, the most serious first. */
export function attentionFor(row: QueueRow): Attention | null {
  if (row.state !== 'waiting') return null
  const m = row.machine
  const say = (kind: AttentionKind, why: string, fix: string): Attention => ({ kind, row, why, fix })

  if (m && row.memoryGb !== null && m.memoryBytes > 0 && row.memoryGb * 1024 ** 3 > m.memoryBytes) {
    const total = m.memoryBytes / 1024 ** 3
    return say(
      'never',
      `Asks for ${gb(row.memoryGb)}, but ${m.name} has ${gb(Math.round(total))} in total, so it can never be admitted there.`,
      `Send it to a machine with at least ${gb(row.memoryGb)}; keep the request at its real peak.`,
    )
  }
  if (m && row.backend && row.backend !== 'CPU' && m.backend.toUpperCase() !== row.backend) {
    return say(
      'never',
      `Needs ${backendName(row.backend)}, but ${m.name} runs ${m.backend}, so it can never be admitted there.`,
      `Send it to a ${backendName(row.backend)} machine, or drop the backend requirement if any will do.`,
    )
  }
  if (m && !m.accepting) {
    const why = m.problems.includes('offline')
      ? `${m.name} is offline, so nothing there takes this job.`
      : m.problems.includes('unlinked')
        ? `${m.name} is not linked to the account, so it does not take work.`
        : `${m.name} does not run jobs.`
    return say('machine', why, 'Bring the machine back or link it, or send the job to another machine.')
  }
  if (m && m.problems.includes('old-daemon') && row.deferCount === 0 && (row.sinceMs ?? 0) > STUCK_FLOOR_MS) {
    return say(
      'machine',
      `${m.name} runs an older daemon (${m.version.replace(/^hanzod\//, '')}) and has not offered this job a lease.`,
      'Update the daemon on that machine, or send the job to another machine.',
    )
  }
  const r = row.reason
  if (r?.kind === 'memory' && r.needsGib !== undefined && r.freeGib !== undefined && r.needsGib > r.freeGib && row.deferCount >= BLOCKED_DEFERRALS) {
    return say(
      'memory',
      `Needs ${gb(r.needsGib)} but ${row.target} reports ${gb(r.freeGib)} free, and it has been turned away ${row.deferCount} times. A loaded model can hold that memory for good.`,
      `Free memory on ${row.target} (unload the model) or send it to a machine with room; do not lower the request below the real peak.`,
    )
  }
  const limitWait = row.timeLimitMs !== null ? Math.max(STUCK_FLOOR_MS, row.timeLimitMs * STUCK_LIMIT_FACTOR) : STUCK_FLOOR_MS * 6
  const waited = row.sinceMs ?? 0
  if (row.deferCount >= STUCK_DEFERRALS || (row.deferCount > 0 && waited > limitWait)) {
    const holder = m?.gpuJobs[0]
    const lease = r?.kind === 'lease'
    return say(
      'stuck',
      `Turned away ${row.deferCount} times in ${length(waited)}${r ? `: ${r.sentence.replace(/\.$/, '')}` : ''}.`,
      lease
        ? `Wait for ${holder ? `the running GPU job (${holder.activityId})` : 'the job holding the GPU'}${m ? ` on ${m.name}` : ''} to finish, or send this job to another machine.`
        : r?.kind === 'cpu-study'
          ? 'Send it to a machine that takes this study’s jobs, or submit it under the study that machine runs.'
          : 'Check the reason above, or send the job to another machine.',
    )
  }
  return null
}

export function attentionList(rows: readonly QueueRow[]): Attention[] {
  const order: Record<AttentionKind, number> = { never: 0, machine: 1, memory: 2, stuck: 3 }
  return rows
    .map((r) => attentionFor(r))
    .filter((a): a is Attention => a !== null)
    .sort((a, b) => order[a.kind] - order[b.kind] || b.row.deferCount - a.row.deferCount || (b.row.sinceMs ?? 0) - (a.row.sinceMs ?? 0))
}

const STATE_ORDER: Record<JobState, number> = { running: 0, waiting: 1, failed: 2, completed: 3, cancelled: 4, unknown: 5 }

/** Running first, then waiting (oldest first: it has waited longest), then finished newest first. */
export function sortRows(rows: readonly QueueRow[]): QueueRow[] {
  return [...rows].sort((a, b) => {
    if (STATE_ORDER[a.state] !== STATE_ORDER[b.state]) return STATE_ORDER[a.state] - STATE_ORDER[b.state]
    const d = (a.sinceMs ?? 0) - (b.sinceMs ?? 0)
    return a.state === 'running' || a.state === 'waiting' ? -d : d
  })
}
