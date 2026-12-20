import { expect, test } from 'vitest'
import {
  axisDimensionSlug,
  axisDomainGroup,
  datasetCoverage,
  defaultQualificationFilter,
  discoverDomainGroups,
  formatDatasetCoverage,
  isCanonicalActiveRun,
  matchDatasetCoverage,
  shortAxisLabel,
  snapshots,
} from './modelProgress'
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

test('excludes retracted, superseded, and non-canonical runs automatically', () => {
  const retracted: RunRecord = {
    ...run, id: 'retracted-high', when: '2026-01-05', revision: 'retracted',
    measures: [{ category: 'all', metric: 'accuracy', value: 0.99 }],
  }
  const superseded: RunRecord = {
    ...run, id: 'superseded-high', when: '2026-01-04', revision: 'superseded',
    measures: [{ category: 'all', metric: 'accuracy', value: 0.95 }],
  }
  const nonCanonical: RunRecord = {
    ...run, id: 'non-canonical', when: '2026-01-03', canonical: false,
    measures: [{ category: 'all', metric: 'accuracy', value: 0.97 }],
  }
  expect(isCanonicalActiveRun(run)).toBe(true)
  expect(isCanonicalActiveRun(retracted)).toBe(false)
  expect(isCanonicalActiveRun(superseded)).toBe(false)
  expect(isCanonicalActiveRun(nonCanonical)).toBe(false)

  const rows = snapshots([run, retracted, superseded, nonCanonical])
  expect(rows.length).toBe(1)
  expect(rows[0]?.points.get('math · accuracy')?.run).toBe('first')
  expect(rows[0]?.points.get('math · accuracy')?.score).toBe(80)
})

test('enforces qualification_status tiers and defaults to candidate_plus until verified runs exist', () => {
  const exploratory: RunRecord = {
    ...run, id: 'gw-probe', version: 'v-exp', qualification_status: 'unverified_exploratory',
    measures: [{ category: 'all', metric: 'accuracy', value: 0.98 }],
  }
  const candidate: RunRecord = {
    ...run, id: 'cand-1', version: 'v-cand', qualification_status: 'candidate_consistent',
    measures: [{ category: 'all', metric: 'accuracy', value: 0.84 }],
  }
  const verified: RunRecord = {
    ...run, id: 'ver-1', version: 'v-ver', qualification_status: 'qualified_verified',
    measures: [{ category: 'all', metric: 'accuracy', value: 0.86 }],
  }

  // Without any qualified_verified run, default is candidate_plus (exploratory excluded)
  expect(defaultQualificationFilter([exploratory, candidate])).toBe('candidate_plus')
  const candDefault = snapshots([exploratory, candidate])
  expect(candDefault.map(s => s.label)).toEqual(['zen · v-cand'])
  expect(candDefault[0]?.hasExploratory).toBe(false)
  expect(candDefault[0]?.qualification).toBe('candidate_consistent')

  // Once a qualified_verified run exists, default upgrades to verified
  expect(defaultQualificationFilter([exploratory, candidate, verified])).toBe('verified')
  expect(snapshots([exploratory, candidate, verified], { qualification: 'verified' }).map(s => s.label))
    .toEqual(['zen · v-ver'])
  expect(snapshots([exploratory, candidate, verified], { qualification: 'candidate_plus' }).map(s => s.label))
    .toEqual(['zen · v-cand', 'zen · v-ver'])

  // Exploratory runs appear only under 'all' and are explicitly tagged as exploratory
  const allRows = snapshots([exploratory, candidate, verified], { qualification: 'all' })
  expect(allRows.length).toBe(3)
  const expSnap = allRows.find(s => s.label === 'zen · v-exp')
  expect(expSnap?.hasExploratory).toBe(true)
  expect(expSnap?.qualification).toBe('unverified_exploratory')
  expect(expSnap?.points.get('math · accuracy')?.qualification).toBe('unverified_exploratory')
})

test('supports arbitrary hierarchical N-dim slugs, dynamic domain groups, and collision-safe short labels', () => {
  const ndimRun: RunRecord = {
    id: 'ndim-1',
    system: 'zen-7',
    version: 'ckpt-42',
    benchmark: 'rsi-matrix',
    completion: 'complete',
    qualification_status: 'qualified_verified',
    when: '2026-02-01',
    dimension_scores: {
      'science.physics': 0.82,
      'science.chemistry': 79.5,
      'science.biology.genomics': 0.74,
      math: 0.91,
      coding: 0.88,
      medicine: 0.76,
      economics: 0.72,
      'harness.eval': 0.95,
      'cloud.inference': 0.89,
      'robotics.manipulation': 0.61,
    },
  }
  const measureHierarchical: RunRecord = {
    id: 'ndim-2',
    system: 'zen-7',
    version: 'ckpt-42',
    benchmark: 'suite-x',
    completion: 'complete',
    qualification_status: 'qualified_verified',
    when: '2026-02-02',
    measures: [
      { category: 'science.eval', metric: 'accuracy', value: 0.83 },
      { category: 'law.contracts', metric: 'accuracy', value: 0.77 },
    ],
  }

  const rows = snapshots([ndimRun, measureHierarchical], { qualification: 'verified' })
  expect(rows.length).toBe(1)
  const axes = [...rows[0]!.points.keys()].sort()
  expect(rows[0]!.points.get('science.physics')?.score).toBe(82)
  expect(rows[0]!.points.get('science.chemistry')?.score).toBe(79.5)
  expect(rows[0]!.points.get('science.biology.genomics')?.score).toBe(74)
  expect(rows[0]!.points.get('robotics.manipulation')?.score).toBe(61)
  expect(axisDimensionSlug('suite-x · law.contracts · accuracy')).toBe('law.contracts')
  expect(axisDomainGroup('science.biology.genomics')).toBe('science')
  expect(axisDomainGroup('suite-x · law.contracts · accuracy')).toBe('law')

  // Domain groups are discovered dynamically from live axes (including novel prefixes)
  const groups = discoverDomainGroups(axes)
  expect(groups).toEqual([
    { id: 'cloud', label: 'Cloud', count: 1 },
    { id: 'coding', label: 'Coding', count: 1 },
    { id: 'economics', label: 'Economics', count: 1 },
    { id: 'harness', label: 'Harness', count: 1 },
    { id: 'law', label: 'Law', count: 1 },
    { id: 'math', label: 'Math', count: 1 },
    { id: 'medicine', label: 'Medicine', count: 1 },
    { id: 'robotics', label: 'Robotics', count: 1 },
    { id: 'science', label: 'Science', count: 4 },
  ])

  // Short labels remain readable and disambiguate colliding leaf segments ('eval')
  expect(shortAxisLabel('science.biology.genomics', axes)).toBe('genomics')
  expect(shortAxisLabel('science.physics', axes)).toBe('physics')
  expect(shortAxisLabel('cloud.inference', axes)).toBe('inference')
  expect(shortAxisLabel('harness.eval', axes)).toBe('harness.eval')
  expect(shortAxisLabel('suite-x · science.eval · accuracy', axes)).toBe('science.eval')
})

test('extracts live kind=dataset coverage per axis, ignores retracted/failed datasets, and leaves unfiled axes blank', () => {
  const runs: RunRecord[] = [
    {
      id: 'ds-phys-old',
      kind: 'dataset',
      benchmark: 'science.physics',
      domain: 'science.physics',
      rows: 5000,
      license_partition: 'CC BY 4.0',
      dataset_sha256: 'aaaa111122223333',
      completion: 'complete',
      when: '2026-01-10',
    },
    {
      id: 'ds-phys-new',
      kind: 'dataset',
      benchmark: 'science.physics',
      domain: 'science.physics',
      rows: 15000,
      license_partition: 'CC BY 4.0',
      decontam_proof_sha256: 'deadbeef0123456789abcdef',
      dataset_sha256: 'bbbb444455556666',
      completion: 'complete',
      when: '2026-02-10',
    },
    {
      id: 'ds-phys-retracted',
      kind: 'dataset',
      benchmark: 'science.physics',
      domain: 'science.physics',
      rows: 999999,
      license_partition: 'CC BY 4.0',
      decontam_proof_sha256: 'bad0000000',
      revision: 'retracted',
      completion: 'complete',
      when: '2026-03-10',
    },
    {
      id: 'ds-multi-bio',
      kind: 'dataset',
      benchmark: 'science-bundle',
      license_partition: 'Apache-2.0',
      dataset_sha256: 'cafe998877665544',
      completion: 'complete',
      when: '2026-02-12',
      measures: [
        { category: 'science.biology.genomics', metric: 'rows', value: 8400 },
        { category: 'medicine', metric: 'row_count', value: 4200 },
      ],
    },
    {
      id: 'ds-failed',
      kind: 'dataset',
      benchmark: 'economics',
      domain: 'economics',
      rows: 12000,
      completion: 'failed',
      when: '2026-02-15',
    },
    {
      id: 'model-eval-1',
      system: 'zen-7',
      version: 'v1',
      benchmark: 'ndim',
      completion: 'complete',
      when: '2026-02-16',
      dimension_scores: {
        'science.physics': 0.85,
        'science.biology.genomics': 0.78,
        economics: 0.71,
      },
    },
  ]

  // Dataset runs must never leak into model snapshots
  const snaps = snapshots(runs, { qualification: 'all' })
  expect(snaps.length).toBe(1)
  expect(snaps[0]?.system).toBe('zen-7')

  // Coverage matches live canonical datasets and formats cleanly
  const cov = datasetCoverage(runs)
  const phys = matchDatasetCoverage('science.physics', cov)
  expect(phys?.rows).toBe(15000)
  expect(phys?.decontamVerified).toBe(true)
  expect(formatDatasetCoverage(phys)).toBe('15,000 rows · CC BY 4.0 · decontam verified')

  const genomics = matchDatasetCoverage('science.biology.genomics', cov)
  expect(genomics?.rows).toBe(8400)
  expect(genomics?.decontamVerified).toBe(false)
  expect(formatDatasetCoverage(genomics)).toBe('8,400 rows · Apache-2.0 · sha256:cafe9988')

  const med = matchDatasetCoverage('suite · medicine · accuracy', cov)
  expect(med?.rows).toBe(4200)

  // Failed/unfiled axes have no coverage (no fake data)
  const econ = matchDatasetCoverage('economics', cov)
  expect(econ).toBeUndefined()
  expect(formatDatasetCoverage(econ)).toBe('—')
})
