// @vitest-environment happy-dom
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { AppModContext } from '@hanzo/mod'

type Part = {
  children?: ReactNode
  'data-slot'?: string
  'data-status'?: string
  'data-health'?: string
  'aria-label'?: string
  disabled?: boolean
  onPress?: () => void
}

const box = ({ children, 'data-slot': slot, 'data-status': status, 'data-health': health }: Part) =>
  createElement('div', { 'data-slot': slot, 'data-status': status, 'data-health': health }, children)

vi.mock('@hanzo/ui', () => ({
  Button: ({ children, 'data-slot': slot, 'aria-label': label, disabled, onPress }: Part) =>
    createElement('button', { 'data-slot': slot, 'aria-label': label, disabled, onClick: onPress }, children),
  Spinner: () => createElement('span', { 'data-slot': 'spinner' }, '…'),
  Text: box,
  XStack: box,
  YStack: box,
}))

vi.mock('@hanzo/iam/react', () => ({
  useIam: () => ({ accessToken: 'tok_test_123', isAuthenticated: true, isLoading: false }),
  useOrganizations: () => ({ currentOrg: { id: 'org_acme', name: 'acme', displayName: 'Acme Corp' } }),
}))

vi.mock('@hanzo/ai/react', () => ({
  useAi: () => {
    throw new Error('no provider in isolated unit test')
  },
}))

const { appModRegistry, clusterStatusMod, getMountedMod } = await import('../index')
const { fetchClusterSnapshot, runClusterDiagnostic } = await import('./api')
const { ClusterModPane } = await import('./ClusterModPane')
const { ClusterTopBar } = await import('./ClusterTopBar')

const baseContext: AppModContext = {
  orgId: 'org_acme',
  orgName: 'Acme Corp',
  apiBase: 'https://gateway.local.test',
  accessToken: 'tok_test_123',
  path: '/apps/cluster',
  navigate: () => {},
}

describe('clusterStatusMod (@hanzo/mod registration)', () => {
  it('registers in appModRegistry with route /apps/cluster and siderail entry', () => {
    expect(clusterStatusMod.id).toBe('cluster')
    expect(clusterStatusMod.route).toBe('/apps/cluster')
    expect(clusterStatusMod.siderail).toMatchObject({
      id: 'app-cluster',
      label: 'Cluster Status',
      href: '/apps/cluster',
      slot: 'rail-app-cluster',
    })
    expect(getMountedMod('cluster')).toEqual(clusterStatusMod)
    expect(getMountedMod('cluster')?.Pane).toBe(ClusterModPane)
    expect(appModRegistry.matchRoute('/apps/cluster')?.mod.id).toBe('cluster')
  })
})

describe('fetchClusterSnapshot (authenticated /v1 telemetry without fabrication)', () => {
  it('queries configured apiBase with bearer auth and org header and parses live workers + services', async () => {
    const calls: Array<{ url: string; headers: HeadersInit | undefined }> = []
    const fetchFn: typeof fetch = async (input, init) => {
      const url = String(input)
      calls.push({ url, headers: init?.headers })
      if (url === 'https://gateway.local.test/v1/platform/health') {
        return new Response(
          JSON.stringify({
            services: [
              { id: 'gateway', name: 'API Gateway', status: 'healthy', detail: 'v1.4.0' },
              { id: 'iam', name: 'IAM', status: 'healthy' },
            ],
          }),
          { status: 200 },
        )
      }
      if (url === 'https://gateway.local.test/v1/fleet/workers') {
        return new Response(
          JSON.stringify({
            workers: [
              { id: 'w-1', hostname: 'dgx-01', status: 'online', backend: 'cuda', region: 'us-west' },
              { id: 'w-2', hostname: 'metal-02', status: 'online', backend: 'metal', region: 'us-west' },
            ],
          }),
          { status: 200 },
        )
      }
      return new Response('not found', { status: 404 })
    }

    const snap = await fetchClusterSnapshot({
      apiBase: 'https://gateway.local.test/',
      accessToken: 'tok_live',
      orgId: 'org_acme',
      fetchFn,
    })

    expect(calls.map((c) => c.url)).toEqual([
      'https://gateway.local.test/v1/platform/health',
      'https://gateway.local.test/v1/fleet/workers',
    ])
    expect((calls[0].headers as Record<string, string>).Authorization).toBe('Bearer tok_live')
    expect((calls[0].headers as Record<string, string>)['X-Organization-Id']).toBe('org_acme')
    expect(snap.status).toBe('connected')
    expect(snap.error).toBeNull()
    expect(snap.partialError).toBeNull()
    expect(snap.nodes).toHaveLength(2)
    expect(snap.nodes[0]).toMatchObject({ id: 'w-1', name: 'dgx-01', health: 'online', backend: 'cuda' })
    expect(snap.services).toHaveLength(2)
  })

  it('surfaces explicit error state on API failure and never fabricates healthy nodes', async () => {
    const fetchFn: typeof fetch = async () => new Response('upstream unavailable', { status: 503, statusText: 'Service Unavailable' })

    const snap = await fetchClusterSnapshot({
      apiBase: 'https://gateway.local.test',
      accessToken: 'tok_live',
      fetchFn,
    })

    expect(snap.status).toBe('error')
    expect(snap.nodes).toEqual([])
    expect(snap.services).toEqual([])
    expect(snap.error).toContain('HTTP 503')
  })

  it('surfaces explicit error state on network exception without mock fallback', async () => {
    const fetchFn: typeof fetch = async () => {
      throw new Error('ECONNREFUSED')
    }

    const snap = await fetchClusterSnapshot({
      apiBase: 'https://gateway.local.test',
      accessToken: 'tok_live',
      fetchFn,
    })

    expect(snap.status).toBe('error')
    expect(snap.nodes).toEqual([])
    expect(snap.error).toContain('ECONNREFUSED')
  })

  it('surfaces explicit unauthenticated state when token is missing or rejected with 401', async () => {
    const missing = await fetchClusterSnapshot({ apiBase: 'https://gateway.local.test', accessToken: null })
    expect(missing.status).toBe('unauthenticated')
    expect(missing.nodes).toEqual([])

    const unauthorized = await fetchClusterSnapshot({
      apiBase: 'https://gateway.local.test',
      accessToken: 'expired',
      fetchFn: async () => new Response('unauthorized', { status: 401 }),
    })
    expect(unauthorized.status).toBe('unauthenticated')
    expect(unauthorized.nodes).toEqual([])
  })

  it('marks snapshot degraded with partialError when only one endpoint fails', async () => {
    const fetchFn: typeof fetch = async (input) => {
      if (String(input).endsWith('/v1/platform/health')) {
        return new Response(JSON.stringify({ status: 'ok' }), { status: 200 })
      }
      return new Response('workers down', { status: 502, statusText: 'Bad Gateway' })
    }

    const snap = await fetchClusterSnapshot({
      apiBase: 'https://gateway.local.test',
      accessToken: 'tok_live',
      fetchFn,
    })

    expect(snap.status).toBe('degraded')
    expect(snap.error).toBeNull()
    expect(snap.partialError).toContain('/v1/fleet/workers: HTTP 502')
    expect(snap.services).toHaveLength(1)
    expect(snap.nodes).toEqual([])
  })
})

describe('runClusterDiagnostic', () => {
  const sampleSnap = {
    status: 'degraded' as const,
    apiBase: 'https://gateway.local.test',
    fetchedAt: '2026-12-23T00:00:00.000Z',
    latencyMs: 24,
    nodes: [{ id: 'n1', name: 'worker-1', health: 'offline' as const }],
    services: [],
    error: null,
    partialError: null,
  }

  it('returns real completion content on success', async () => {
    const res = await runClusterDiagnostic(sampleSnap, {
      accessToken: 'tok_live',
      fetchFn: async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: 'worker-1 is offline; inspect fleet daemon.' } }] }), {
          status: 200,
        }),
    })
    expect(res.ok).toBe(true)
    expect(res.summary).toContain('worker-1 is offline')
    expect(res.error).toBeNull()
  })

  it('surfaces real error on failure and never fabricates a healthy message', async () => {
    const res = await runClusterDiagnostic(sampleSnap, {
      accessToken: 'tok_live',
      fetchFn: async () => new Response('rate limited', { status: 429, statusText: 'Too Many Requests' }),
    })
    expect(res.ok).toBe(false)
    expect(res.summary).toBeNull()
    expect(res.error).toContain('HTTP 429')
  })
})

describe('ClusterTopBar and ClusterModPane rendering', () => {
  it('renders live node counts in connected state and never hardcodes 4/4 online', () => {
    const html = renderToStaticMarkup(
      createElement(ClusterModPane, {
        context: baseContext,
        autoLoad: false,
        initialSnapshot: {
          status: 'degraded',
          apiBase: 'https://gateway.local.test',
          fetchedAt: '2026-12-23T00:00:00.000Z',
          latencyMs: 31,
          nodes: [
            { id: 'w1', name: 'gpu-west-1', health: 'online', backend: 'cuda' },
            { id: 'w2', name: 'gpu-west-2', health: 'offline', backend: 'cuda' },
          ],
          services: [{ id: 'gw', name: 'Gateway', health: 'healthy' }],
          error: null,
          partialError: null,
        },
      }),
    )

    expect(html).toContain('1/2 online')
    expect(html).not.toContain('4/4 online')
    expect(html).toContain('gpu-west-1')
    expect(html).toContain('gpu-west-2')
    expect(html).toContain('https://gateway.local.test')
  })

  it('renders explicit disconnected error state when telemetry fails', () => {
    const html = renderToStaticMarkup(
      createElement(ClusterModPane, {
        context: baseContext,
        autoLoad: false,
        initialSnapshot: {
          status: 'error',
          apiBase: 'https://gateway.local.test',
          fetchedAt: '2026-12-23T00:00:00.000Z',
          latencyMs: null,
          nodes: [],
          services: [],
          error: 'Unable to reach cluster telemetry — HTTP 503',
          partialError: null,
        },
      }),
    )

    expect(html).toContain('Disconnected')
    expect(html).toContain('Cluster telemetry unavailable')
    expect(html).toContain('HTTP 503')
    expect(html).not.toContain('online')
  })

  it('renders explicit top bar status badge when unauthenticated', () => {
    const html = renderToStaticMarkup(
      createElement(ClusterTopBar, {
        context: baseContext,
        status: 'unauthenticated',
      }),
    )
    expect(html).toContain('Sign in required')
    expect(html).not.toContain('online')
  })
})
