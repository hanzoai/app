'use client'

import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { bearer } from '../lib/session'
import { buildShootoutLeaderboard, parseScientistBy, scienceHeaders, sortRunsNewestFirst } from './api'
import { ResearchGraph } from './ResearchGraph'
import { kinds, type GraphData, type EntityKind } from './researchGraph'
import { ModelsTab } from './ModelsTab'
import { snapshots } from './modelProgress'
import { modelFeed, readModelFeed, type ModelRun } from './modelRuns'
import { initial, instructions, panel, parseDashboard, parseScreen, replaceScreen, widgets,
  type Dashboard, type Kind, type Panel, type Screen } from './dashboard'
import type { RunRecord, ScheduleRecord, ScienceTab, WorkflowActivity } from './types'

type Props = GraphData & {
  scope?: string
  runs: readonly RunRecord[]
  activities: readonly WorkflowActivity[]
  schedules: readonly ScheduleRecord[]
  failed: readonly string[]
  navigate: (tab: ScienceTab) => void
}

function Widget({ data, config, feed }: { data: Props; config: Panel; feed: ModelRun[] }) {
  const { filter, kind, limit } = config
  if (kind === 'graph') return <>
    {data.failed.some(x => ['Benchmarks', 'Studies', 'Experiments', 'Runs'].includes(x)) &&
      <p role="status">Partial graph. Some research sources are unavailable.</p>}
    <ResearchGraph data={data} config={config} />
  </>
  const matches = (...args: unknown[]) => args.join(' ').toLowerCase().includes(filter.trim().toLowerCase())
  const isModel = kind === 'radar' || kind === 'history'
  const input = isModel ? feed : data.runs
  const runs = filter ? input.filter((r: ModelRun) => {
    const attr = parseScientistBy(r.by)
    return matches(r.system, r.version, r.benchmark, r.id, r.study, attr.agentId, attr.model, r.completion, r.dimension, ...Object.keys(r.dimension_scores || {}))
  }) : input
  const source = kind === 'activity' ? 'Activity' : kind === 'schedules' ? 'Schedules' : 'Runs'
  if (data.failed.includes(source) && !(isModel && feed.length)) return <p role="status">{source} unavailable. Refresh to retry.</p>
  if (kind === 'radar') return <ModelsTab runs={runs} datasets={feed} targets={config.targets} />
  const empty = <p>No matching records in loaded data.</p>
  if (kind === 'history') {
    const versions = snapshots(runs)
    if (!versions.length) return empty
    return <History versions={versions} limit={limit} />
  }
  const rows: [string, string, string][] = []
  let route: ScienceTab = 'studies'
  if (kind === 'agents') {
    route = 'autonomy'
    for (const a of buildShootoutLeaderboard(runs)) {
      rows.push([a.label, a.completeRuns + '/' + a.totalRuns + ' complete', [a.model, a.harness, a.latestRunId].filter(Boolean).join(' · ')])
    }
  } else if (kind === 'activity') {
    route = 'autonomy'
    for (const a of data.activities) {
      if (matches(a.activityId, a.workerIdentity, a.taskQueue, a.status, a.activityType)) {
        rows.push([a.activityType || a.activityId, a.status.replace(/^ACTIVITY_TASK_STATE_/, ''), [a.activityId, a.workerIdentity, a.taskQueue].join(' · ')])
      }
    }
  } else if (kind === 'schedules') {
    route = 'schedules'
    for (const s of data.schedules) {
      if (matches(s.scheduleId, s.campaign, s.targetMachine)) {
        rows.push([s.scheduleId, s.paused ? 'Paused' : 'Enabled', [s.campaign, s.targetMachine, s.nextActionTime].filter(Boolean).join(' · ')])
      }
    }
  } else {
    for (const r of sortRunsNewestFirst([...runs])) rows.push([r.benchmark, r.completion || 'Unknown', [r.system, r.version, r.id].filter(Boolean).join(' · ')])
  }
  return <>
    {!rows.length && empty}
    {rows.slice(0, limit).map(([title, status, detail], i) => <div className="sd-row" key={i}>
      <div className="sd-flex"><strong>{title}</strong><span>{status}</span></div>
      <small>{detail}</small>
    </div>)}
    <button onClick={() => data.navigate(route)}>Open {route} ↗</button>
  </>
}

function History({ versions, limit }: { versions: ReturnType<typeof snapshots>; limit: number }) {
  const [chosen, choose] = useState('')
  const [axis, pick] = useState('')
  const group = (v: typeof versions[number]) => [v.project, v.system, v.status].join(' · ')
  const systems = [...new Set(versions.map(group))]
  const system = systems.find(s => s === chosen) || systems[0]
  const selected = versions.filter(v => group(v) === system)
  const axes = [...new Set(selected.flatMap(v => [...v.points.keys()]))]
  const metric = axes.find(a => a === axis) || axes[0] || ''
  const latest = selected.find(v => v.points.has(metric))?.points.get(metric)
  return <>
    <div className="sd-flex">
      <select aria-label="History system" value={system} onChange={e => choose(e.target.value)}>
        {systems.map(s => <option key={s}>{s}</option>)}
      </select>
      <select aria-label="History metric" value={metric} onChange={e => pick(e.target.value)}>
        {axes.map(a => <option key={a}>{a}</option>)}
      </select>
    </div>
    <small>Newest evaluation first · matching recorded settings</small>
    {selected.slice(0, limit).map(v => {
      const point = v.points.get(metric)
      const same = point && point.protocol === latest?.protocol
      return <div className="sd-row" key={v.key}>
        <div className="sd-flex"><span>{v.label}</span><strong>{same ? point.score.toFixed(1) + '%' : point ? 'Settings differ' : '—'}</strong></div>
        {same && <><div className="sd-bar"><div style={{ width: point.score + '%' }} /></div>
          <small>{point.time ? new Date(point.time).toLocaleDateString() : ''} {point.run}</small></>}
      </div>
    })}
  </>
}

function read(scope?: string) {
  if (!scope) return initial
  try {
    const raw = localStorage.getItem(scope)
    return raw ? parseDashboard(JSON.parse(raw)) : initial
  } catch { return initial }
}

export function ScienceDashboard(props: Props) {
  const [board, setBoard] = useState(() => read(props.scope))
  const [before, undo] = useState<Dashboard>()
  const [editing, edit] = useState(false)
  const [draft, preview] = useState<Screen>()
  const [prompt, ask] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, report] = useState('')
  const [temporary, setTemporary] = useState(!props.scope)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const current = board.screens[board.active]!
  const screen = draft || current
  // One request pair per ledger refresh, shared by every visible model panel. SSE drives props.runs.
  const visible = screen.panels.some(p => p.kind === 'radar' || p.kind === 'history')
  const [loaded, setLoaded] = useState<{ ledger: Props['runs']; records: ModelRun[]; failed: boolean }>()
  useEffect(() => {
    if (!visible) return
    const ctl = new AbortController()
    const ledger = props.runs
    readModelFeed(ctl.signal).then(records => {
      if (!ctl.signal.aborted) setLoaded({ ledger, records, failed: false })
    }).catch(() => {
      if (!ctl.signal.aborted) setLoaded({ ledger, records: [], failed: true })
    })
    return () => ctl.abort()
  }, [visible, props.runs])
  const currentFeed = loaded?.ledger === props.runs ? loaded : undefined
  const feed = modelFeed(props.runs, currentFeed?.records || [])
  function save(next: Dashboard) {
    try {
      const valid = parseDashboard(next)
      undo(board)
      setBoard(valid)
      preview(undefined)
      report('')
      if (props.scope) {
        try { localStorage.setItem(props.scope, JSON.stringify(valid)); setTemporary(false) }
        catch { setTemporary(true) }
      }
    } catch { report('Use a name and 1–12 valid panels per screen.') }
  }
  function change(panels: Panel[]) {
    save({ ...board, screens: board.screens.map(s => s === current ? { ...s, panels } : s) })
  }
  async function propose() {
    if (!prompt.trim() || !bearer() || !props.scope || busy) return
    const ctl = new AbortController()
    pending.current = ctl
    const timeout = setTimeout(() => ctl.abort(), 45000)
    report('')
    setBusy(true)
    try {
      const res = await fetch(api().replace(/\/+$/, '') + '/v1/chat/completions', {
        method: 'POST', headers: scienceHeaders({ json: true }), signal: ctl.signal,
        body: JSON.stringify({ model: 'enso-auto', stream: false, messages: [
          { role: 'system', content: instructions },
          { role: 'user', content: JSON.stringify({ screen: current, request: prompt }) },
        ] }),
      })
      if (!res.ok) throw Error()
      const content = (await res.json()).choices[0].message.content
      preview(parseScreen(JSON.parse(content)))
    } catch { report('Could not generate a valid layout. Your saved view is unchanged.') }
    finally { clearTimeout(timeout); setBusy(false); pending.current = null }
  }
  return <div className="sd-root" data-slot="science-dashboard">
    <style>{styles}</style>
    {visible && !currentFeed && <small role="status">Loading Science verification…</small>}
    {visible && currentFeed?.failed && <p role="status">Verification and dataset coverage unavailable. Only exploratory records are available.</p>}
    <div className="sd-flex">
      <div className="sd-flex" aria-label="Screens">
        {board.screens.map((s, i) => <button key={i} disabled={busy || !!draft} aria-pressed={i === board.active}
          onClick={() => { save({ ...board, active: i }); ask('') }}>{s.name}</button>)}
        <button disabled={!!draft || busy || board.screens.length >= 20} onClick={() => {
          save({ ...board, active: board.screens.length, screens: [...board.screens, { name: 'View ' + (board.screens.length + 1), panels: [panel('runs')] }] })
          edit(true)
        }}>+ Screen</button>
      </div>
      <button disabled={!!draft || busy} aria-pressed={editing} onClick={() => edit(!editing)}>{editing ? 'Done' : 'Customize'}</button>
    </div>
    {editing && !draft && <fieldset disabled={busy}>
      <div className="sd-flex">
        <input aria-label="Screen name" key={board.active + current.name} maxLength={100} defaultValue={current.name}
          onBlur={e => { if (e.target.value.trim() && e.target.value !== current.name) save(replaceScreen(board, { ...current, name: e.target.value })); else e.target.value = current.name }} />
        <select aria-label="Add panel" value="" disabled={screen.panels.length >= 12}
          onChange={e => change([...screen.panels, panel(e.target.value as Kind)])}>
          <option disabled value="">+ Add panel</option>
          {Object.entries(widgets).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button disabled={!before} onClick={() => before && save(before)}>Undo / redo</button>
        <button disabled={board.screens.length === 1} onClick={() => save({ ...board, active: 0, screens: board.screens.filter(s => s !== current) })}>Remove screen</button>
      </div>
      <div className="sd-flex">
        <input style={{ flex: '1 1 250px' }} aria-label="AI layout request" value={prompt} maxLength={1500}
          placeholder="Show Zen 7 history, agents and failed jobs" onChange={e => ask(e.target.value)} />
        <button disabled={!prompt.trim() || !props.scope || !bearer()} onClick={propose}>{busy ? 'Designing…' : 'Preview with AI'}</button>
      </div>
      <small>{props.scope ? 'Enso receives this screen’s layout, filters and request. Account usage applies.' : 'Sign in to edit with AI.'}</small>
    </fieldset>}
    {draft && <div className="sd-flex" role="status">
      <strong>Preview · {draft.name}</strong>
      <button onClick={() => { save(replaceScreen(board, draft)); ask('') }}>Apply layout</button>
      <button onClick={() => preview(undefined)}>Discard</button>
    </div>}
    {error && <p role="alert">{error}</p>}
    <div className="sd-grid">
      {screen.panels.map((p, i) => {
        const update = (patch: Partial<Panel>) => change(screen.panels.map((a, j) => i === j ? { ...a, ...patch } : a))
        const move = (offset: number) => {
          const panels = [...screen.panels]
          panels.splice(i, 1)
          panels.splice(i + offset, 0, p)
          change(panels)
        }
        return <article key={i + p.kind} style={{ gridColumn: p.wide ? '1 / -1' : undefined }}>
          <h3>{p.title}</h3>
          {editing && !draft && <fieldset disabled={busy}>
            <input aria-label="Panel title" maxLength={100} key={p.title} defaultValue={p.title}
              onBlur={e => { if (e.target.value.trim() && e.target.value !== p.title) update({ title: e.target.value }); else e.target.value = p.title }} />
            {p.kind === 'graph' && <>
              <select aria-label="Default entity type" value={p.focus || ''} onChange={e => update({ focus: (e.target.value || undefined) as EntityKind | undefined })}>
                <option value="">All types</option>
                {kinds.map(k => <option key={k}>{k}</option>)}
              </select>
              <input aria-label="View-only product grouping" placeholder="Group all loaded projects under a product (view only)"
                maxLength={100} defaultValue={p.product || ''} key={p.product || ''}
                onBlur={e => update({ product: e.target.value.trim() || undefined })} />
            </>}
            {p.kind === 'radar' && <details>
              <summary>Target overrides</summary>
              <small>Benchmark IDs as lowercase letters and numbers, scores from 0 to 100.</small>
              <form onSubmit={e => {
                e.preventDefault()
                try {
                  const targets = JSON.parse(String(new FormData(e.currentTarget).get('targets')))
                  update({ targets })
                } catch { report('Enter a JSON object with numeric targets.') }
              }}>
                <input name="targets" key={JSON.stringify(p.targets)} aria-label="Benchmark targets"
                  placeholder='{"gpqadiamond":98}' defaultValue={JSON.stringify(p.targets || {})} />
                <button type="submit">Set targets</button>
              </form>
            </details>}
            <input aria-label="Filter" placeholder="Filter records" maxLength={100} value={p.filter} onChange={e => update({ filter: e.target.value })} />
            <div className="sd-flex">
              {p.kind !== 'radar' && <label>Rows <select value={p.limit} onChange={e => update({ limit: Number(e.target.value) })}>
                {Array.from({ length: 50 }, (_, n) => <option key={n}>{n + 1}</option>)}
              </select></label>}
              <button onClick={() => update({ wide: !p.wide })}>{p.wide ? 'Half width' : 'Full width'}</button>
              <button aria-label="Move earlier" disabled={!i} onClick={() => move(-1)}>↑</button>
              <button aria-label="Move later" disabled={i === screen.panels.length - 1} onClick={() => move(1)}>↓</button>
              <button disabled={screen.panels.length === 1} onClick={() => change(screen.panels.filter((_, j) => j !== i))}>Remove</button>
            </div>
          </fieldset>}
          {p.filter && <small>Filter · {p.filter}</small>}
          <Widget key={board.active + ':' + p.filter + ':' + p.focus + ':' + !!draft} config={p} data={props} feed={feed} />
        </article>
      })}
    </div>
    <small>{temporary ? 'Session only · layout is not saved' : 'Layouts saved on this device for your account, organization and project'}</small>
  </div>
}

const styles = `
.sd-root{min-width:0;padding:12px;overflow-wrap:anywhere;font-size:14px;line-height:1.5}
.sd-root .sd-flex{display:flex;align-items:center;flex-wrap:wrap;justify-content:space-between;gap:8px;min-width:0}
.sd-root .sd-grid{display:grid;gap:14px;grid-template-columns:repeat(2,minmax(0,1fr));margin:16px 0}
.sd-root article,.sd-root fieldset{min-width:0;border:1px solid #8884;border-radius:16px;padding:16px;background:#88888805}
.sd-root fieldset{margin:12px 0;display:grid;gap:10px;background:#8881}
.sd-root h3{font-size:17px;margin:0 0 14px;letter-spacing:-.02em;font-weight:600}
.sd-root small{opacity:.75;font-size:12px}
.sd-root button,.sd-root select,.sd-root input{max-width:100%;min-width:0;min-height:38px;border-radius:9px;background:#8881;color:inherit;border:1px solid #8884;padding:7px 10px;font:inherit}
.sd-root button,.sd-root select{cursor:pointer}
.sd-root option{background:Canvas;color:CanvasText}
.sd-root button:disabled{opacity:.45;cursor:default}
.sd-root button[aria-pressed=true],.sd-root button:enabled:hover{background:#16ac9120;border-color:#16ac91}
.sd-root .sd-pills{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 12px}
.sd-root .sd-pills button{border-radius:999px;min-height:36px;font-size:13px}
.sd-root .sd-coverage{display:inline-block;padding:3px 8px;border-radius:6px;background:#8881;font-size:12px;margin-top:6px}
.sd-root .sd-row{border-top:1px solid #8883;padding:12px 0;font-variant-numeric:tabular-nums}
.sd-root .sd-bar{height:6px;border-radius:4px;background:#8882;margin:6px 0;overflow:hidden}
.sd-root .sd-bar div{height:100%;background:#16ac91}
.sd-root{container-type:inline-size}
@container(max-width:720px){.sd-root .sd-grid{grid-template-columns:minmax(0,1fr)}.sd-root article{padding:10px}.sd-root input,.sd-root select{font-size:16px}}
`
