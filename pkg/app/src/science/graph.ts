import { classifyVerdict, verdictLabel, type BenchmarkRecord, type ExperimentRecord, type RunRecord, type StudyRecord } from './types'

export const kinds = ['Product', 'Project', 'System', 'Version', 'Study', 'Claim', 'Experiment',
  'Benchmark', 'Run', 'Agent', 'Dataset', 'Weights', 'Artifact', 'Evidence'] as const
export type EntityKind = typeof kinds[number]
type Entity = { key: string; kind: EntityKind; id: string; label: string; project: string; detail: string }
type Link = { other: string; relation: string; origin: string; outgoing: boolean }
type Relation = 'groups' | 'contains' | 'evaluates' | 'reports' | 'tests' | 'uses' | 'measures'
  | 'includes' | 'produced' | 'cites' | 'extends' | 'ran' | 'version of' | 'references'
export type GraphData = {
  studies: readonly StudyRecord[]
  experiments: readonly ExperimentRecord[]
  benchmarks: readonly BenchmarkRecord[]
  runs: readonly RunRecord[]
}
export function researchGraph(data: GraphData, agent: (by?: string) => string, product?: string) {
  const nodes = new Map<string, Entity>()
  const links = new Map<string, Link[]>()
  const seen = new Set<string>()
  function node(project: string, kind: EntityKind, id: string, label = '', detail = '') {
    const key = JSON.stringify([project, kind, id])
    if (!nodes.has(key) || label || detail) nodes.set(key, { key, project, kind, id, label: label || id, detail })
    return key
  }
  function link(a: string, relation: Relation, b: string, origin: string) {
    const id = JSON.stringify([a, relation, b, origin])
    if (a === b || seen.has(id)) return
    seen.add(id)
    for (const outgoing of [true, false]) {
      const key = outgoing ? a : b
      const list = links.get(key) || []
      list.push({ other: outgoing ? b : a, relation, origin, outgoing })
      links.set(key, list)
    }
  }
  function project(p: string) {
    const key = node(p, 'Project', p)
    if (product) link(node('', 'Product', product), 'groups', key, 'View setting · unverified')
    return key
  }
  for (const b of data.benchmarks) {
    const p = b.project
    const key = node(p, 'Benchmark', b.id, b.title, [b.version, b.metric].filter(Boolean).join(' · '))
    link(project(p), 'contains', key, 'benchmark.project')
    if (b.dataset) link(key, 'uses', node(p, 'Dataset', b.dataset), 'benchmark.dataset')
  }
  for (const s of data.studies) {
    const p = s.project
    const key = node(p, 'Study', s.id, s.title, [s.question, s.limits].filter(Boolean).join(' · '))
    link(project(p), 'contains', key, 'study.project')
    if (s.finding) link(key, 'reports', node(p, 'Claim', 'study:' + s.id, s.finding, 'Reported finding · ' + (s.limits || 'No limits recorded')), 'study.finding')
    for (const id of s.runs || []) link(key, 'includes', node(p, 'Run', id), 'study.runs')
  }
  for (const r of data.runs) {
    const p = r.source_plane === 'hanzod' ? 'local/' + (r.project || 'default') : r.project || 'default'
    const key = node(p, 'Run', r.id, r.id, [r.completion, r.ended || r.when, r.split].filter(Boolean).join(' · '))
    link(project(p), 'contains', key, 'run.project')
    if (r.study) link(key, 'references', node(p, 'Study', r.study), 'run.study')
    if (r.benchmark) link(key, 'measures', node(p, 'Benchmark', r.benchmark), 'run.benchmark')
    if (r.system) {
      const system = node(p, 'System', r.system)
      const version = r.version ? node(p, 'Version', JSON.stringify([r.system, r.version]), r.system + ' · ' + r.version) : system
      if (r.version) link(version, 'version of', system, 'run.system + version')
      link(key, 'evaluates', version, 'run.system')
    }
    const who = agent(r.by)
    if (who) link(node(p, 'Agent', who), 'ran', key, 'run.by')
    if (r.dataset_digest) link(key, 'uses', node(p, 'Dataset', r.dataset_digest), 'run.dataset_digest')
  }
  for (const e of data.experiments) {
    if (e.status === 'retracted' || e.meta?.historical) continue
    const p = e.project
    const m = e.meta || {}
    const key = node(p, 'Experiment', e.id, e.task || e.id, [e.subject, e.status, verdictLabel(classifyVerdict(e))].filter(Boolean).join(' · '))
    link(project(p), 'contains', key, 'experiment.project')
    if (typeof m.product === 'string' && m.product) link(node('', 'Product', m.product), 'contains', key, 'meta.product')
    if (m.study) link(node(p, 'Study', m.study), 'includes', key, 'meta.study')
    if (m.hypothesis || m.hypothesis_id) link(key, 'tests', node(p, 'Claim', m.hypothesis_id ? 'hypothesis:' + m.hypothesis_id : 'experiment:' + e.id, m.hypothesis, 'Hypothesis'), 'meta.hypothesis')
    if (m.conclusion) link(key, 'reports', node(p, 'Claim', 'conclusion:' + e.id, m.conclusion, 'Recorded conclusion · ' + verdictLabel(classifyVerdict(e))), 'meta.conclusion')
    if (m.model_digest) link(key, 'uses', node(p, 'Weights', m.model_digest, '', 'Recorded model digest · HF verification unknown'), 'meta.model_digest')
    if (m.dataset_digest) link(key, 'uses', node(p, 'Dataset', m.dataset_digest), 'meta.dataset_digest')
    for (const field of ['benchmark', 'run_id', 'evidence_uri'] as const) {
      const value = m[field]
      if (typeof value !== 'string' || !value) continue
      const kind = field === 'benchmark' ? 'Benchmark' : field === 'run_id' ? 'Run' : 'Evidence'
      link(key, field === 'evidence_uri' ? 'cites' : 'references', node(p, kind, value), 'meta.' + field)
    }
    for (const id of [m.parent_experiment, ...(Array.isArray(m.parent_ids) ? m.parent_ids : [])]) {
      if (id) link(key, 'extends', node(p, 'Experiment', id), 'meta.parent')
    }
    for (const hash of Object.values(m.artifact_hashes || {})) {
      if (typeof hash === 'string' && hash) link(key, 'produced', node(p, 'Artifact', hash), 'meta.artifact_hashes')
    }
  }
  return { nodes, links }
}
