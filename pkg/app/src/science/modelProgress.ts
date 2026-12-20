import type { RunRecord } from './types'

export const goals = new Map([
  ['gpqadiamond', 98], ['terminalbenchscience', 90], ['tbscience', 90],
  ['frontierphysics', 50], ['hlediamond', 85], ['frontiercodeaa', 60],
  ['terminalbench41', 75], ['tb41', 75], ['aaomniscience', 85], ['automationbenchaa', 95],
])

type Reading = { score: number; run: string; time: number; protocol: string }
export type Snapshot = {
  key: string
  label: string
  system: string
  time: number
  points: Map<string, Reading>
}

export function snapshots(runs: readonly RunRecord[]) {
  const groups = new Map<string, Snapshot>()
  for (const r of runs) {
    if (!/^(complete|completed|succeeded)$/i.test(r.completion || '') || !r.system || !r.benchmark) continue
    const time = Date.parse(r.ended || r.when || '') || 0
    // Unversioned evaluations cannot establish a shared checkpoint.
    const version = r.version || r.id
    const key = JSON.stringify([r.project, r.source_plane, r.system, r.version, version])
    const protocol = JSON.stringify([r.project, r.study, r.split, r.dataset_digest,
      r.prompt_digest || r.prompt, r.temperature, r.max_tokens, r.k, r.questions,
      r.store_digest, r.facts_digest, r.embedder, r.reader])
    for (const m of r.measures || []) {
      const metric = m.metric.toLowerCase()
      if (!/^(accuracy|acc|pass@1|pass_at_1|exact_match|success_rate)(_(pct|percent))?$/.test(metric)) continue
      const score = m.value <= 1 && !/_(pct|percent)$/.test(metric) ? 100 * m.value : m.value
      if (!Number.isFinite(score) || score < 0 || score > 100) continue
      const axis = [r.benchmark, m.category && !/^(all|overall)$/i.test(m.category) ? m.category : '', metric].filter(Boolean).join(' · ')
      const group = groups.get(key) || {
        key, system: r.system, label: [r.system, version, r.source_plane].filter(Boolean).join(' · '),
        time, points: new Map<string, Reading>(),
      }
      const prior = group.points.get(axis)
      if (!prior || time > prior.time || (time === prior.time && r.id > prior.run)) {
        group.points.set(axis, { score, run: r.id, time, protocol })
      }
      group.time = Math.max(group.time, time)
      groups.set(key, group)
    }
  }
  return [...groups.values()].sort((a, b) => b.time - a.time || a.key.localeCompare(b.key))
}
