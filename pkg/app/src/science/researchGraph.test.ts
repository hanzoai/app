import { expect, test } from 'vitest'
import { researchGraph, type GraphData } from './researchGraph'

const records = {
  studies: [{ project: 'a', id: 's', finding: 'Reported gain', runs: ['r'] }],
  runs: [{ project: 'a', id: 'r', system: 'zen', version: 'v7', benchmark: 'math' },
    { project: 'b', id: 'r', system: 'zen', benchmark: 'math' }],
  experiments: [{ project: 'a', id: 'e', meta: { study: 's', hypothesis: 'Better accuracy', run_id: 'r',
    model_digest: 'hash', evidence_uri: 'receipt', verdict: 'inconclusive' } }],
  benchmarks: [],
} as unknown as GraphData

test('isolates projects and makes recorded links navigable in both directions', () => {
  const { nodes, links } = researchGraph(records, () => 'scientist')
  const runs = [...nodes.values()].filter(n => n.kind === 'Run')
  expect(runs.length).toBe(2)
  for (const r of runs) {
    for (const edge of links.get(r.key) || []) {
      expect(nodes.get(edge.other)?.project).toBe(r.project)
      expect(links.get(edge.other)?.some(e => e.other === r.key && e.outgoing !== edge.outgoing)).toBe(true)
    }
  }
})
test('distinguishes hypotheses and findings and never promotes citations to proof', () => {
  const { nodes, links } = researchGraph(records, () => '')
  expect([...nodes.values()].filter(n => n.kind === 'Claim').length).toBe(2)
  expect([...nodes.values()].some(n => n.kind === 'Product')).toBe(false)
  const evidence = [...nodes.values()].find(n => n.kind === 'Evidence')!
  expect(links.get(evidence.key)?.map(e => e.relation)).toEqual(['cites'])
})
test('keeps product grouping explicit and labeled', () => {
  const { nodes, links } = researchGraph(records, () => '', 'Zen')
  const product = [...nodes.values()].find(n => n.kind === 'Product')!
  expect(links.get(product.key)?.every(e => e.origin === 'View setting · unverified')).toBe(true)
})
