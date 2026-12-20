'use client'

import { useMemo, useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import {
  axisDimensionSlug,
  axisDomainGroup,
  datasetCoverage,
  defaultQualificationFilter,
  discoverDomainGroups,
  formatDatasetCoverage,
  goals,
  matchDatasetCoverage,
  shortAxisLabel,
  snapshots,
  type QualificationFilter,
} from './modelProgress'
import type { QualificationStatus, RunRecord } from './types'

const accent = 'var(--color-accent, #16ac91)'
const compare = 'var(--color-secondary, #9782ec)'
const warn = 'var(--color-warning, #d69832)'
const fmt = (n?: number) => n == null ? '—' : n.toFixed(1)

const QUAL_OPTIONS: readonly { id: QualificationFilter; label: string }[] = [
  { id: 'verified', label: 'Verified' },
  { id: 'candidate_plus', label: 'Candidate+' },
  { id: 'all', label: 'All incl. exploratory' },
]

function QualificationBadge({ status, t }: { status?: QualificationStatus; t: (s: string) => string }) {
  if (!status) return null
  const isExploratory = status === 'unverified_exploratory'
  const isVerified = status === 'qualified_verified'
  const color = isExploratory ? warn : isVerified ? accent : compare
  const label = isExploratory
    ? t('Unverified · exploratory')
    : isVerified
      ? t('Verified')
      : t('Candidate')
  return <span data-slot="qualification-badge" data-status={status} style={{
    display: 'inline-block',
    fontSize: 11,
    lineHeight: 1.3,
    padding: '2px 7px',
    borderRadius: 999,
    border: `1px solid ${color}`,
    color,
    fontWeight: isExploratory ? 600 : 500,
    marginLeft: 6,
    verticalAlign: 'middle',
  }}>{label}</span>
}

export function ModelsTab({
  runs,
  datasetRuns,
  targets,
}: {
  runs: readonly RunRecord[]
  datasetRuns?: readonly RunRecord[]
  targets?: Record<string, number>
}) {
  const { t } = useI18n()
  const autoQualification = useMemo(() => defaultQualificationFilter(runs), [runs])
  const [selectedQualification, setSelectedQualification] = useState<QualificationFilter | null>(null)
  const qualification = selectedQualification ?? autoQualification

  const allModels = useMemo(() => snapshots(runs, { qualification: 'all' }), [runs])
  const models = useMemo(() => snapshots(runs, { qualification }), [runs, qualification])
  const coverage = useMemo(() => datasetCoverage(datasetRuns ?? runs), [datasetRuns, runs])

  const [selected, select] = useState('')
  const [reference, compareTo] = useState('')
  const [domainFilter, setDomainFilter] = useState('all')
  const [page, setPage] = useState(0)

  if (!allModels.length) {
    return <p>{t('No completed model runs with accuracy or pass-rate measurements yet.')}</p>
  }

  const qualBar = <div data-slot="qualification-filter" role="group" aria-label={t('Qualification status filter')}
    style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, margin: '8px 0 12px' }}>
    <small style={{ marginRight: 4 }}>{t('Qualification')}:</small>
    {QUAL_OPTIONS.map(opt => <button key={opt.id} type="button" aria-pressed={qualification === opt.id}
      style={{ minHeight: 30, padding: '4px 10px', fontSize: 12 }}
      onClick={() => { setSelectedQualification(opt.id); setPage(0) }}>
      {t(opt.label)}
    </button>)}
  </div>

  const model = models.find(m => m.key === selected) || models[0]
  if (!model) {
    return <section data-slot="science-models" style={{ minWidth: 0, padding: 16, overflowWrap: 'anywhere' }}>
      {qualBar}
      <p>{t('No runs match this qualification tier yet. Unverified exploratory runs are excluded from verified and candidate views.')}</p>
    </section>
  }

  const prior = models.find(m => m.key === reference && m !== model)
    || models.slice(models.indexOf(model) + 1).find(m => m.system === model.system)
  const allAxes = [...new Set([...model.points.keys(), ...Array.from(prior?.points.keys() || [])])].sort()
  const domainGroups = discoverDomainGroups(allAxes)
  const activeDomain = domainFilter === 'all' || domainGroups.some(g => g.id === domainFilter) ? domainFilter : 'all'
  const axes = activeDomain === 'all' ? allAxes : allAxes.filter(a => axisDomainGroup(a) === activeDomain)
  const pages = Math.max(1, Math.ceil(axes.length / 8))
  const size = Math.max(1, Math.ceil(axes.length / pages))
  const index = Math.min(page, pages - 1)
  const pageAxes = axes.slice(index * size, (index + 1) * size)

  const rows = pageAxes.map(axis => {
    const a = model.points.get(axis)
    const b = prior?.points.get(axis)
    const parts = axis.split(' · ')
    const slug = axisDimensionSlug(axis)
    const key = slug.toLowerCase().replace(/[^a-z0-9]/g, '')
    const isTopLevelScore = parts.length === 1
      || (parts.length === 2 && /^(acc(?:uracy)?|pass@1|pass_at_1|success_rate)(_|$)/.test(parts[1] || ''))
    const goal = isTopLevelScore
      ? (targets && Object.prototype.hasOwnProperty.call(targets, key) ? targets[key] : goals.get(key)) : undefined
    const mismatch = a && b && a.protocol !== b.protocol
    const cov = matchDatasetCoverage(axis, coverage)
    return { axis, shortLabel: shortAxisLabel(axis, pageAxes), a, b: mismatch ? undefined : b, goal, mismatch, cov }
  })

  const cx = 190
  const cy = 170
  function xy(i: number, value: number) {
    const angle = i * Math.PI * 2 / rows.length
    return [cx + value * Math.sin(angle), cy - value * Math.cos(angle)].join(',')
  }
  function labelAnchor(i: number): 'start' | 'end' | 'middle' {
    const sin = Math.sin(i * Math.PI * 2 / rows.length)
    if (sin > 0.25) return 'start'
    if (sin < -0.25) return 'end'
    return 'middle'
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
    <small>{t('Radar appears with three measured dimensions. Rings mark 20 points.')}</small>
    {qualBar}
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
      {[false, true].map(ref => <label key={String(ref)} style={{ flex: '1 1 230px', minWidth: 0 }}>
        <span style={{ color: ref ? compare : accent }}>● </span>{ref ? t('Compare with') : t('Model / version')}
        <select style={{ display: 'block', width: '100%', padding: 9, marginTop: 6, borderRadius: 6 }}
          value={ref ? reference : selected} onChange={e => {
            if (ref) compareTo(e.target.value)
            else { select(e.target.value); compareTo('') }
            setPage(0)
          }}>
          <option value="">{ref ? t('Previous version') : t('Latest result')}</option>
          {models.filter(m => !ref || m !== model).map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
        </select>
      </label>)}
    </div>
    <p>
      <strong style={{ color: accent }}>{model.label}</strong>
      <QualificationBadge status={model.qualification} t={t} />
      {prior && <> · {t('vs')} <span style={{ color: compare }}>{prior.label}</span><QualificationBadge status={prior.qualification} t={t} /></>}
    </p>
    {domainGroups.length > 0 && <div data-slot="domain-group-filter" role="group" aria-label={t('Domain filter')}
      style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '8px 0 12px' }}>
      <button type="button" aria-pressed={activeDomain === 'all'}
        style={{ minHeight: 28, padding: '3px 10px', fontSize: 12 }}
        onClick={() => { setDomainFilter('all'); setPage(0) }}>
        {t('All')} ({allAxes.length})
      </button>
      {domainGroups.map(group => <button key={group.id} type="button" aria-pressed={activeDomain === group.id}
        style={{ minHeight: 28, padding: '3px 10px', fontSize: 12 }}
        onClick={() => { setDomainFilter(group.id); setPage(0) }}>
        {group.label} ({group.count})
      </button>)}
    </div>}
    {pages > 1 && <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginBottom: 8 }}>
      <small>{t('Dimensions')}</small>
      {Array.from({ length: pages }, (_, i) =>
        <button key={i} type="button" aria-pressed={index === i}
          style={{ minHeight: 28, padding: '3px 9px', fontSize: 12 }}
          onClick={() => setPage(i)}>{i + 1}</button>)}
    </div>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,320px),1fr))', gap: 16, alignItems: 'center' }}>
      {rows.length >= 3 && <svg viewBox="0 0 380 340" role="img" aria-label={t('Model scores from zero to 100, rings every 20 points')}
        style={{ width: '100%', maxWidth: 480, margin: 'auto' }}>
        {[20, 40, 60, 80, 100].map(r => <polygon key={r} fill="none" stroke="currentColor" opacity=".2"
          points={rows.map((_, i) => xy(i, r)).join(' ')} />)}
        {rows.map(({ axis, shortLabel }, i) => <g key={axis}>
          <polyline points={`${cx},${cy} ` + xy(i, 100)} stroke="currentColor" opacity=".2" />
          <text transform={'translate(' + xy(i, 116) + ')'} textAnchor={labelAnchor(i)} dy="0.35em" fill="currentColor" fontSize="10.5">
            {shortLabel}
            <title>{axis}</title>
          </text>
        </g>)}
        {series(rows.map(r => r.goal), warn, true)}
        {series(rows.map(r => r.b?.score), compare, true)}
        {series(rows.map(r => r.a?.score), accent)}
      </svg>}
      <div>
        <small>{t('Scores out of 100 · Gold markers show planning targets · Dataset coverage from live ledger')}</small>
        {rows.map(({ axis, a, b, goal, mismatch, cov }, i) => {
          const delta = a && b ? a.score - b.score : undefined
          const covText = formatDatasetCoverage(cov)
          return <details key={axis} style={{ padding: '12px 0', borderBottom: '1px solid var(--color-border, #8884)' }}>
            <summary style={{ cursor: 'pointer' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                <span>
                  {i + 1}. {axis}
                  <QualificationBadge status={a?.qualification} t={t} />
                </span>
                <small data-slot="axis-dataset-coverage" style={{
                  fontVariantNumeric: 'tabular-nums',
                  color: cov?.decontamVerified ? accent : 'inherit',
                  opacity: cov ? 0.9 : 0.55,
                }}>{covText}</small>
              </div>
              <div style={{ fontVariantNumeric: 'tabular-nums', marginTop: 4 }}>
                <strong style={{ color: accent }}>{fmt(a?.score)}</strong> / <span style={{ color: compare }}>{fmt(b?.score)}</span>
                {'  Δ '}{delta != null && delta > 0 ? '+' : ''}{fmt(delta)}
                {goal != null && <span style={{ color: warn }}> · {t('Goal')} {goal}</span>}
              </div>
              <div style={{ background: 'var(--color-muted, #8882)', height: 6, marginTop: 6 }}>
                {a && <div style={{ background: accent, width: a.score + '%', height: 3 }} />}
                {b && <div style={{ background: compare, width: b.score + '%', height: 3 }} />}
              </div>
            </summary>
            {mismatch && <p>{t('Evaluation settings differ. Comparison hidden.')}</p>}
            {[a, b].map((p, j) => p && <p key={j}>{p.run} {p.time ? new Date(p.time).toLocaleString() : ''}</p>)}
            {cov && <p data-slot="axis-dataset-proof" style={{ fontSize: 12, opacity: 0.85 }}>
              {t('Dataset')}: {cov.runId}
              {cov.decontamProofSha256 && <> · decontam {cov.decontamProofSha256.slice(0, 12)}</>}
              {cov.datasetSha256 && <> · sha256 {cov.datasetSha256.slice(0, 12)}</>}
            </p>}
          </details>
        })}
      </div>
    </div>
    <p>{t('Latest canonical completed measurement per dimension in loaded runs. Retracted and non-canonical runs are excluded. Missing scores stay blank. Versions are run labels. Unversioned runs are listed separately by run ID.')}</p>
  </section>
}
