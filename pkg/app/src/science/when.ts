/** Times and sizes as people read them. Pure; no clock of its own. */

const pad = (n: number) => String(n).padStart(2, '0')

/** `2026-12-21 19:14:27 UTC`, for the hover on every relative time. */
export function utc(at: number | string | null | undefined): string {
  const t = typeof at === 'string' ? Date.parse(at) : at
  if (t === null || t === undefined || !Number.isFinite(t)) return ''
  const d = new Date(t)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`
}

/** A span: `4.2 s`, `1 min 5 s`, `3 h 12 min`, `2 d 4 h`. Two units at most. */
export function length(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return ''
  if (ms < 1000) return `${Math.round(ms)} ms`
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)} s`
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  if (m < 60) return s % 60 ? `${m} min ${s % 60} s` : `${m} min`
  const h = Math.floor(m / 60)
  if (h < 24) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`
  const d = Math.floor(h / 24)
  return h % 24 ? `${d} d ${h % 24} h` : `${d} d`
}

/** How long ago: `just now`, `5 min ago`, `3 h ago`, `2 d ago`. A future time reads `in 8 s`. */
export function ago(ms: number): string {
  if (!Number.isFinite(ms)) return ''
  if (ms < -1000) return `in ${coarse(-ms)}`
  if (ms < 10_000) return 'just now'
  return `${coarse(ms)} ago`
}

function coarse(ms: number): string {
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s} s`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min`
  const h = Math.round(m / 60)
  if (h < 48) return `${h} h`
  return `${Math.round(h / 24)} d`
}

export function bytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return ''
  if (n < 1024) return `${n} bytes`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 ** 2).toFixed(1)} MB`
}
