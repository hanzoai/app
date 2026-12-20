// @vitest-environment happy-dom
import { createElement } from 'react'
import { expect, test } from 'vitest'
import { mount, tap } from '../../vitest.real'
import { ModelsTab } from './ModelsTab'
import { decodeScienceRows } from './modelRuns'

test('filters the radar by domain and qualification, shows proof and suppresses cross-protocol overlays', async () => {
  const app = await mount()
  const first = { id: 'run1', kind: 'eval', qualification_status: 'qualified_verified', completion: 'complete',
    benchmark: 'study-a', system: 'example-model', version: 'v1', when: '2026-01-02', split: 'test',
    dimension_scores: { 'science.physics': 61, 'science.chemistry': 0, 'science.biology.genomics': 63, math: 50 } }
  const runs = decodeScienceRows({ upstream: { data: [first,
    { ...first, id: 'run2', version: 'v2', when: '2026-01-01', split: 'dev' },
    { ...first, id: 'run3', system: 'candidate-model', qualification_status: 'candidate_consistent' },
    { ...first, id: 'run4', system: 'draft-model', qualification_status: 'unverified_exploratory' },
    { ...first, id: 'run5', system: 'retracted-model', canonical: false },
    { ...first, id: 'd1', kind: 'dataset', benchmark: 'science.physics', license_partition: 'permissive',
      training_rows: 130, trainable: true, dataset_sha256: 'b'.repeat(64), decontam_proof_sha256: 'a'.repeat(64),
      verified_checks: ['decontam_artifact_verified'] },
  ] } })
  try {
    await app.draw(createElement(ModelsTab, { runs }))
    const box = app.box
    const button = (name: string) => [...box.querySelectorAll('button')].find(b => b.textContent?.startsWith(name))!
    expect(box.textContent).not.toMatch(/candidate-model|draft-model|retracted-model/)
    expect(box.textContent).toContain('130 training rows')
    expect(box.textContent).toContain('permissive')
    expect(box.textContent).toContain('a'.repeat(64))
    expect(box.textContent).toContain('Evaluation settings differ')
    expect(box.querySelectorAll('svg g polygon')).toHaveLength(1)
    const genetics = box.querySelector('svg text[aria-label="science.biology.genomics"]')
    expect(genetics?.textContent).toBe('genomics')
    expect(genetics?.parentElement?.querySelector('title')?.textContent).toBe('science.biology.genomics')
    await tap(button('science'))
    expect(box.querySelectorAll('details')).toHaveLength(3)
    await tap(button('science.biology'))
    expect(box.querySelectorAll('details')).toHaveLength(1)
    expect(box.querySelector('svg')).toBeNull()
    await tap(button('Candidate'))
    expect(box.textContent).toContain('candidate-model')
    expect(box.textContent).not.toContain('example-model')
    await tap(button('Exploratory'))
    expect(box.textContent).toContain('draft-model')
    expect(box.textContent).not.toContain('example-model')
  } finally { await app.done() }
})
