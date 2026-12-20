import type { QualificationStatus, RunRecord } from './types'

export const goals = new Map([
  ['gpqadiamond', 98], ['terminalbenchscience', 90], ['tbscience', 90],
  ['frontierphysics', 50], ['hlediamond', 85], ['frontiercodeaa', 60],
  ['terminalbench41', 75], ['tb41', 75], ['aaomniscience', 85], ['automationbenchaa', 95],
])

export type QualificationFilter = 'verified' | 'candidate_plus' | 'all'

export type Reading = {
  score: number
  run: string
  time: number
  protocol: string
  qualification?: QualificationStatus
  dimension?: string
}

export type Snapshot = {
  key: string
  label: string
  system: string
  time: number
  qualification?: QualificationStatus
  hasExploratory: boolean
  points: Map<string, Reading>
}

export interface DomainGroup {
  id: string
  label: string
  count: number
}

export interface DatasetCoverage {
  axis: string
  rows: number
  licensePartition?: string
  decontamProofSha256?: string
  datasetSha256?: string
  decontamVerified: boolean
  runId: string
  time: number
}

const RETRACTED_RE = /^(retracted|superseded)$/i
const COMPLETE_RE = /^(complete|completed|succeeded)$/i
const DATASET_INACTIVE_RE = /^(failed|error|cancelled|canceled|partial|running|pending)$/i
const SCORE_METRIC_RE = /^(accuracy|acc|pass@1|pass_at_1|exact_match|success_rate)(_(pct|percent))?$/
const ROW_METRIC_RE = /^(rows|row_count|examples|samples|items)$/i

export function isCanonicalActiveRun(r: RunRecord): boolean {
  if (r.canonical === false) return false
  if (RETRACTED_RE.test((r.revision || '').trim())) return false
  return true
}

export function isDatasetRun(r: RunRecord): boolean {
  return (r.kind || '').trim().toLowerCase() === 'dataset'
}

export function matchesQualification(
  status: QualificationStatus | undefined,
  filter: QualificationFilter,
): boolean {
  if (filter === 'verified') return status === 'qualified_verified'
  if (filter === 'candidate_plus') return status !== 'unverified_exploratory'
  return true
}

function summarizeQualification(points: ReadonlyMap<string, Reading>): {
  qualification?: QualificationStatus
  hasExploratory: boolean
} {
  let hasExploratory = false
  let hasCandidate = false
  let allVerified = points.size > 0
  for (const p of points.values()) {
    if (p.qualification === 'unverified_exploratory') {
      hasExploratory = true
      allVerified = false
    } else if (p.qualification === 'candidate_consistent') {
      hasCandidate = true
      allVerified = false
    } else if (p.qualification !== 'qualified_verified') {
      allVerified = false
    }
  }
  if (hasExploratory) return { qualification: 'unverified_exploratory', hasExploratory: true }
  if (allVerified) return { qualification: 'qualified_verified', hasExploratory: false }
  if (hasCandidate) return { qualification: 'candidate_consistent', hasExploratory: false }
  return { qualification: undefined, hasExploratory: false }
}

export function snapshots(
  runs: readonly RunRecord[],
  options?: { qualification?: QualificationFilter },
): Snapshot[] {
  const filter = options?.qualification ?? 'candidate_plus'
  const groups = new Map<string, Snapshot>()
  for (const r of runs) {
    if (!isCanonicalActiveRun(r) || isDatasetRun(r)) continue
    if (!matchesQualification(r.qualification_status, filter)) continue
    if (!COMPLETE_RE.test(r.completion || '') || !r.system) continue
    const hasDimensionScores = Boolean(r.dimension_scores && Object.keys(r.dimension_scores).length > 0)
    const hasCategorizedMeasures = Boolean(
      r.measures?.some(m => m.category && !/^(all|overall)$/i.test(m.category.trim())),
    )
    if (!r.benchmark && !hasDimensionScores && !hasCategorizedMeasures) continue
    const time = Date.parse(r.ended || r.when || '') || 0
    // Unversioned evaluations cannot establish a shared checkpoint.
    const version = r.version || r.id
    const key = JSON.stringify([r.project, r.source_plane, r.system, r.version, version])
    const protocol = JSON.stringify([r.project, r.study, r.split, r.dataset_digest,
      r.prompt_digest || r.prompt, r.temperature, r.max_tokens, r.k, r.questions,
      r.store_digest, r.facts_digest, r.embedder, r.reader])

    const recordPoint = (axis: string, score: number, dimension?: string) => {
      if (!axis || !Number.isFinite(score) || score < 0 || score > 100) return
      const group = groups.get(key) || {
        key,
        system: r.system!,
        label: [r.system, version, r.source_plane].filter(Boolean).join(' · '),
        time,
        qualification: undefined,
        hasExploratory: false,
        points: new Map<string, Reading>(),
      }
      const prior = group.points.get(axis)
      if (!prior || time > prior.time || (time === prior.time && r.id > prior.run)) {
        group.points.set(axis, {
          score,
          run: r.id,
          time,
          protocol,
          ...(r.qualification_status ? { qualification: r.qualification_status } : {}),
          ...(dimension ? { dimension } : {}),
        })
      }
      group.time = Math.max(group.time, time)
      groups.set(key, group)
    }

    for (const m of r.measures || []) {
      const metric = m.metric.toLowerCase()
      if (!SCORE_METRIC_RE.test(metric)) continue
      const score = m.value <= 1 && !/_(pct|percent)$/.test(metric) ? 100 * m.value : m.value
      const category = m.category && !/^(all|overall)$/i.test(m.category) ? m.category.trim() : ''
      if (!r.benchmark && !category) continue
      const axis = [r.benchmark, category, metric].filter(Boolean).join(' · ')
      recordPoint(axis, score, category || r.benchmark)
    }

    if (r.dimension_scores) {
      for (const [rawDim, rawVal] of Object.entries(r.dimension_scores)) {
        const dim = rawDim.trim()
        if (!dim || typeof rawVal !== 'number' || !Number.isFinite(rawVal)) continue
        const score = rawVal <= 1 ? 100 * rawVal : rawVal
        recordPoint(dim, score, dim)
      }
    }
  }

  for (const group of groups.values()) {
    const summary = summarizeQualification(group.points)
    group.qualification = summary.qualification
    group.hasExploratory = summary.hasExploratory
  }

  return [...groups.values()].sort((a, b) => b.time - a.time || a.key.localeCompare(b.key))
}

export function defaultQualificationFilter(runs: readonly RunRecord[]): QualificationFilter {
  return snapshots(runs, { qualification: 'verified' }).length > 0 ? 'verified' : 'candidate_plus'
}

export function axisDimensionSlug(axis: string): string {
  const parts = axis.split(' · ').map(p => p.trim()).filter(Boolean)
  if (parts.length >= 3) return parts[1]!
  return parts[0] || axis.trim()
}

export function axisDomainGroup(axis: string): string {
  const slug = axisDimensionSlug(axis).toLowerCase()
  return (slug.split(/[./:]/)[0] || slug).trim()
}

export function formatDomainLabel(group: string): string {
  return group
    .trim()
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

export function discoverDomainGroups(axes: readonly string[]): DomainGroup[] {
  const counts = new Map<string, number>()
  for (const axis of axes) {
    const group = axisDomainGroup(axis)
    if (!group) continue
    counts.set(group, (counts.get(group) || 0) + 1)
  }
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, count]) => ({ id, label: formatDomainLabel(id), count }))
}

function axisLeaf(axis: string): string {
  const slug = axisDimensionSlug(axis)
  const segs = slug.split('.').filter(Boolean)
  return segs[segs.length - 1] || slug
}

export function shortAxisLabel(axis: string, siblings: readonly string[] = []): string {
  const slug = axisDimensionSlug(axis)
  const segs = slug.split('.').filter(Boolean)
  const leaf = segs[segs.length - 1] || slug
  const leafKey = leaf.toLowerCase()
  const collides = siblings.some(other => other !== axis && axisLeaf(other).toLowerCase() === leafKey)
  let label = leaf
  if (collides) {
    if (segs.length >= 2) {
      const parent = segs[segs.length - 2]!
      const full = `${parent}.${leaf}`
      label = full.length <= 13 ? full : `${parent.slice(0, 3)}.${leaf}`
    } else if (axis.includes(' · ')) {
      const bench = axis.split(' · ')[0]!.trim()
      const full = `${bench}.${leaf}`
      label = full.length <= 13 ? full : `${bench.slice(0, 4)}.${leaf}`
    }
  }
  return label.length <= 13 ? label : `${label.slice(0, 12)}…`
}

export function datasetCoverage(runs: readonly RunRecord[]): Map<string, DatasetCoverage> {
  const coverage = new Map<string, DatasetCoverage>()
  for (const r of runs) {
    if (!isDatasetRun(r) || !isCanonicalActiveRun(r)) continue
    if (r.completion && DATASET_INACTIVE_RE.test(r.completion.trim())) continue
    const time = Date.parse(r.ended || r.when || '') || 0
    const licensePartition = (r.license_partition || '').trim() || undefined
    const decontamProofSha256 = (r.decontam_proof_sha256 || '').trim() || undefined
    const datasetSha256 = (r.dataset_sha256 || r.dataset_digest || '').trim() || undefined
    const decontamVerified = Boolean(decontamProofSha256)

    const recordAxis = (rawAxis: string, rows: number) => {
      const axis = rawAxis.trim().toLowerCase()
      if (!axis || !Number.isFinite(rows) || rows < 0) return
      const prior = coverage.get(axis)
      if (!prior || time > prior.time || (time === prior.time && r.id > prior.runId)) {
        coverage.set(axis, {
          axis,
          rows: Math.round(rows),
          ...(licensePartition ? { licensePartition } : {}),
          ...(decontamProofSha256 ? { decontamProofSha256 } : {}),
          ...(datasetSha256 ? { datasetSha256 } : {}),
          decontamVerified,
          runId: r.id,
          time,
        })
      }
    }

    let recordedPerCategory = false
    let overallRows: number | undefined
    for (const m of r.measures || []) {
      if (!ROW_METRIC_RE.test((m.metric || '').trim())) continue
      if (!Number.isFinite(m.value) || m.value < 0) continue
      const cat = (m.category || '').trim()
      if (cat && !/^(all|overall)$/i.test(cat)) {
        recordAxis(cat, m.value)
        recordedPerCategory = true
      } else if (overallRows === undefined) {
        overallRows = m.value
      }
    }

    const topAxis = (r.dimension || r.domain || r.benchmark || '').trim()
    const topRows =
      typeof r.rows === 'number' && Number.isFinite(r.rows) ? r.rows
        : typeof r.row_count === 'number' && Number.isFinite(r.row_count) ? r.row_count
          : typeof r.questions === 'number' && Number.isFinite(r.questions) ? r.questions
            : overallRows
    if (topAxis && topRows !== undefined && (!recordedPerCategory || r.rows != null || r.row_count != null)) {
      recordAxis(topAxis, topRows)
    }
  }
  return coverage
}

export function matchDatasetCoverage(
  axis: string,
  coverage: ReadonlyMap<string, DatasetCoverage>,
): DatasetCoverage | undefined {
  const slug = axisDimensionSlug(axis).toLowerCase()
  const direct = coverage.get(slug)
  if (direct) return direct
  const parts = axis.split(' · ').map(p => p.trim().toLowerCase()).filter(Boolean)
  if (parts.length >= 2 && parts[0]) {
    const byBench = coverage.get(parts[0])
    if (byBench) return byBench
  }
  return undefined
}

export function formatDatasetCoverage(cov?: DatasetCoverage): string {
  if (!cov) return '—'
  const parts = [
    cov.rows > 0 ? `${cov.rows.toLocaleString('en-US')} rows` : '',
    cov.licensePartition || '',
    cov.decontamVerified
      ? 'decontam verified'
      : cov.datasetSha256
        ? `sha256:${cov.datasetSha256.slice(0, 8)}`
        : '',
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(' · ') : '—'
}
