import { retracted, slug, type ModelRun, type Status } from './modelRuns'

export const goals = new Map([
  ['gpqadiamond', 98], ['terminalbenchscience', 90], ['tbscience', 90],
  ['frontierphysics', 50], ['hlediamond', 85], ['frontiercodeaa', 60],
  ['terminalbench41', 75], ['tb41', 75], ['aaomniscience', 85], ['automationbenchaa', 95],
])

type Reading = { score: number; run: string; time: number; protocol: string; domain: string; protected: boolean }
export type Snapshot = {
  key: string
  label: string
  system: string
  project: string
  status: Status
  time: number
  points: Map<string, Reading>
}

const complete = (r: ModelRun) => !retracted(r) && /^(complete|completed|succeeded)$/i.test(r.completion || '')
const sha = (s?: string) => !!s && /^[0-9a-f]{64}$/.test(s) && !/^0+$/.test(s)
function protocolTag(by = '') {
  if (!by.trim().startsWith('{')) return ''
  try { return JSON.parse(by)?.protocol || '' } catch { return '' }
}

export function snapshots(runs: readonly ModelRun[]) {
  const groups = new Map<string, Snapshot>()
  for (const r of runs) {
    if (!complete(r) || (r.kind && r.kind !== 'eval') || !r.system || !r.benchmark) continue
    if (r.questions && r.answered != null && r.answered !== r.questions) continue
    if (r.measures?.some(m => ['unknown_excluded', 'ranking_disabled'].includes(m.metric) && m.value !== 0)) continue
    const time = Date.parse(r.ended || r.when || '') || 0
    const status = r.source_plane === 'cloud' && r.kind === 'eval' ? r.qualification_status || 'unverified_exploratory' : 'unverified_exploratory'
    const project = r.project || 'default'
    const build = sha(r.checkpoint_sha256) ? r.checkpoint_sha256 : ''
    const version = r.version || build?.slice(0, 12) || r.id
    const key = JSON.stringify([project, r.source_plane, r.system, r.version, version, build, status])
    const protocol = JSON.stringify([project, r.source_plane, r.benchmark, protocolTag(r.by), r.study, r.split, r.dataset_digest,
      r.prompt_digest || r.prompt, r.temperature, r.max_tokens, r.k, r.questions,
      r.store_digest, r.facts_digest, r.embedder, r.reader])
    function record(axis: string, score: number, domain: string, denominator?: number | null) {
      if (!Number.isFinite(score) || score < 0 || score > 100) return
      const group = groups.get(key) || {
        key, system: r.system!, project, status,
        label: [r.system, version, build && r.version && build.slice(0, 12), r.source_plane, project].filter(Boolean).join(' · '),
        time, points: new Map<string, Reading>(),
      }
      const prior = group.points.get(axis)
      if (!prior || time > prior.time || (time === prior.time && r.id > prior.run)) {
        group.points.set(axis, { score, run: r.id, time, protocol: JSON.stringify([protocol, denominator]),
          domain, protected: !!r.protected_dimensions?.includes(domain) })
      }
      group.time = Math.max(group.time, time)
      groups.set(key, group)
    }
    // Registry dimension_scores are percentage points. A score of 1 is not 100%.
    for (const [name, value] of Object.entries(r.dimension_scores || {})) {
      if (slug(name)) record(slug(name), value, slug(name))
    }
    for (const m of r.measures || []) {
      const metric = m.metric.toLowerCase()
      if (!/^(accuracy|acc|pass@1|pass_at_1|pass_rate|exact_match|success_rate|dimension_score)(_(pct|percent))?$/.test(metric)) continue
      const category = m.category && !/^(all|overall)$/i.test(m.category) ? m.category : ''
      const domain = slug(r.dimension) || slug(category) || slug(r.benchmark)
      const dimension = metric.startsWith('dimension_score')
      if (dimension && !domain) continue
      const score = m.value <= 1 && !dimension && !/_(pct|percent)$/.test(metric) ? 100 * m.value : m.value
      const axis = dimension ? domain : [r.benchmark, category, metric].filter(Boolean).join(' · ')
      record(axis, score, domain, m.of)
    }
  }
  return [...groups.values()].sort((a, b) => b.time - a.time || a.key.localeCompare(b.key))
}

export function domainGroups(domains: string[]) {
  const prefixes = new Set<string>()
  for (const domain of domains) {
    const parts = domain.split('.')
    for (let i = 1; i <= Math.max(1, parts.length - 1); i++) {
      if (domain) prefixes.add(parts.slice(0, i).join('.'))
    }
  }
  return [...prefixes].sort()
}

export function datasetCoverage(runs: readonly ModelRun[], project: string) {
  const byDomain = new Map<string, Map<string, { rows: number; partition: string; proof: string; id: string }>>()
  for (const r of runs) {
    if (r.kind !== 'dataset' || r.source_plane !== 'cloud' || r.qualification_status !== 'qualified_verified'
      || !complete(r) || (r.project || 'default') !== project || r.sealed || !r.trainable
      || !sha(r.dataset_sha256) || !sha(r.decontam_proof_sha256)
      || !['permissive', 'share_alike'].includes(r.license_partition || '')
      || !r.verified_checks?.includes('decontam_artifact_verified')) continue
    // Count an artifact once per domain. Never sum parent/child coverage, eval questions or declared corpus sizes.
    const counts = r.measures?.filter(m => ['decontaminated_training_rows', 'training_rows', 'decontaminated_rows'].includes(m.metric)) || []
    if (!counts.length && r.training_rows != null) counts.push({ category: '', metric: 'training_rows', value: r.training_rows })
    for (const { category, value } of counts) {
      const domain = slug(/^(all|overall)$/i.test(category) ? '' : category) || slug(r.dimension) || slug(r.benchmark)
      if (!domain || !Number.isSafeInteger(value) || value < 0) continue
      const data = byDomain.get(domain) ?? new Map()
      if (!data.has(r.dataset_sha256)) data.set(r.dataset_sha256, {
        rows: value, partition: r.license_partition!, proof: r.decontam_proof_sha256!, id: r.id,
      })
      byDomain.set(domain, data)
    }
  }
  return byDomain
}
