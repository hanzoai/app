import { formatDiagnosticReason } from './queue'

/** What the daemon or the queue said, in a sentence; the raw text stays available beside it. */
export type ReasonKind =
  | 'lease'
  | 'cpu-slots'
  | 'local-lock'
  | 'dev-session'
  | 'research-run'
  | 'gpu-busy'
  | 'memory'
  | 'storage'
  | 'capacity'
  | 'cpu-study'
  | 'other'

export interface Reason {
  kind: ReasonKind
  sentence: string
  raw: string
  /** For a memory refusal: GiB free and GiB needed, as the daemon reported them. */
  freeGib?: number
  needsGib?: number
}

const gib = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} GB`

/** `headroom:memory: 11 GiB available, needs 20 GiB plus 0 GiB headroom`. */
const MEMORY = /(\d+(?:\.\d+)?)\s*GiB available,?\s*needs\s*(\d+(?:\.\d+)?)\s*GiB(?:\s*plus\s*(\d+(?:\.\d+)?)\s*GiB)?/i

export function explainReason(raw: string): Reason | null {
  const text = raw.trim()
  if (!text) return null
  const lower = text.toLowerCase()
  const is = (kind: ReasonKind, sentence: string, extra: Partial<Reason> = {}): Reason => ({ kind, sentence, raw: text, ...extra })

  if (lower.startsWith('gpu_lease_held')) {
    return is('lease', 'Another job holds this machine’s GPU. GPU jobs wait for it; CPU-only jobs start anyway.')
  }
  if (lower.startsWith('cpu_slots_full')) return is('cpu-slots', 'Every CPU slot on the machine is in use.')
  if (lower.startsWith('local_gpu_lock_held')) return is('local-lock', 'A process on the machine itself holds the GPU lock.')
  if (lower.startsWith('active_dev_session')) return is('dev-session', 'Someone is working on the machine in a development session.')
  if (lower.startsWith('active_research_run')) return is('research-run', 'Another research run is active on the machine.')
  if (lower.startsWith('gpu_utilization_high')) return is('gpu-busy', 'The GPU is busier than the machine allows before it starts new work.')
  if (lower.startsWith('outside_cpu_study')) {
    return is('cpu-study', 'This machine is limited to CPU jobs of one study, and this job is outside it.')
  }
  if (lower.startsWith('research_capacity')) return is('capacity', 'The machine is at its research capacity.')
  if (lower.startsWith('capacity:')) return is('capacity', 'The machine has no CPUs or memory scheduled for jobs.')
  if (lower.startsWith('storage_admission')) return is('storage', 'Not enough free disk space on the machine for this job.')

  const mem = MEMORY.exec(text)
  if (mem && (lower.startsWith('headroom') || lower.startsWith('memory_admission'))) {
    const free = Number(mem[1])
    const needs = Number(mem[2])
    const room = Number(mem[3] ?? 0)
    return is(
      'memory',
      `Not enough free memory: ${gib(free)} free, the job needs ${gib(needs)}${room > 0 ? ` plus ${gib(room)} of headroom` : ''}.`,
      { freeGib: free, needsGib: needs },
    )
  }
  if (lower.startsWith('memory_admission') || lower.startsWith('headroom')) {
    return is('memory', 'The machine does not have enough free memory for this job.')
  }
  return { kind: 'other', sentence: formatDiagnosticReason(text).summary, raw: text }
}

export interface Failure {
  sentence: string
  raw: string
  exitCode: number | null
}

/** `task_x (attempt 1): command exited with status 52` as a sentence. */
export function explainFailure(raw: string, exitCode?: number | null): Failure | null {
  const text = raw.trim()
  if (!text) return null
  const body = text.replace(/^task_[^\s(]+\s*(\(attempt \d+\))?:?\s*/i, '').trim()
  const attempt = /\(attempt (\d+)\)/i.exec(text)?.[1]
  const tail = attempt && Number(attempt) > 1 ? ` (attempt ${attempt})` : ''
  const exit = /exited with status (\d+)/i.exec(body)
  if (exit) return { sentence: `The command exited with status ${exit[1]}${tail}.`, raw: text, exitCode: Number(exit[1]) }
  const timed = /timed out after (\d+)s/i.exec(body)
  if (timed) return { sentence: `The job ran past its ${Number(timed[1])} s time limit${tail}.`, raw: text, exitCode: exitCode ?? null }
  const clean = formatDiagnosticReason(body || text).summary
  return { sentence: clean.endsWith('.') ? clean : `${clean}.`, raw: text, exitCode: exitCode ?? null }
}

/** A long inline payload (a base64 script on the command line) folded to a marker. */
export function collapseCommand(command: string): { short: string; full: string; folded: boolean } {
  let folded = false
  const short = command.replace(/[A-Za-z0-9+/=_-]{120,}/g, (blob) => {
    folded = true
    const kb = blob.length / 1024
    return `‹inline payload, ${kb < 1 ? `${blob.length} bytes` : `${kb.toFixed(1)} KB`}›`
  })
  return { short, full: command, folded }
}
