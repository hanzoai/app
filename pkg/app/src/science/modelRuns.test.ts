import { expect, test, vi } from 'vitest'
import { datasetCoverage, domainGroups, snapshots } from './modelProgress'
import { decodeScienceRows, modelFeed, readModelFeed, slug, type ModelRun } from './modelRuns'
import { panel, parseScreen } from './dashboard'

vi.mock('../lib/api', () => ({ api: () => 'https://science.test' }))
vi.mock('../lib/session', () => ({ bearer: () => '', org: () => '' }))

const run = { id: 'one', benchmark: 'test', kind: 'eval', system: 'system', version: 'v1',
  qualification_status: 'qualified_verified', completion: 'complete',
  dimension_scores: { 'science.biology.genomics': 1, 'science.chemistry': 0, 'math': 87 } }
const decode = (...data: object[]) => decodeScienceRows({ upstream: { data } })
const dataset = { id: 'dataset', kind: 'dataset', benchmark: 'science.biology.genomics',
  qualification_status: 'qualified_verified', completion: 'complete', trainable: true,
  decontam_proof_sha256: 'c'.repeat(64), license_partition: 'permissive', dataset_sha256: 'd'.repeat(64),
  verified_checks: ['decontam_artifact_verified'], measures: [{ category: 'all', metric: 'training_rows', value: 100 }] }

test('matches the dimension registry, preserves true zeros and keeps arbitrary axes and nested targets', () => {
  expect(['none', 'a..b', 'science.', 'a.b.c.d.e', '1', '__proto__', 'z'.repeat(33)].map(slug).every(s => !s)).toBe(true)
  expect(slug('Science.Physics')).toBe('science.physics')
  const model = snapshots(decode(run))[0]!
  expect([...model.points.values()].map(p => p.score)).toEqual([1, 0, 87])
  expect(domainGroups([...model.points.keys()])).toEqual(['math', 'science', 'science.biology'])
  const targets = { 'science.biology.genomics': 96 }
  expect(parseScreen({ name: 'Test', panels: [{ ...panel('radar'), targets }] }).panels[0]?.targets).toEqual(targets)
  const dimension_scores = Object.fromEntries(Array.from({ length: 101 }, (_, i) => ['x.v' + i, i]))
  expect(snapshots(decode({ ...run, dimension_scores }))[0]?.points.size).toBe(101)
})

test('uses enriched Science payloads only and does not mix statuses, projects or retractions', () => {
  expect(() => decodeScienceRows({ data: [run] })).toThrow()
  const feed = decode(run, { ...run, id: 'two', qualification_status: 'candidate_consistent' },
    { ...run, id: 'bad', unchecked_claims: ['pending'] }, { ...run, id: 'retracted', revision: 'retracted' },
    { ...run, id: 'bad2', anti_forgery_reasons: ['bad'] }, { ...run, id: 'other', project: 'B' })
  expect(snapshots(feed)).toHaveLength(4)
  expect(snapshots(feed).filter(s => s.status === 'qualified_verified' && s.project === 'default')[0]?.points.get('math')?.run).toBe('one')
  expect(snapshots(modelFeed([{ ...feed[0]!, canonical: false }], decode(run)))).toEqual([])
  expect(modelFeed(decode(run), [])[0]?.qualification_status).toBe('unverified_exploratory')
  expect(snapshots(decode({ ...run, kind: 'training' }))).toEqual([])
  expect(snapshots(decode({ ...run, kind: 'dataset' }))).toEqual([])
})

test('training coverage is partitioned, deduplicated per artifact and excludes holds, missing proofs, other domains and tenants', () => {
  const records = decode(dataset, { ...dataset, id: 'copy' },
    { ...dataset, id: 'extra', license_partition: 'share_alike', dataset_sha256: 'a'.repeat(64) })
  const coverage = datasetCoverage(records, 'default')
  expect(coverage.get('science.biology.genomics')?.size).toBe(2)
  expect(coverage.has('science.biology')).toBe(false)
  for (const change of [{ sealed: true }, { project: 'B' }, { license_partition: 'mixed' }, { verified_checks: [] },
    { decontam_proof_sha256: '0'.repeat(64) }, { qualification_status: 'candidate_consistent' }, { trainable: false },
    { canonical: false }, { measures: [], questions: 100 }, { revision: 'retracted' }]) {
    expect(datasetCoverage(decode({ ...dataset, ...change }), 'default').size).toBe(0)
  }
})

test('reads both server envelopes, excludes raw transport claims and propagates cancellation', async () => {
  const fetch = vi.fn((url: string) => Promise.resolve(new Response(JSON.stringify({
    upstream: { data: [url.includes('kind=eval') ? run : dataset] },
  }))))
  vi.stubGlobal('fetch', fetch)
  try {
    const records: ModelRun[] = await readModelFeed(new AbortController().signal)
    expect(records.map(r => r.kind)).toEqual(['eval', 'dataset'])
    expect(fetch.mock.calls.map(c => c[0])).toEqual(['https://science.test/v1/science/runs?kind=eval',
      'https://science.test/v1/science/runs?kind=dataset'])
  } finally { vi.unstubAllGlobals() }
})

test('withdrawn or superseded records veto other copies of that run in the same project only', () => {
  for (const change of [{ revision: ' SuPeRseDed ' }, { revision: ' retracted ' },
    { completion: 'SUPERSEDED' }, { status: ' Superseded' }, { superseded: true }, { retracted: true }]) {
    const withdrawn = decode({ ...run, ...change }, { ...dataset, ...change })
    expect(snapshots(withdrawn)).toEqual([])
    expect(datasetCoverage(withdrawn, 'default').size).toBe(0)
    expect(modelFeed(withdrawn, decode(run, { ...run, project: 'other' }))).toMatchObject([{ project: 'other' }])
  }
})

test('plots validated dimensions without a benchmark and skips unlabeled or invalid scores', () => {
  const bare = { ...run, benchmark: undefined }
  const [model] = snapshots(decode({ ...bare, measures: [
    { metric: 'accuracy', value: 1 },
    { category: 'science.physics', metric: 'accuracy', value: 0.25 },
    { category: 'science.biology', metric: 'dimension_score', value: 1 },
  ] }))
  expect([...model!.points].map(([key, r]) => [key, r.score])).toEqual([
    ['science.biology.genomics', 1], ['science.chemistry', 0], ['math', 87],
    ['science.physics · accuracy', 25], ['science.biology', 1],
  ])
  expect(snapshots(decode({ ...bare, dimension_scores: { 'a..b': 3, math: '99' },
    measures: [{ category: 'overall', metric: 'accuracy', value: 0.5 }] }))).toEqual([])
  const [measure] = snapshots(decode({ ...bare, dimension_scores: {}, dimension: 'science.physics',
    measures: [{ category: 'all', metric: 'dimension_score', value: 0 }] }))
  expect(measure!.points.get('science.physics')?.score).toBe(0)
})
