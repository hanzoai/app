import { phase } from './queue'
import type { FleetWorker, WorkflowActivity } from './types'

/** A worker whose last heartbeat is older than this is offline (its heartbeat timeout is 120s). */
export const LIVE_WITHIN_MS = 2 * 60_000

function text(v: unknown) {
  return typeof v === 'string' ? v : ''
}

function mib(v: unknown) {
  const m = /^\s*([\d.]+)\s*(gib|mib|gb|mb)?/i.exec(text(v))
  if (!m) return 0
  const n = Number(m[1])
  return /^g/i.test(m[2] ?? '') ? n * 1024 ** 3 : n * 1024 ** 2
}

/** The first accelerator names the backend; no accelerator means the CPU does the work. */
export function backendOf(gpus: readonly { arch?: string; name?: string }[]): Pick<FleetWorker, 'backend' | 'nvfp4' | 'accelerator'> {
  const g = gpus[0]
  if (!g) return { backend: 'CPU', nvfp4: false, accelerator: '' }
  const arch = text(g.arch).toLowerCase()
  const accelerator = text(g.name)
  const sm = /^sm_(\d+)/.exec(arch)
  if (sm) return { backend: 'CUDA', nvfp4: Number(sm[1]) >= 100, accelerator }
  if (/^gfx/.test(arch)) return { backend: 'ROCm', nvfp4: false, accelerator }
  if (arch.startsWith('metal') || /\bapple\b/i.test(accelerator)) return { backend: 'Metal', nvfp4: false, accelerator }
  if (arch === 'vulkan') return { backend: 'Vulkan', nvfp4: false, accelerator }
  return { backend: 'CPU', nvfp4: false, accelerator }
}

/** One `fleet.worker` activity as the card needs it. */
export function fleetWorker(a: WorkflowActivity): FleetWorker {
  const input = a.input ?? {}
  const gpus = Array.isArray(input.gpus) ? (input.gpus as { arch?: string; name?: string; memoryTotal?: string }[]) : []
  const total = typeof input.memory === 'number' && input.memory > 0 ? input.memory : Math.max(0, ...gpus.map((g) => mib(g.memoryTotal)))
  const beat = Date.parse(a.heartbeat ?? '')
  const started = Date.parse(a.startedTime ?? '')
  const link = input.deviceLink && typeof input.deviceLink === 'object' ? (input.deviceLink as Record<string, unknown>) : null
  return {
    id: a.id,
    hostname: text(input.hostname) || a.id,
    ...backendOf(gpus),
    memoryBytes: total,
    heartbeatMs: Number.isFinite(beat) ? beat : null,
    heartbeatTimeoutMs: (a.heartbeatTimeoutSeconds ?? LIVE_WITHIN_MS / 1000) * 1000,
    version: text(input.version),
    closed: Boolean(a.closedTime) || /CANCEL|TERMINATED|COMPLETED|FAILED|TIMED_OUT/.test(a.status.toUpperCase()),
    linked: link ? link.registered === true && link.revoked !== true : null,
    capabilities: Array.isArray(input.capabilities) ? input.capabilities.map(String) : [],
    startedMs: Number.isFinite(started) ? started : null,
  }
}

/** Online means a running record whose last heartbeat is within its own heartbeat timeout. */
export function isLive(w: FleetWorker, now: number) {
  return !w.closed && w.heartbeatMs !== null && now - w.heartbeatMs <= w.heartbeatTimeoutMs
}

/** One record per machine: the newest registration (running ones win over closed ones, then the latest start). */
export function newestPerMachine(workers: readonly FleetWorker[]): FleetWorker[] {
  const rank = (x: FleetWorker) => [x.closed ? 0 : 1, x.startedMs ?? 0, x.heartbeatMs ?? 0]
  const best = new Map<string, FleetWorker>()
  for (const w of workers) {
    const key = w.hostname.trim().toLowerCase()
    const cur = best.get(key)
    if (!cur) {
      best.set(key, w)
      continue
    }
    const [a, b] = [rank(w), rank(cur)]
    const newer = a[0] !== b[0] ? a[0]! > b[0]! : a[1] !== b[1] ? a[1]! > b[1]! : a[2]! > b[2]!
    if (newer) best.set(key, w)
  }
  return [...best.values()]
}

export interface FleetRow {
  worker: FleetWorker
  /** Age of the last heartbeat in ms; null when the worker never reported one. */
  age: number | null
  /** The job this worker holds right now (a running job whose identity is the worker's host). */
  job: WorkflowActivity | null
}

/**
 * Live workers first by default; the silent ones are returned apart so the
 * view can collapse them. A host's other daemons (`dgx-hanzod`) are workers of
 * their own and stay listed under their own heartbeat.
 */
export function fleetRows(workers: readonly FleetWorker[], jobs: readonly WorkflowActivity[], now: number) {
  const running = jobs.filter((j) => phase(j) === 'running')
  const rows = newestPerMachine(workers).map((worker): FleetRow => ({
    worker,
    age: worker.heartbeatMs === null ? null : Math.max(0, now - worker.heartbeatMs),
    job: running.find((j) => j.workerIdentity === worker.hostname) ?? null,
  }))
  const byHost = (a: FleetRow, b: FleetRow) => a.worker.hostname.localeCompare(b.worker.hostname)
  const live = rows.filter((r) => isLive(r.worker, now)).sort(byHost)
  const offline = rows.filter((r) => !isLive(r.worker, now)).sort((a, b) => (a.age ?? Infinity) - (b.age ?? Infinity))
  return { live, offline }
}

export function memoryLabel(bytes: number) {
  return bytes > 0 ? `${Math.round(bytes / 1024 ** 3)} GB` : ''
}
