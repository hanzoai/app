import { requestScienceJson, decodeRun } from './api'
import type { RunRecord } from './types'

export const statuses = ['qualified_verified', 'candidate_consistent', 'unverified_exploratory'] as const
export type Status = (typeof statuses)[number]
export type ModelRun = RunRecord & {
  kind?: string
  qualification_status?: Status
  dimension?: string
  dimension_scores?: Record<string, number>
  protected_dimensions?: string[]
  checkpoint_sha256?: string
  dataset_sha256?: string
  license_partition?: string
  decontam_proof_sha256?: string
  verified_checks?: string[]
  sealed?: boolean
  total_samples?: number
  training_rows?: number
}

// Keep the registry contract in sync with zen/lab/rsi2_orchestrator/dimensions.py.
export function slug(value: unknown): string {
  if (typeof value !== 'string') return ''
  const s = value.trim().toLowerCase()
  return s.length <= 64 && !['none', 'null', 'unknown'].includes(s) &&
    /^[a-z][a-z0-9_-]{0,31}(?:\.[a-z][a-z0-9_-]{0,31}){0,3}$/.test(s) ? s : ''
}

const text = (v: unknown) => typeof v === 'string' ? v : ''
const strings = (v: unknown) => Array.isArray(v) ? v.filter(s => typeof s === 'string') : []
const object = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
const clear = (v: unknown) => v === undefined || (Array.isArray(v) && v.length === 0)
const key = (r: RunRecord) => JSON.stringify([r.project || 'default', r.id])

export function retracted(r: RunRecord) {
  return r.canonical === false || r.revision?.toLowerCase() === 'retracted' || r.completion?.toLowerCase() === 'retracted'
}

// #1458 stamps individual upstream.data entries. Never transfer the status of one
// measurement to another on the strength of a matching run ID or a sidecar alone.
export function decodeScienceRows(response: unknown): ModelRun[] {
  const rows = object(object(response).upstream).data
  if (!Array.isArray(rows)) throw Error('Missing Science run envelope')
  return rows.flatMap(value => {
    const raw = object(value)
    const run = decodeRun(raw)
    if (!run) return []
    const kind = text(raw.kind)
    const ok = clear(raw.anti_forgery_reasons) && (kind === 'eval' || kind === 'dataset')
    const status = ok && raw.qualification_status === 'qualified_verified' && clear(raw.unchecked_claims)
      ? 'qualified_verified' : ok && raw.qualification_status === 'candidate_consistent'
        ? 'candidate_consistent' : 'unverified_exploratory'
    return [{
      ...run, kind, qualification_status: status,
      canonical: run.canonical && raw.retracted !== true && raw.status !== 'retracted',
      dimension: slug(raw.dimension || raw.domain),
      dimension_scores: Object.fromEntries(Object.entries(object(raw.dimension_scores))
        .filter(([k, v]) => slug(k) === k && typeof v === 'number' && Number.isFinite(v))) as Record<string, number>,
      protected_dimensions: strings(raw.protected_dimensions).map(slug).filter(Boolean),
      checkpoint_sha256: text(raw.checkpoint_sha256),
      dataset_sha256: text(raw.dataset_sha256), license_partition: text(raw.license_partition),
      decontam_proof_sha256: text(raw.decontam_proof_sha256), verified_checks: strings(raw.verified_checks),
      sealed: raw.sealed === true, trainable: raw.trainable === true,
      total_samples: typeof raw.total_samples === 'number' ? raw.total_samples : undefined,
      training_rows: typeof raw.training_rows === 'number' ? raw.training_rows : undefined,
    } satisfies ModelRun]
  })
}

export function modelFeed(ledger: readonly RunRecord[], enriched: readonly ModelRun[]) {
  const denied = new Set([...ledger, ...enriched].filter(retracted).map(key))
  const science = new Map(enriched.filter(r => !denied.has(key(r))).map(r => [key(r), r]))
  const fallback = ledger.filter(r => !denied.has(key(r)) && !science.has(key(r)))
    .map((r): ModelRun => ({ ...r, qualification_status: 'unverified_exploratory' }))
  return [...science.values(), ...fallback]
}

export async function readModelFeed(signal: AbortSignal) {
  // A separate dataset read keeps busy eval campaigns from crowding out coverage.
  return Promise.all(['eval', 'dataset'].map(async kind => {
    const result = await requestScienceJson<unknown>('/v1/science/runs', { signal, query: { kind } })
    return decodeScienceRows(result).filter(r => r.kind === kind)
  })).then(pages => pages.flat())
}
