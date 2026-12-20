import { expect, test } from 'vitest'
import { axisLabels, snapshots } from './modelProgress'
import type { RunRecord } from './types'

const run: RunRecord = {
  id: 'first', system: 'zen', version: 'v1', benchmark: 'math', completion: 'complete',
  when: '2026-01-01', measures: [{ category: 'all', metric: 'accuracy', value: 0.8 }],
}

test('preserves regressions, ignores partial runs and keeps versions separate', () => {
  const next = { ...run, id: 'second', when: '2026-01-02', measures: [{ category: 'all', metric: 'accuracy', value: 0.7 }] }
  const rows = snapshots([next, run, { ...run, version: 'v2' }, { ...run, version: 'v3', completion: 'partial' }])
  expect(rows.length).toBe(2)
  expect(rows[0]?.points.get('math · accuracy')?.score).toBe(70)
})

test('keeps real zeroes, rejects invalid scores and latency, and respects percent units', () => {
  const rows = snapshots([{ ...run, measures: [
    { category: 'a', metric: 'accuracy_pct', value: 1 },
    { category: 'b', metric: 'accuracy', value: 0 },
    { category: 'c', metric: 'accuracy', value: NaN },
    { category: 'd', metric: 'ttft_ms', value: 10 },
  ] }])
  expect(Array.from(rows[0]!.points.values(), p => p.score)).toEqual([1, 0])
})

test('does not merge unversioned runs or mix sources', () => {
  const a = { ...run, version: '' }
  expect(snapshots([a, { ...a, id: 'other' }]).length).toBe(2)
  expect(snapshots([run, { ...run, source_plane: 'hanzod' }]).length).toBe(2)
})

test('short radar labels distinguish same leaves and truncated names on each page', () => {
  const labels = axisLabels(['science.physics', 'science.biology.genomics', 'art.design', 'math.design',
    'chemistry.verylongnameone', 'biology.verylongnametwo', 'quiz · algebra · accuracy', 'quiz · algebra · pass_rate'])
  expect(labels.slice(0, 4)).toEqual(['physics', 'genomics', 'art.design', 'mat.design'])
  expect(labels.every(v => v.length <= 12)).toBe(true)
  expect(new Set(labels).size).toBe(labels.length)
})
