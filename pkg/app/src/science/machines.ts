import { isLive, newestPerMachine } from './fleet'
import { phase, queueOf } from './queue'
import { explainReason } from './reasons'
import type { DeviceRecord, FleetWorker, WorkflowActivity } from './types'

export type Problem = 'offline' | 'unlinked' | 'old-daemon' | 'no-runner'

export interface Machine {
  /** The registration's workflow id (the machine's hostname). */
  key: string
  name: string
  deviceId: string | null
  online: boolean
  version: string
  backend: FleetWorker['backend']
  accelerator: string
  memoryBytes: number
  lastSeenMs: number | null
  /** Why the machine is not (fully) taking work; empty when it is. */
  problems: Problem[]
  accepting: boolean
  /** A job was told `gpu_lease_held` here: the GPU lease is held. The cloud does not say by whom. */
  leaseHeld: boolean
  /** Running GPU jobs on the machine now: what most likely holds the lease. */
  gpuJobs: WorkflowActivity[]
  cpuJobs: WorkflowActivity[]
  waiting: number
  /** Free memory a refused job was last told, in GiB. The fleet read carries no live figure. */
  lastFreeGib: number | null
}

const bare = (n: string) => n.trim().toLowerCase().replace(/\.local$/, '')

/** `hanzod/0.6.13` as numbers; null when it has no version in it. */
export function versionOf(raw: string): number[] | null {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(raw)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

export function olderThan(a: string, b: string): boolean {
  const [x, y] = [versionOf(a), versionOf(b)]
  if (!x || !y) return false
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! < y[i]!
  return false
}

export function isCpuOnly(job: WorkflowActivity): boolean {
  return String(job.input?.required_backend ?? '').trim().toUpperCase() === 'CPU'
}

/** The device id or machine name a job is aimed at; null for the shared queue (`any`). */
export function targetOf(job: WorkflowActivity): string | null {
  const host = queueOf(job.taskQueue).host
  const named = typeof job.input?.target === 'string' ? job.input.target : typeof job.input?.target_machine === 'string' ? job.input.target_machine : ''
  const pick = (host && !/^(any|gpu-jobs|runs)$/i.test(host) && !host.startsWith('queue:') ? host : '') || named
  return pick && !/^any$/i.test(pick) ? pick : null
}

export function buildMachines(
  workers: readonly FleetWorker[],
  devices: readonly DeviceRecord[] | null,
  jobs: readonly WorkflowActivity[],
  now: number,
): Machine[] {
  const current = newestPerMachine(workers)
  const live = current.filter((w) => isLive(w, now))
  const newest = live.map((w) => w.version).sort((a, b) => (olderThan(a, b) ? -1 : olderThan(b, a) ? 1 : 0)).at(-1) ?? ''
  const idByName = new Map((devices ?? []).map((d) => [bare(d.name), d.id]))

  const machines = current.map((w): Machine => {
    const online = isLive(w, now)
    const problems: Problem[] = []
    if (!online) problems.push('offline')
    if (w.linked === false) problems.push('unlinked')
    if (online && newest && olderThan(w.version, newest)) problems.push('old-daemon')
    if (w.capabilities.length > 0 && !w.capabilities.includes('hanzod.run')) problems.push('no-runner')
    return {
      key: w.id,
      name: w.hostname,
      deviceId: idByName.get(bare(w.hostname)) ?? null,
      online,
      version: w.version,
      backend: w.backend,
      accelerator: w.accelerator,
      memoryBytes: w.memoryBytes,
      lastSeenMs: w.heartbeatMs,
      problems,
      accepting: online && !problems.includes('unlinked') && !problems.includes('no-runner'),
      leaseHeld: false,
      gpuJobs: [],
      cpuJobs: [],
      waiting: 0,
      lastFreeGib: null,
    }
  })

  const byTarget = new Map<string, Machine>()
  for (const m of machines) {
    byTarget.set(bare(m.name), m)
    if (m.deviceId) byTarget.set(m.deviceId.toLowerCase(), m)
  }
  const reasonAt = new Map<Machine, number>()
  for (const job of jobs) {
    const target = targetOf(job)
    const m = target ? byTarget.get(bare(target)) : undefined
    if (!m) continue
    const p = phase(job)
    if (p === 'running') (isCpuOnly(job) ? m.cpuJobs : m.gpuJobs).push(job)
    if (p === 'queued' || p === 'deferred') {
      m.waiting++
      const reason = explainReason(job.lastBusyReason)
      if (reason?.kind === 'lease') m.leaseHeld = true
      if (reason?.freeGib !== undefined) {
        const at = Date.parse(job.notBefore ?? job.startedTime ?? '') || 0
        if (at >= (reasonAt.get(m) ?? -1)) {
          reasonAt.set(m, at)
          m.lastFreeGib = reason.freeGib
        }
      }
    }
  }
  for (const m of machines) {
    if (m.gpuJobs.length > 0) m.leaseHeld = true
    const started = (j: WorkflowActivity) => Date.parse(j.startedTime ?? '') || 0
    m.gpuJobs.sort((a, b) => started(a) - started(b))
  }
  return machines.sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name))
}

/** The machine a job is aimed at, or null for the shared queue or an unknown id. */
export function machineOf(job: WorkflowActivity, machines: readonly Machine[]): Machine | null {
  const target = targetOf(job)
  if (!target) return null
  const t = bare(target)
  return machines.find((m) => bare(m.name) === t || m.deviceId?.toLowerCase() === t) ?? null
}
