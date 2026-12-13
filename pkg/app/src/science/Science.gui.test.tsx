// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { mount, tap, type Mounted } from '../../vitest.real'
import { sha256HexBytes } from './types'

function setInputValue(el: Element | null, value: string) {
  const input = el?.matches('input, textarea')
    ? (el as HTMLInputElement)
    : (el?.querySelector('input, textarea') as HTMLInputElement | null)
  if (!input) throw new Error('Input element not found')
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

const state = vi.hoisted(() => ({
  path: '/science',
  hanzodOnline: false,
  pushed: [] as string[],
}))

vi.mock('../host', () => ({
  useHost: () => ({
    path: state.path,
    router: {
      push: (to: string) => {
        state.path = to
        state.pushed.push(to)
      },
      replace: (to: string) => {
        state.path = to
      },
      back: () => {},
      forward: () => {},
    },
  }),
}))

vi.mock('../lib/api', () => ({ api: () => 'https://api.hanzo.ai' }))
vi.mock('../lib/session', () => ({ bearer: () => 'tok-gui-test', org: () => 'hanzo' }))

import { Science } from './Science'

let at: Mounted
afterEach(async () => {
  await at?.done()
})

describe('Hanzo Science native @hanzo/gui experience', () => {
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    state.path = '/science'
    state.hanzodOnline = false
    state.pushed = []
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  test('renders exact header, 5 tabs, strict proven vs promising vs refuted separation, run compare, SHA-256 verification, and Desktop hanzod reconnect recovery', async () => {
    const reportBytes = new TextEncoder().encode(JSON.stringify({ tok_s: 312.4, kernel: 'flash_decode_v3' }))
    const reportSha = await sha256HexBytes(reportBytes)

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()

      if (url.startsWith('http://127.0.0.1:3690/')) {
        if (!state.hanzodOnline) {
          throw new Error('ECONNREFUSED')
        }
        if (url.endsWith('/v1/node')) {
          return new Response(JSON.stringify({ name: 'hanzod', version: '0.9.1' }), { status: 200 })
        }
        if (url.endsWith('/v1/node/worker')) {
          return new Response(
            JSON.stringify({
              ok: true,
              enabled: true,
              linked: true,
              sse_connected: true,
              worker_id: 'dgx-hanzod',
              hostname: 'dgx',
              queues: ['gpu:dgx-hanzod', 'gpu-jobs'],
              capabilities: ['research.bench', 'research.tick'],
              os: 'linux',
              arch: 'aarch64',
              cpus: 20,
              memory: 137438953472,
              gpus: [{ name: 'NVIDIA GB10', arch: 'sm_121', memoryTotal: '128 GiB' }],
              backends: ['CUDA'],
              busy: false,
              when_idle_only: true,
              targeted_only: false,
              max_gpu_util_pct: 25,
            }),
            { status: 200 },
          )
        }
        if (url.endsWith('/v1/research/health')) {
          return new Response(JSON.stringify({ ok: true, sandbox: 'hanzo-vm', hanzo_vm_available: true }), {
            status: 200,
          })
        }
        if (url.endsWith('/v1/research/runs')) {
          return new Response(JSON.stringify({ data: [] }), { status: 200 })
        }
      }

      if (url.includes('/v1/research/studies')) {
        return new Response(
          JSON.stringify({
            data: [{ id: 'decode-throughput', title: 'Decode Throughput Scaling', runs: ['run-a', 'run-b'] }],
          }),
          { status: 200 },
        )
      }
      if (url.includes('/v1/research/benchmarks')) {
        return new Response(
          JSON.stringify({
            data: [{ id: 'enso-decode-32k', title: 'Enso 32k Decode', metric: 'tok_s', splits: [] }],
          }),
          { status: 200 },
        )
      }
      if (url.includes('/v1/research/runs')) {
        return new Response(
          JSON.stringify({
            data: [
              { id: 'run-a', benchmark: 'enso-decode-32k', system: 'engine-v1', completion: 'complete', measures: [{ category: 'all', metric: 'tok_s', value: 250 }] },
              { id: 'run-b', benchmark: 'enso-decode-32k', system: 'engine-v2', completion: 'complete', measures: [{ category: 'all', metric: 'tok_s', value: 312.4 }] },
            ],
          }),
          { status: 200 },
        )
      }
      if (url.includes('/v1/research/experiments') && !url.includes('/versions')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'exp-qualified-1',
                kind: 'kernel-perf',
                subject: 'hanzoai/engine',
                task: 'decode-throughput',
                metric: 'tok_s',
                value: 312.4,
                n: 128,
                cost_usd: 3.2,
                git_sha: 'abcdef0123456789',
                meta: {
                  repo: 'hanzoai/engine',
                  verdict: 'proven',
                  backend: 'CUDA',
                  gpu: 'NVIDIA GB10',
                  conclusion: '24.9% faster decode at 32k context',
                  next_hypothesis: 'Port split-K kernel to gfx1151 ROCm',
                  artifact_hashes: { benchmark_report: reportSha },
                },
              },
              {
                id: 'exp-screening-lead-1',
                kind: 'kernel-perf',
                subject: 'hanzoai/engine',
                task: 'decode-throughput',
                metric: 'tok_s',
                value: 295.0,
                n: 16,
                cost_usd: 0.4,
                git_sha: '1122334455667788',
                meta: {
                  repo: 'hanzoai/engine',
                  verdict: 'promising_inconclusive',
                  backend: 'ROCM',
                  conclusion: 'Screening lift on n=16; awaiting full 128-sample qualification',
                },
              },
              {
                id: 'exp-dead-end-1',
                kind: 'ablation',
                subject: 'hanzoai/engine',
                task: 'decode-throughput',
                metric: 'tok_s',
                value: 190.0,
                n: 64,
                cost_usd: 1.5,
                git_sha: '9988776655443322',
                meta: {
                  repo: 'hanzoai/engine',
                  verdict: 'refuted',
                  failure_diagnosis: 'Shared memory bank conflict on 8-wave tile',
                },
              },
            ],
          }),
          { status: 200 },
        )
      }
      if (url.includes('/v1/research/experiments') && url.includes('versions')) {
        return new Response(
          JSON.stringify({
            versions: [{ seq: 1, status: 'complete', revision: 'original', value: 312.4, n: 128, content_hash: reportSha }],
          }),
          { status: 200 },
        )
      }
      if (url.includes('/v1/research/compare')) {
        return new Response(
          JSON.stringify({
            comparable: true,
            blocks: [],
            config: [{ field: 'system', a: 'engine-v1', b: 'engine-v2' }],
            deltas: [{ category: 'all', metric: 'tok_s', a: 250, b: 312.4, change: 62.4, overlap: false }],
          }),
          { status: 200 },
        )
      }
      if (url.includes(`/v1/research/artifacts/${reportSha}`)) {
        return new Response(reportBytes, { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (url.includes('/v1/research/artifacts')) {
        return new Response(JSON.stringify({ data: [] }), { status: 200 })
      }
      if (url.includes('/v1/research/evidence')) {
        return new Response(JSON.stringify({ data: [] }), { status: 200 })
      }
      if (url.includes('/v1/compute/fleet/workers')) {
        return new Response(
          JSON.stringify({
            workers: [
              {
                id: 'evo',
                hostname: 'evo',
                status: 'online',
                os: 'linux',
                arch: 'x86_64',
                gpus: [{ name: 'AMD Ryzen AI Max+ 395', arch: 'gfx1151' }],
                capabilities: ['research.bench', 'research.tick'],
                busy: true,
                busy_reason: 'local_gpu_lock_held',
              },
            ],
          }),
          { status: 200 },
        )
      }
      if (url.includes('/v1/workflow/namespaces/gpu-jobs/schedules') && method === 'GET') {
        return new Response(
          JSON.stringify({
            schedules: [
              {
                scheduleId: 'nightly-bench',
                namespace: 'gpu-jobs',
                spec: { interval: [{ interval: '6h' }] },
                action: { taskQueue: 'gpu-jobs', activityType: { name: 'research.tick' }, input: { when_idle_only: true } },
                state: { paused: false, note: '' },
                info: { nextActionTimes: ['2026-11-23T08:00:00Z'], recentActions: [] },
              },
            ],
          }),
          { status: 200 },
        )
      }
      if (url.includes('/v1/workflow/events')) {
        return new Response(null, { status: 404 })
      }
      return new Response(JSON.stringify({ data: [], activities: [] }), { status: 200 })
    }) as typeof fetch

    at = await mount()
    const onNavigate = (to: string) => {
      state.path = to
      state.pushed.push(to)
    }

    // 1. Mount on Desktop while local hanzod is offline/restarting -> shows reconnect banner without blocking UI
    await at.draw(createElement(Science, { desktopHint: true, onNavigate }))
    await new Promise((r) => setTimeout(r, 150))

    expect(document.querySelector('[data-slot="science-title"]')?.textContent).toBe('Hanzo Research Labs')
    expect(document.querySelector('[data-slot="science-subtitle"]')?.textContent).toBe(
      'Decentralized training, discovery, experimentation and autonomous evolution',
    )
    expect(document.querySelector('[data-slot="science-workspace-strip"]')?.textContent).toContain(
      'Research workspace',
    )
    expect(document.querySelector('[data-slot="science-workspace-strip"]')?.textContent).toContain(
      'One interface across Web, Desktop and Cloud',
    )
    expect(document.querySelector('[data-slot="hanzod-reconnect-banner"]')).not.toBeNull()

    const tabLabels = [...document.querySelectorAll('[role="tab"]')].map((el) =>
      el.textContent?.replace(/[0-9]+$/, '').trim(),
    )
    expect(tabLabels).toEqual(['Overview', 'Studies', 'Autonomy', 'Machines', 'Schedules', 'Evolution'])

    // Verify strict epistemic counts on Overview
    expect(document.querySelector('[data-slot="metric-qualified-wins"]')?.textContent).toContain('1')
    expect(document.querySelector('[data-slot="metric-promising-leads"]')?.textContent).toContain('1')
    expect(document.querySelector('[data-slot="metric-refutations"]')?.textContent).toContain('1')

    // 2. Navigate to Studies -> run live comparison + inspect reproducibility & client-side SHA-256 verification
    await tap(document.querySelector('[data-slot="science-tab-studies"]')!)
    await at.draw(createElement(Science, { desktopHint: true, onNavigate }))
    expect(state.path).toBe('/science/studies')

    await tap(document.querySelector('[data-slot="compare-submit"]')!)
    await new Promise((r) => setTimeout(r, 120))
    expect(document.querySelector('[data-slot="compare-results"]')?.textContent).toContain('Non-overlapping CI')

    await tap(document.querySelector('[data-slot="experiment-item-exp-qualified-1"]')!)
    await new Promise((r) => setTimeout(r, 120))
    const drawerText = document.querySelector('[data-slot="reproducibility-drawer"]')?.textContent ?? ''
    expect(drawerText).toContain('ci.hanzo.ai')
    expect(drawerText).toContain('cd.hanzo.ai')

    await tap(document.querySelector(`[data-slot="verify-artifact-${reportSha.slice(0, 12)}"]`)!)
    await new Promise((r) => setTimeout(r, 120))
    expect(document.querySelector('[data-slot="sha256-badge"]')?.textContent).toContain('SHA-256 Verified')

    // 3. Recover local `hanzod` while standing in Studies -> banner clears without losing `/science/studies`!
    state.hanzodOnline = true
    await tap(document.querySelector('[data-slot="hanzod-reconnect-now"]')!)
    await new Promise((r) => setTimeout(r, 150))
    expect(document.querySelector('[data-slot="hanzod-reconnect-banner"]')).toBeNull()
    expect(document.querySelector('[data-slot="hanzod-transport-pill"]')?.textContent).toContain('dgx-hanzod')
    expect(state.path).toBe('/science/studies')

    // 4. Navigate to Machines -> verify both `dgx-hanzod` (NVIDIA GB10) and `evo` (gfx1151, busy_reason) render
    await tap(document.querySelector('[data-slot="science-tab-machines"]')!)
    await at.draw(createElement(Science, { desktopHint: true, onNavigate }))
    expect(state.path).toBe('/science/machines')
    expect(document.querySelector('[data-slot="local-hanzod-worker-controls"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="machine-card-evo"]')?.textContent).toContain('local_gpu_lock_held')

    // 5. Navigate to Schedules -> verify `nightly-bench` schedule renders with nextActionTime
    await tap(document.querySelector('[data-slot="science-tab-schedules"]')!)
    await at.draw(createElement(Science, { desktopHint: true, onNavigate }))
    expect(state.path).toBe('/science/schedules')
    expect(document.querySelector('[data-slot="schedule-item-nightly-bench"]')?.textContent).toContain(
      '2026-11-23T08:00:00Z',
    )

    // 6. Navigate to Evolution -> verify 99 catalog rows, honest unverified empty state on /science/evolution/docs, and opt-in policy default OFF
    await tap(document.querySelector('[data-slot="science-tab-evolution"]')!)
    await at.draw(createElement(Science, { desktopHint: true, onNavigate }))
    expect(state.path).toBe('/science/evolution')
    const evoRows = [...document.querySelectorAll('[data-evolution-row]')]
    expect(evoRows.length).toBe(99)
    const evoIconSigs = new Set(
      evoRows.map((row) => {
        const id = row.getAttribute('data-evolution-row')!
        return row.querySelector(`svg[data-hanzo-app-icon="${id}"] g`)?.innerHTML ?? ''
      }),
    )
    expect(evoIconSigs.has('')).toBe(false)
    expect(evoIconSigs.size).toBe(99)
    expect(
      document.querySelector('[data-slot="evolution-contribution-policy"]')?.getAttribute('data-policy-enabled'),
    ).toBe('false')
    expect(document.querySelector('[data-slot="evolution-policy-state"]')?.textContent).toContain('OFF (DEFAULT)')

    await tap(document.querySelector('[data-slot="evolution-inspect-docs"]')!)
    await at.draw(createElement(Science, { desktopHint: true, onNavigate }))
    expect(state.path).toBe('/science/evolution/docs')
    expect(document.querySelector('[data-slot="evolution-app-detail"]')?.textContent).toContain('HIP-1421')
    expect(document.querySelector('[data-slot="evolution-app-detail"] svg[data-hanzo-app-icon="docs"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="evolution-empty-evidence"]')?.textContent).toContain(
      'No recorded evolution runs yet',
    )
  })

  test('renders executive 2x2 KPI briefing, before/after comparison bars, canonical ledger table, and release gates from live /v1/research records', async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/v1/research/experiments') && !url.includes('/versions')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'ablation:router-exp:routing-intervention',
                kind: 'ablation',
                subject: 'router-exp',
                task: 'routing-intervention',
                metric: 'recall_pct',
                value: 80,
                n: 20,
                visibility: 'private',
                publishable: false,
                trainable: false,
                ts: 1796720000,
                meta: {
                  verdict: 'proven',
                  evidence_tier: 'exploratory',
                  conclusion: 'Pass-specific routing lifted autonomous retrieval',
                  before_after: [
                    { label: 'Single-fact recall', before: 70, after: 80, unit: '%' },
                    { label: 'Two-hop composition', before: 20, after: 40, unit: '%' },
                  ],
                },
              },
              {
                id: 'policy-eval:release-gates:confirmatory-scope',
                kind: 'policy-eval',
                subject: 'release-gates',
                task: 'confirmatory-scope',
                metric: 'gates_passed',
                value: 0,
                n: 0,
                n_total: 2,
                visibility: 'private',
                publishable: false,
                trainable: false,
                ts: 1796720100,
                meta: {
                  verdict: 'inconclusive',
                  evidence_tier: 'exploratory_feasibility_audit',
                  note: 'Exploratory feasibility only; confirmatory gates pending',
                  confirmatory_gates_required: [
                    'Held-out factual recall >= 95%',
                    'Autonomous multi-hop reasoning >= 90%',
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        )
      }
      return new Response(JSON.stringify({ data: [] }), { status: 200 })
    }) as typeof fetch

    at = await mount()
    await at.draw(createElement(Science, { desktopHint: false }))
    await new Promise((r) => setTimeout(r, 120))

    expect(document.querySelector('[data-slot="science-briefing"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="briefing-kpi-grid"]')).not.toBeNull()
    const bars = document.querySelector('[data-slot="briefing-comparison-bars"]')
    expect(bars?.textContent).toContain('Single-fact recall')
    expect(bars?.textContent).toContain('70%')
    expect(bars?.textContent).toContain('80%')
    const table = document.querySelector('[data-slot="briefing-ledger-table"]')
    expect(table?.textContent).toContain('router-exp')
    const gates = document.querySelector('[data-slot="briefing-release-gates"]')
    expect(gates?.textContent).toContain('0/2 qualified')
    expect(gates?.textContent).toContain('Held-out factual recall')
  })

  test('renders Research Programs & Progress, queues custom dataset jobs from Overview, displays GPU Weaving badges & co-resident models on Machines, and reprioritizes/cancels queue items', async () => {
    const queueRequests: { method: string; url: string; body?: unknown }[] = []

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      const body = typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : undefined

      if (url.includes('/v1/research/programs')) {
        return new Response(
          JSON.stringify({
            programs: [
              {
                id: 'zen7-foundation',
                project: 'zen7-foundation',
                title: 'Zen7 Foundation Eval',
                description: 'Core reasoning, coding, and cyber safety suite',
                benchmarks: ['swe-bench', 'mmlu-pro'],
                datasets: ['hf://princeton-nlp/SWE-bench_Verified'],
                models: ['zen7', 'zen7-coder'],
                completed_runs: 4,
                running_runs: 1,
                queued_runs: 1,
                failed_runs: 0,
                total_runs: 6,
                progress_pct: 67,
              },
            ],
          }),
          { status: 200 },
        )
      }
      if (url.includes('/v1/research/devices')) {
        return new Response(
          JSON.stringify({
            devices: [
              {
                id: 'dgx-gb10',
                hostname: 'dgx-gb10',
                status: 'online',
                os: 'linux',
                arch: 'aarch64',
                cpus: 20,
                gpus: [{ name: 'NVIDIA GB10', arch: 'sm_121', memoryTotal: '128 GiB', unified: true }],
                gpu_util_pct: 55,
                gpu_weaving: 'weaving_research',
                active_models: ['zen7', 'zen7-coder'],
                inflight_consumer_requests: 0,
                memory_available_gib: 72,
                memory_total_gib: 128,
              },
              {
                id: 'evo-strix',
                hostname: 'evo-strix',
                status: 'online',
                os: 'linux',
                arch: 'x86_64',
                cpus: 32,
                gpus: [{ name: 'AMD Ryzen AI Max+ 395', arch: 'gfx1151', memoryTotal: '128 GiB', unified: true }],
                gpu_util_pct: 91,
                gpu_weaving: 'serving_consumers',
                active_models: ['zen7-mini', 'zen7-cyber'],
                inflight_consumer_requests: 2,
                memory_available_gib: 24,
                memory_total_gib: 128,
              },
            ],
          }),
          { status: 200 },
        )
      }
      if (url.endsWith('/v1/research/queue') && method === 'GET') {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'rq-existing-1',
                project: 'zen7-foundation',
                program: 'zen7-foundation',
                benchmark: 'swe-bench',
                dataset: 'hf://princeton-nlp/SWE-bench_Verified',
                split: 'test',
                model: 'zen7',
                priority: 'normal',
                execution_mode: 'weave',
                target_device: 'dgx-gb10',
                status: 'queued',
              },
              {
                id: 'rq-deferred-2',
                project: 'zen7-foundation',
                benchmark: 'mmlu-pro',
                dataset: 'hf://TIGER-Lab/MMLU-Pro',
                model: 'zen7-mini',
                priority: 'low',
                execution_mode: 'weave',
                target_device: 'evo-strix',
                status: 'deferred',
                defer_reason: 'yielding_to_consumers',
              },
            ],
          }),
          { status: 200 },
        )
      }
      if (url.endsWith('/v1/research/queue') && method === 'POST') {
        queueRequests.push({ method, url, body })
        const b = body as Record<string, unknown>
        return new Response(
          JSON.stringify({
            item: {
              id: 'rq-custom-99',
              ...b,
              status: 'queued',
            },
          }),
          { status: 201 },
        )
      }
      if (url.includes('/v1/research/queue/rq-existing-1/reprioritize') && method === 'POST') {
        queueRequests.push({ method, url, body })
        return new Response(
          JSON.stringify({
            item: {
              id: 'rq-existing-1',
              project: 'zen7-foundation',
              benchmark: 'swe-bench',
              dataset: 'hf://princeton-nlp/SWE-bench_Verified',
              model: 'zen7',
              priority: (body as { priority: string }).priority,
              execution_mode: 'weave',
              target_device: 'dgx-gb10',
              status: 'queued',
            },
          }),
          { status: 200 },
        )
      }
      if (url.includes('/v1/research/queue/rq-existing-1/cancel') && method === 'POST') {
        queueRequests.push({ method, url, body })
        return new Response(
          JSON.stringify({
            item: {
              id: 'rq-existing-1',
              project: 'zen7-foundation',
              benchmark: 'swe-bench',
              dataset: 'hf://princeton-nlp/SWE-bench_Verified',
              model: 'zen7',
              priority: 'high',
              execution_mode: 'weave',
              target_device: 'dgx-gb10',
              status: 'canceled',
            },
          }),
          { status: 200 },
        )
      }
      return new Response(JSON.stringify({ data: [], activities: [], schedules: [] }), { status: 200 })
    }) as typeof fetch

    at = await mount()
    const onNavigate = (to: string) => {
      state.path = to
      state.pushed.push(to)
    }

    // 1. Overview: verify Research Programs & Progress + open QueueBenchmarkPanel and enqueue custom dataset
    await at.draw(createElement(Science, { desktopHint: false, onNavigate }))
    await new Promise((r) => setTimeout(r, 150))

    const progCard = document.querySelector('[data-slot="program-card-zen7-foundation"]')
    expect(progCard?.textContent).toContain('Zen7 Foundation Eval')
    expect(progCard?.textContent).toContain('67% complete')
    expect(progCard?.textContent).toContain('4 completed · 1 running · 1 queued')

    await tap(document.querySelector('[data-slot="overview-queue-toggle"]')!)
    expect(document.querySelector('[data-slot="queue-benchmark-panel"]')).not.toBeNull()

    await act(async () => {
      setInputValue(document.querySelector('[data-slot="queue-dataset-input"]'), 's3://hanzo-evals/custom-eval.jsonl')
    })
    await tap(document.querySelector('[data-slot="queue-model-preset-zen7-coder"]')!)
    await tap(document.querySelector('[data-slot="queue-priority-high"]')!)
    await tap(document.querySelector('[data-slot="queue-submit-btn"]')!)
    await new Promise((r) => setTimeout(r, 120))

    expect(queueRequests[0]?.method).toBe('POST')
    expect(queueRequests[0]?.body).toMatchObject({
      dataset: 's3://hanzo-evals/custom-eval.jsonl',
      model: 'zen7-coder',
      priority: 'high',
      execution_mode: 'weave',
    })
    expect(document.querySelector('[data-slot="queue-panel-notice"]')?.textContent).toContain('rq-custom-99')

    // 2. Machines: verify GPU Weaving badges, unified RAM headroom, active models, and queue reprioritize/cancel
    await tap(document.querySelector('[data-slot="science-tab-machines"]')!)
    await at.draw(createElement(Science, { desktopHint: false, onNavigate }))

    expect(document.querySelector('[data-slot="weaving-badge-dgx-gb10"]')?.textContent).toContain('Weaving Research')
    expect(document.querySelector('[data-slot="weaving-badge-evo-strix"]')?.textContent).toContain('Serving Consumers (2 req)')
    expect(document.querySelector('[data-slot="machine-card-dgx-gb10"]')?.textContent).toContain('RAM 72/128 GiB free')
    expect(document.querySelector('[data-slot="active-models-dgx-gb10"]')?.textContent).toContain('zen7-coder')
    expect(document.querySelector('[data-slot="active-models-evo-strix"]')?.textContent).toContain('zen7-cyber')

    expect(document.querySelector('[data-slot="queue-item-rq-custom-99"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="queue-item-rq-deferred-2"]')?.textContent).toContain('yielding_to_consumers')

    await tap(document.querySelector('[data-slot="reprioritize-rq-existing-1-high"]')!)
    await new Promise((r) => setTimeout(r, 120))
    expect(document.querySelector('[data-slot="queue-priority-badge-rq-existing-1"]')?.textContent).toBe('high')

    await tap(document.querySelector('[data-slot="cancel-queue-rq-existing-1"]')!)
    await new Promise((r) => setTimeout(r, 120))
    expect(document.querySelector('[data-slot="queue-status-badge-rq-existing-1"]')?.textContent).toBe('canceled')
  })
})
