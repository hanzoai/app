'use client'

import { useMemo, useState } from 'react'
import { parseScientistBy } from './api'
import { kinds, researchGraph, type GraphData } from './researchGraph'
import type { Panel } from './dashboard'

export function ResearchGraph({ data, config }: { data: GraphData; config: Panel }) {
  const graph = useMemo(() => researchGraph(data, by => {
    const who = parseScientistBy(by)
    return who.kind === 'scientist/v1' ? who.agentId : ''
  }, config.product), [data.runs, data.experiments, data.studies, data.benchmarks, config.product])
  const [trail, visit] = useState<string[]>([])
  const [kind, choose] = useState(config.focus || '')
  const [search, query] = useState(config.filter)
  const [offset, page] = useState(0)
  const nodes = [...graph.nodes.values()]
  const matches = nodes.filter(n => (!kind || n.kind === kind) &&
    [n.label, n.id, n.project, n.detail].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const root = graph.nodes.get(trail[trail.length - 1] || '') || matches[0]
  const edges = root ? graph.links.get(root.key) || [] : []
  const start = offset >= edges.length ? 0 : offset
  const reset = () => { visit([]); page(0) }
  const open = (key: string) => {
    visit([...(trail.length ? trail : root ? [root.key] : []), key].slice(-40))
    page(0)
  }
  return <div data-slot="research-graph">
    <div className="sd-flex">
      <select aria-label="Entity type" value={kind} onChange={e => { choose(e.target.value); reset() }}>
        <option value="">All types</option>
        {kinds.map(k => <option key={k} value={k}>{k} ({nodes.filter(n => n.kind === k).length})</option>)}
      </select>
      <input aria-label="Search graph" placeholder="Search claims, models, IDs…" value={search}
        onChange={e => { query(e.target.value); reset() }} />
      <button disabled={!trail.length} onClick={() => { visit(trail.slice(0, -1)); page(0) }}>← Back</button>
    </div>
    <small>{matches.length} matches · {graph.nodes.size} entities in loaded records</small>
    {matches.length > 0 && <select style={{ width: '100%' }} aria-label="Jump to entity" value=""
      onChange={e => open(e.target.value)}>
      <option disabled value="">Choose a starting point</option>
      {matches.slice(0, 200).map(n => <option key={n.key} value={n.key}>{n.kind} · {n.label} · {n.project}</option>)}
    </select>}
    {matches.length > 200 && <small>Showing first 200 matches. Narrow your search to see more.</small>}
    {!root ? <p>No matching entities.</p> : <>
      <div style={{ borderRadius: 12, background: '#16ac9115', padding: 16, marginTop: 14, border: '1px solid #16ac9177' }}>
        <small>{root.kind} · {root.project} · {edges.length} relationships</small>
        <div><strong>{root.label}</strong></div>
        {root.label !== root.id && <small>{root.id}</small>}
        {root.detail && <div>{root.detail}</div>}
      </div>
      <div style={{ borderLeft: '1px solid #8886', marginLeft: 14, paddingLeft: 12 }}>
        {edges.slice(start, start + config.limit).map((edge, i) => {
          const n = graph.nodes.get(edge.other)!
          return <button key={i} onClick={() => open(n.key)}
            style={{ display: 'block', margin: '10px 0', width: '100%', textAlign: 'left' }}>
            <small>{edge.outgoing ? '→ ' : '← '}{edge.relation} · {n.kind}</small>
            <div>{n.label}</div>
            <small>{edge.origin}</small>
          </button>
        })}
      </div>
      {edges.length > config.limit && <div className="sd-flex">
        <button disabled={!start} onClick={() => page(start - config.limit)}>Previous</button>
        <small>{start + 1}–{Math.min(edges.length, start + config.limit)} / {edges.length}</small>
        <button disabled={start + config.limit >= edges.length} onClick={() => page(start + config.limit)}>Next</button>
      </div>}
      <small>→ outgoing · ← incoming. Links show recorded references or labeled view settings. A citation alone does not establish a claim.</small>
    </>}
  </div>
}
