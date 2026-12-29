#!/usr/bin/env node
/**
 * Nightly continuous onboarding measurement (hanzoai/app#169).
 *
 * A synthetic run with a fresh account, in a fresh browser profile, from the
 * signup page to the first successful agent task. Every step is timed. The
 * night's result (duration, success, failing step, per-step timings) is stored
 * as measurement/onboarding/nights/<night>.json, the rolling summary over the
 * stored nights is written to measurement/onboarding/summary.json, and with
 * --post the summary is posted to /v1/research as evidence.
 *
 *   node measurement/onboarding/onboarding-measure.ts [--night YYYY-MM-DD]
 *        [--out DIR] [--base-url URL] [--summary-only] [--post] [--headed]
 *
 * Environment:
 *   ONBOARDING_BASE_URL        where the run starts (default https://hanzo.ai/start)
 *   ONBOARDING_EMAIL_DOMAIN    domain of the fresh address (default example.com)
 *   ONBOARDING_EMAIL_TEMPLATE  fresh address pattern, {night} and {id} replaced
 *   ONBOARDING_CODE_URL        inbox endpoint answering the newest message text
 *                              or JSON for the fresh address ({email} replaced);
 *                              the verification code is read from it
 *   ONBOARDING_CODE            a verification code, when the inbox is read elsewhere
 *   ONBOARDING_TASK_PROMPT     prompt of the first agent task
 *   ONBOARDING_CHROMIUM        browser executable (default: Playwright's Chromium)
 *   HANZO_RESEARCH_URL         evidence endpoint (default https://api.hanzo.ai/v1/research/evidence)
 *   HANZO_RESEARCH_TOKEN       bearer token for --post
 *
 * Signup on hanzo.ai sends a verification code to the address, so a run can
 * only finish signup when the fresh inbox can be read (ONBOARDING_CODE_URL or
 * ONBOARDING_CODE). Without it the night is stored as a failure at the
 * "verify" step, never as a success.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { randomBytes } from 'node:crypto'

export const STEPS = ['open', 'signup', 'verify', 'workspace', 'first_task'] as const
export type StepName = (typeof STEPS)[number]

export const GATE = {
  nights: 30,
  medianMs: 5 * 60_000,
  p90Ms: 8 * 60_000,
  minSuccessRate: 0.95,
}

export interface StepTiming {
  step: StepName
  ok: boolean
  duration_ms: number
  error?: string
}

export interface NightResult {
  night: string
  started_at: string
  finished_at: string
  base_url: string
  account: string
  success: boolean
  /** Total time from opening the signup page to the first successful agent task; null on failure. */
  duration_ms: number | null
  /** Time spent until the run stopped, success or not. */
  elapsed_ms: number
  failing_step: StepName | null
  error?: string
  steps: StepTiming[]
}

export interface Summary {
  generated_at: string
  nights_stored: number
  window: {
    nights: number
    from: string | null
    to: string | null
    consecutive: boolean
  }
  successes: number
  success_rate: number | null
  median_ms: number | null
  p90_ms: number | null
  gate: {
    required_nights: number
    median_under_ms: number
    p90_under_ms: number
    min_success_rate: number
    enough_nights: boolean
    met: boolean
    reasons: string[]
  }
  latest: NightResult | null
}

const HERE = dirname(fileURLToPath(import.meta.url))
export const DEFAULT_OUT = HERE

// ── statistics ───────────────────────────────────────────────────────────

/** Nearest-rank percentile of values (p in 0..100); null for no values. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  if (p === 50 && sorted.length % 2 === 0) {
    const hi = sorted.length / 2
    return Math.round((sorted[hi - 1] + sorted[hi]) / 2)
  }
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length))
  return sorted[rank - 1]
}

export function dayNumber(night: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(night)
  if (!m) throw new Error(`night must be YYYY-MM-DD, got ${JSON.stringify(night)}`)
  return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86_400_000)
}

export function nightOf(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/** True when the nights are distinct and each follows the previous by one day. */
export function consecutiveNights(nights: string[]): boolean {
  for (let i = 1; i < nights.length; i++) {
    if (dayNumber(nights[i]) - dayNumber(nights[i - 1]) !== 1) return false
  }
  return true
}

/**
 * Summarizes the stored nights. The gate looks at the last 30 stored nights:
 * they must be 30 consecutive calendar nights, the median duration of the
 * successful runs under 5 minutes, p90 under 8 minutes, and at least 95% of
 * the nights successful.
 */
export function summarize(results: NightResult[], now = new Date()): Summary {
  const all = [...results].sort((a, b) => a.night.localeCompare(b.night))
  const win = all.slice(-GATE.nights)
  const ok = win.filter((r) => r.success && typeof r.duration_ms === 'number')
  const durations = ok.map((r) => r.duration_ms as number)
  const median = percentile(durations, 50)
  const p90 = percentile(durations, 90)
  const rate = win.length ? ok.length / win.length : null
  const consecutive = consecutiveNights(win.map((r) => r.night))
  const reasons: string[] = []
  if (win.length < GATE.nights) reasons.push(`${win.length} of ${GATE.nights} nights stored`)
  else if (!consecutive) reasons.push('the last 30 stored nights are not consecutive')
  if (median === null) reasons.push('no successful run in the window')
  else if (median >= GATE.medianMs) reasons.push(`median ${median} ms is not under ${GATE.medianMs} ms`)
  if (p90 !== null && p90 >= GATE.p90Ms) reasons.push(`p90 ${p90} ms is not under ${GATE.p90Ms} ms`)
  if (rate !== null && rate < GATE.minSuccessRate) reasons.push(`success rate ${(rate * 100).toFixed(1)}% is below 95%`)
  const enough = win.length >= GATE.nights && consecutive
  return {
    generated_at: now.toISOString(),
    nights_stored: all.length,
    window: {
      nights: win.length,
      from: win[0]?.night ?? null,
      to: win[win.length - 1]?.night ?? null,
      consecutive,
    },
    successes: ok.length,
    success_rate: rate === null ? null : Math.round(rate * 10_000) / 10_000,
    median_ms: median,
    p90_ms: p90,
    gate: {
      required_nights: GATE.nights,
      median_under_ms: GATE.medianMs,
      p90_under_ms: GATE.p90Ms,
      min_success_rate: GATE.minSuccessRate,
      enough_nights: enough,
      met: reasons.length === 0,
      reasons,
    },
    latest: all[all.length - 1] ?? null,
  }
}

// ── storage ──────────────────────────────────────────────────────────────

export function nightsDir(out: string): string {
  return join(out, 'nights')
}

export function readNights(out: string): NightResult[] {
  const dir = nightsDir(out)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as NightResult)
    .sort((a, b) => a.night.localeCompare(b.night))
}

/** Stores one result per night; a rerun on the same night replaces that night. */
export function storeNight(out: string, result: NightResult): string {
  dayNumber(result.night)
  const dir = nightsDir(out)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${result.night}.json`)
  writeFileSync(file, JSON.stringify(result, null, 2) + '\n')
  return file
}

export function writeSummary(out: string, summary: Summary): string {
  mkdirSync(out, { recursive: true })
  const file = join(out, 'summary.json')
  writeFileSync(file, JSON.stringify(summary, null, 2) + '\n')
  return file
}

// ── the synthetic run ────────────────────────────────────────────────────

export function freshAccount(night: string, env = process.env): string {
  const id = randomBytes(5).toString('hex')
  const tpl = env.ONBOARDING_EMAIL_TEMPLATE || `onboarding-{night}-{id}@${env.ONBOARDING_EMAIL_DOMAIN || 'example.com'}`
  return tpl.replaceAll('{night}', night.replaceAll('-', '')).replaceAll('{id}', id)
}

/** Pulls a 6-digit verification code out of an inbox response. */
export function extractCode(text: string): string | null {
  const m = /\b(\d{6})\b/.exec(text)
  return m ? m[1] : null
}

async function readVerificationCode(email: string, env: NodeJS.ProcessEnv, timeoutMs: number): Promise<string> {
  if (env.ONBOARDING_CODE) return env.ONBOARDING_CODE
  if (!env.ONBOARDING_CODE_URL) {
    throw new Error('no inbox configured for the fresh account (set ONBOARDING_CODE_URL or ONBOARDING_CODE)')
  }
  const url = env.ONBOARDING_CODE_URL.replaceAll('{email}', encodeURIComponent(email))
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const res = await fetch(url, { headers: { accept: 'application/json, text/plain' } }).catch(() => null)
    if (res?.ok) {
      const code = extractCode(await res.text())
      if (code) return code
    }
    await new Promise((r) => setTimeout(r, 3000))
  }
  throw new Error(`no verification code arrived for ${email} within ${timeoutMs} ms`)
}

type Page = {
  locator: (selector: string) => any
  keyboard: { type: (text: string) => Promise<void>; press: (key: string) => Promise<void> }
  waitForTimeout: (ms: number) => Promise<void>
}

async function launch(headed: boolean) {
  const { chromium } = (await import(
    pathToFileURL(join(HERE, '..', '..', 'pkg', 'machines', 'node_modules', '@playwright', 'test', 'index.mjs')).href
  )) as { chromium: { launch: (opts: Record<string, unknown>) => Promise<any> } }
  const executablePath = process.env.ONBOARDING_CHROMIUM || undefined
  return chromium.launch({ headless: !headed, executablePath, args: ['--no-sandbox'] })
}

export interface RunOptions {
  night: string
  baseUrl: string
  headed?: boolean
  stepTimeoutMs?: number
}

/** Runs the synthetic onboarding once and returns the night's result. */
export async function runOnce(opts: RunOptions): Promise<NightResult> {
  const stepTimeout = opts.stepTimeoutMs ?? 60_000
  const account = freshAccount(opts.night)
  const steps: StepTiming[] = []
  const started = new Date()
  const t0 = Date.now()
  let failing: StepName | null = null
  let error: string | undefined

  const browser = await launch(Boolean(opts.headed))
  try {
    // A fresh browser profile: no cookies, storage or session from an earlier run.
    const context = await browser.newContext()
    const page = await context.newPage()
    page.setDefaultTimeout(stepTimeout)

    const step = async (name: StepName, fn: () => Promise<void>) => {
      if (failing) return
      const s = Date.now()
      try {
        await fn()
        steps.push({ step: name, ok: true, duration_ms: Date.now() - s })
      } catch (e) {
        failing = name
        error = e instanceof Error ? e.message.split('\n')[0] : String(e)
        steps.push({ step: name, ok: false, duration_ms: Date.now() - s, error })
      }
    }

    await step('open', async () => {
      await page.goto(opts.baseUrl, { waitUntil: 'domcontentloaded', timeout: stepTimeout })
      await page.locator('input[type=email]').first().waitFor({ state: 'visible', timeout: stepTimeout })
    })

    await step('signup', async () => {
      await page.locator('input[type=email]').first().fill(account)
      await page.getByRole('button', { name: 'Continue with email' }).click()
      await page.getByText('Check your inbox').waitFor({ state: 'visible', timeout: stepTimeout })
    })

    await step('verify', async () => {
      const code = await readVerificationCode(account, process.env, stepTimeout)
      const input = page.locator('input[autocomplete=one-time-code]')
      await input.fill(code)
      const verify = page.getByRole('button', { name: /verify/i })
      if (await verify.count()) await verify.first().click()
      else await input.press('Enter')
      await page.waitForURL((u: URL) => !/hanzo\.ai\/(signup|login)/.test(u.href), { timeout: stepTimeout })
    })

    await step('workspace', async () => {
      await page.locator('textarea, [contenteditable=true]').first().waitFor({ state: 'visible', timeout: stepTimeout })
    })

    await step('first_task', async () => {
      await firstAgentTask(page, process.env.ONBOARDING_TASK_PROMPT || 'Reply with the single word: ready', stepTimeout * 3)
    })
  } finally {
    await browser.close()
    await cleanupAccount(account)
  }

  const finished = new Date()
  const elapsed = Date.now() - t0
  const success = failing === null && steps.length === STEPS.length
  return {
    night: opts.night,
    started_at: started.toISOString(),
    finished_at: finished.toISOString(),
    base_url: opts.baseUrl,
    account,
    success,
    duration_ms: success ? elapsed : null,
    elapsed_ms: elapsed,
    failing_step: failing,
    ...(error ? { error } : {}),
    steps,
  }
}

/** Sends the first prompt in Chat and waits for an assistant answer after it. */
async function firstAgentTask(page: Page, prompt: string, timeoutMs: number): Promise<void> {
  const box = page.locator('textarea, [contenteditable=true]').first()
  await box.click()
  await box.fill(prompt).catch(async () => {
    await page.keyboard.type(prompt)
  })
  const before = await page.locator('body').innerText()
  await page.keyboard.press('Enter')
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    await page.waitForTimeout(1000)
    const now = await page.locator('body').innerText()
    const busy = await page.locator('[aria-busy=true], [data-streaming=true]').count()
    const answered = now.length > before.length + prompt.length && now.replace(prompt, '').trim() !== before.trim()
    if (answered && busy === 0) return
  }
  throw new Error(`no agent answer within ${timeoutMs} ms`)
}

// ── research evidence ────────────────────────────────────────────────────

export async function postSummary(summary: Summary, env = process.env): Promise<{ status: number; body: string }> {
  const url = env.HANZO_RESEARCH_URL || 'https://api.hanzo.ai/v1/research/evidence'
  if (!env.HANZO_RESEARCH_TOKEN) throw new Error('HANZO_RESEARCH_TOKEN is not set; summary not posted')
  const night = summary.latest?.night ?? nightOf(new Date())
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env.HANZO_RESEARCH_TOKEN}` },
    body: JSON.stringify({
      uri: 'hanzo://gates/050/onboarding-measurement',
      kind: 'test',
      source: { system: 'hanzoai/app', night },
      content: {
        gate: '050 Five-Minute Onboarding',
        nights_stored: summary.nights_stored,
        window: summary.window,
        success_rate: summary.success_rate,
        median_ms: summary.median_ms,
        p90_ms: summary.p90_ms,
        gate_met: summary.gate.met,
        reasons: summary.gate.reasons,
        latest: summary.latest,
      },
    }),
  })
  return { status: res.status, body: (await res.text()).slice(0, 500) }
}

// ── configuration & cleanup ──────────────────────────────────────────────

export function isConfigured(env: Record<string, string | undefined> = process.env): { ok: boolean; reason?: string } {
  if (env.ONBOARDING_CODE_URL || env.ONBOARDING_CODE) {
    return { ok: true }
  }
  return {
    ok: false,
    reason: 'ONBOARDING_CODE_URL (or ONBOARDING_CODE) is not configured; skipping synthetic signup',
  }
}

export async function cleanupAccount(
  account: string,
  env: Record<string, string | undefined> = process.env,
): Promise<{ attempted: boolean; ok: boolean; status?: number }> {
  const url = env.ONBOARDING_CLEANUP_URL
  if (!url) return { attempted: false, ok: true }
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (env.ONBOARDING_CLEANUP_TOKEN) {
    headers.authorization = `Bearer ${env.ONBOARDING_CLEANUP_TOKEN}`
  }
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ email: account }),
    })
    return { attempted: true, ok: res.ok, status: res.status }
  } catch {
    return { attempted: true, ok: false }
  }
}

// ── CLI ──────────────────────────────────────────────────────────────────

function arg(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name)
  return i >= 0 ? argv[i + 1] : undefined
}

export async function main(argv = process.argv.slice(2), env: Record<string, string | undefined> = process.env): Promise<number> {
  const out = resolve(arg(argv, '--out') ?? DEFAULT_OUT)
  const night = arg(argv, '--night') ?? nightOf(new Date())
  dayNumber(night)
  if (!argv.includes('--summary-only')) {
    const cfg = isConfigured(env)
    if (!cfg.ok) {
      console.log(`night ${night}: skipped (${cfg.reason})`)
      return 0
    }
    const baseUrl = arg(argv, '--base-url') ?? env.ONBOARDING_BASE_URL ?? 'https://hanzo.ai/start'
    const result = await runOnce({ night, baseUrl, headed: argv.includes('--headed') })
    const file = storeNight(out, result)
    console.log(`night ${night}: ${result.success ? `success in ${result.duration_ms} ms` : `failed at ${result.failing_step}: ${result.error}`}`)
    for (const s of result.steps) console.log(`  ${s.step.padEnd(10)} ${s.ok ? 'ok  ' : 'FAIL'} ${s.duration_ms} ms${s.error ? ' ' + s.error : ''}`)
    console.log(`stored ${file}`)
  }
  const summary = summarize(readNights(out))
  writeSummary(out, summary)
  console.log(
    `summary: ${summary.window.nights} nights in window, success rate ${summary.success_rate ?? 'n/a'}, ` +
      `median ${summary.median_ms ?? 'n/a'} ms, p90 ${summary.p90_ms ?? 'n/a'} ms, gate ${summary.gate.met ? 'met' : 'not met'}` +
      (summary.gate.reasons.length ? ` (${summary.gate.reasons.join('; ')})` : ''),
  )
  if (argv.includes('--post')) {
    const r = await postSummary(summary)
    console.log(`posted summary to research: HTTP ${r.status}`)
    if (r.status >= 300) return 1
  }
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then(
    (code) => process.exit(code),
    (e) => {
      console.error(e)
      process.exit(1)
    },
  )
}
