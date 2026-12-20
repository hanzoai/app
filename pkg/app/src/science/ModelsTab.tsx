'use client'

import { useMemo, useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { axisLabels, datasetCoverage, domainGroups, goals, snapshots } from './modelProgress'
import { statuses, type ModelRun, type Status } from './modelRuns'

const accent = '#16ac91'
const compare = '#9782ec'
const fmt = (n?: number) => n == null ? '—' : n.toFixed(1)

export function ModelsTab({ runs, datasets = runs, targets }: {
  runs: readonly ModelRun[]
  datasets?: readonly ModelRun[]
  targets?: Record<string, number>
}) {
  const { t } = useI18n()
  const all = useMemo(() => snapshots(runs), [runs])
  const [status, qualify] = useState<Status>('qualified_verified')
  const [domain, filter] = useState('')
  const labels = [t('Verified'), t('Candidate'), t('Exploratory')]
  const models = all.filter(m => m.status === status)
  const [selected, select] = useState('')
  const [reference, compareTo] = useState('')
  const [page, setPage] = useState(0)
  const model = models.find(m => m.key === selected) || models[0]
  const coverage = useMemo(() => datasetCoverage(datasets, model?.project || 'default'), [datasets, model?.project])
  const tabs = <div className="sd-pills" role="group" aria-label={t('Qualification')}>
    {statuses.map((s, i) => <button key={s} title={s} data-status={s} aria-pressed={status === s} onClick={() => {
      qualify(s); select(''); compareTo(''); filter(''); setPage(0)
    }}>{labels[i]} · {all.filter(m => m.status === s).length}</button>)}
  </div>
  if (!model) return <section data-slot="science-models">{tabs}
    <small>{t('No completed measurements in this qualification tier. Other tiers are kept separate.')}</small>
  </section>
  const prior = models.find(m => m.key === reference && m !== model && m.project === model.project)
    || models.slice(models.indexOf(model) + 1).find(m => m.system === model.system && m.project === model.project)
  const dimensions = [...new Set([...model.points.keys(), ...Array.from(prior?.points.keys() || [])])].sort()
  const domainOf = (axis: string) => (model.points.get(axis) || prior?.points.get(axis))!.domain
  const groups = domainGroups(dimensions.map(domainOf))
  const active = groups.includes(domain) ? domain : ''
  const axes = dimensions.filter(axis => !active || domainOf(axis) === active || domainOf(axis).startsWith(active + '.'))
  const pages = Math.ceil(axes.length / 8)
  const size = Math.ceil(axes.length / pages)
  const index = Math.min(page, pages - 1)
  const rows = axes.slice(index * size, (index + 1) * size).map(axis => {
    const a = model.points.get(axis)
    const b = prior?.points.get(axis)
    const [bench, metric, categoryMetric] = axis.split(' · ')
    const key = (bench || '').toLowerCase().replace(/[^a-z0-9]/g, '')
    const group = domainOf(axis)
    const goal = group && targets && Object.prototype.hasOwnProperty.call(targets, group) ? targets[group]
      : !categoryMetric && /^(acc(?:uracy)?|pass@1|pass_at_1|success_rate)(_|$)/.test(metric || '')
      ? (targets && Object.prototype.hasOwnProperty.call(targets, key) ? targets[key] : goals.get(key)) : undefined
    const mismatch = a && b && (a.protocol !== b.protocol || a.domain !== b.domain)
    return { axis, a, b: mismatch ? undefined : b, goal, mismatch, group, sources: [...(coverage.get(group)?.values() || [])] }
  })
  const labelsOnPage = axisLabels(rows.map(r => r.axis))
  function xy(i: number, value: number) {
    const angle = i * Math.PI * 2 / rows.length
    return [200 + value * Math.sin(angle), 150 - value * Math.cos(angle)].join(',')
  }
  function series(values: (number | undefined)[], color: string, dashed = false) {
    return <g stroke={color} fill={color}>
      {values.every(v => v != null) && <polygon points={values.map((v, i) => xy(i, v!)).join(' ')}
        fillOpacity={0.09} strokeWidth={2} strokeDasharray={dashed ? '5 4' : undefined} />}
      {values.map((v, i) => v == null ? null : <circle key={i} transform={'translate(' + xy(i, v) + ')'} r={3}>
        <title>{rows[i]?.axis} {fmt(v)}</title>
      </circle>)}
    </g>
  }
  return <section data-slot="science-models" style={{ minWidth: 0, padding: 16, overflowWrap: 'anywhere' }}>
    {tabs}
    <div className="sd-pills" role="group" aria-label={t('Domain')}>
      {['', ...groups].map(g => <button key={g} aria-pressed={g === active} onClick={() => {
        filter(g); setPage(0)
      }}>{g || t('All domains')}</button>)}
    </div>
    <small>{t('Radar appears with three dimensions. Rings mark 20 points. Gaps indicate missing measurements.')}</small>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
      {[false, true].map(ref => <label key={String(ref)} style={{ flex: '1 1 230px', minWidth: 0 }}>
        <span style={{ color: ref ? compare : accent }}>● </span>{ref ? t('Compare with') : t('Model / version')}
        <select style={{ display: 'block', width: '100%', padding: 9, marginTop: 6, borderRadius: 6 }}
          value={ref ? reference : selected} onChange={e => {
            if (ref) compareTo(e.target.value)
            else { select(e.target.value); compareTo('') }
            filter(''); setPage(0)
          }}>
          <option value="">{ref ? t('Previous version') : t('Latest result')}</option>
          {models.filter(m => !ref || (m !== model && m.project === model.project)).map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
        </select>
      </label>)}
    </div>
    <p><strong style={{ color: accent }}>{model.label}</strong> {prior && <> · {t('vs')} <span style={{ color: compare }}>{prior.label}</span></>}</p>
    {pages > 1 && <div>{t('Dimensions')} {Array.from({ length: pages }, (_, i) =>
      <button key={i} aria-pressed={index === i} onClick={() => setPage(i)}>{i + 1}</button>)}</div>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,320px),1fr))', gap: 16, alignItems: 'center' }}>
      {rows.length >= 3 && <svg viewBox="0 0 400 300" role="img" aria-label={t('Model scores from zero to 100, rings every 20 points')}
        style={{ width: '100%', maxWidth: 480, margin: 'auto' }}>
        {[20, 40, 60, 80, 100].map(r => <polygon key={r} fill="none" stroke="currentColor" opacity=".2"
          points={rows.map((_, i) => xy(i, r)).join(' ')} />)}
        {rows.map(({ axis }, i) => <g key={axis}>
          <title>{axis}</title>
          <polyline points={xy(i, 0) + ' ' + xy(i, 100)} stroke="currentColor" opacity=".2" />
          <text transform={'translate(' + xy(i, 112) + ')'} aria-label={axis}
            textAnchor={i === 0 || 2 * i === rows.length ? 'middle' : 2 * i < rows.length ? 'start' : 'end'}
            dy="0.35em" fill="currentColor" fontSize="11">{labelsOnPage[i]}</text>
        </g>)}
        {series(rows.map(r => r.goal), '#d69832', true)}
        {series(rows.map(r => r.b?.score), compare, true)}
        {series(rows.map(r => r.a?.score), accent)}
      </svg>}
      <div>
        <small>{t('Scores out of 100 · Gold markers show planning targets')}</small>
        {rows.map(({ axis, a, b, goal, mismatch, group, sources }, i) => {
          const delta = a && b ? a.score - b.score : undefined
          return <details key={axis} style={{ padding: '12px 0', borderBottom: '1px solid #8884' }}>
            <summary style={{ cursor: 'pointer' }}>{i + 1}. {axis}
              {(a || b)?.protected && <small> · {t('Protected')}</small>}
              {group && !axis.includes(group) && <small> · {group}</small>}
              <div style={{ fontVariantNumeric: 'tabular-nums', marginTop: 4 }}>
                <strong style={{ color: accent }}>{fmt(a?.score)}</strong> / <span style={{ color: compare }}>{fmt(b?.score)}</span>
                {'  Δ '}{delta != null && delta > 0 ? '+' : ''}{fmt(delta)}
                {goal != null && <span style={{ color: '#d69832' }}> · {t('Goal')} {goal}</span>}
              </div>
              <div style={{ background: '#8882', height: 6, marginTop: 6 }}>
                {a && <div style={{ background: accent, width: a.score + '%', height: 3 }} />}
                {b && <div style={{ background: compare, width: b.score + '%', height: 3 }} />}
              </div>
              <span className="sd-coverage" data-slot="dataset-coverage">
                {sources.length ? sources.map(s => s.rows.toLocaleString() + ' ' + t('training rows') + ' · ' +
                  s.partition + ' · ' + s.proof.slice(0, 10) + '…').join(' / ') : t('Training coverage unknown')}
              </span>
            </summary>
            {sources.map(s => <p key={s.id}>{t('Decontaminated dataset')} · {s.id} · {s.partition}<br />
              {t('Proof SHA-256')} <code>{s.proof}</code></p>)}

            {mismatch && <p>{t('Evaluation settings differ. Comparison hidden.')}</p>}
            {[a, b].map((p, j) => p && <p key={j}>{p.run} {p.time ? new Date(p.time).toLocaleString() : ''}</p>)}
          </details>
        })}
      </div>
    </div>
    <p>{t('Latest completed measurement per dimension in this tier. Coverage describes project datasets, not proof of model training. Missing scores stay blank. Versions are run labels. Unversioned runs are listed separately by run ID.')}</p>
  </section>
}
