import { describe, expect, it } from 'vitest'
import {
  classifyRequestRoute,
  FORBIDDEN_ROUTE_RULES,
  isForbiddenRoute,
  OPERATIONAL_PATHS,
  REGISTERED_PROXY_ROUTES,
  rewriteAiPathForEngine,
  validateRegisteredRoutes,
} from '../scripts/routes.ts'

describe('canonical /v1/<svc> route-conformance guard', () => {
  it('validates every registered proxy route against /v1/<registered-service>/<operation>', () => {
    expect(validateRegisteredRoutes(REGISTERED_PROXY_ROUTES)).toEqual([])
    expect(REGISTERED_PROXY_ROUTES.map((r) => r.pattern)).toEqual([
      '/v1/platform/health',
      '/v1/node/*',
      '/v1/ai/*',
      '/v1/*',
    ])
    expect(OPERATIONAL_PATHS).toEqual(['/healthz', '/readyz', '/metrics'])

    // Validator must reject any attempt to register forbidden namespaces
    const bad = validateRegisteredRoutes([
      { kind: 'service', service: 'local', pattern: '/__local/health' },
      { kind: 'service', service: 'cloud', pattern: '/__cloud/*' },
      { kind: 'service', service: 'api', pattern: '/api/v1/*' },
      { kind: 'service', service: 'identity', pattern: '/v1/identity/*' },
      { kind: 'service', service: 'secrets', pattern: '/v1/secrets/*' },
    ])
    expect(bad).toHaveLength(5)
  })

  it('rejects all forbidden legacy namespaces at the proxy router across modes and auth states', () => {
    const forbiddenPaths = [
      '/__local',
      '/__local/health',
      '/__local/hanzod/v1/health',
      '/__local/engine/v1/chat/completions',
      '/__cloud',
      '/__cloud/v1/models',
      '/__cloud/v1/ai/chat/completions',
      '/api',
      '/api/v1/health',
      '/api/users',
      '/v1/identity',
      '/v1/identity/list',
      '/v1/identity/token',
      '/v1/secrets',
      '/v1/secrets/keys',
    ]

    for (const urlPath of forbiddenPaths) {
      expect(isForbiddenRoute(urlPath), `expected ${urlPath} to be forbidden`).toBe(true)
      for (const mode of ['local', 'cloud', 'auto'] as const) {
        for (const hasBearer of [false, true]) {
          const decision = classifyRequestRoute({ urlPath, mode, hasBearer })
          expect(decision.kind, `expected ${urlPath} (${mode}, bearer=${hasBearer}) to be rejected`).toBe('forbidden')
        }
      }
    }

    expect(FORBIDDEN_ROUTE_RULES.map((r) => r.prefix)).toEqual([
      '/__local',
      '/__cloud',
      '/api',
      '/v1/identity',
      '/v1/secrets',
    ])
  })

  it('keeps /healthz, /readyz, and /metrics on the operational listener', () => {
    for (const path of ['/healthz', '/readyz', '/metrics'] as const) {
      const decision = classifyRequestRoute({ urlPath: path, mode: 'local', hasBearer: false })
      expect(decision).toEqual({ kind: 'operational', path })
    }
  })

  it('routes /v1/platform/health, /v1/node/*, /v1/ai/*, and /v1/<svc>/* canonically', () => {
    expect(classifyRequestRoute({ urlPath: '/v1/platform/health', mode: 'local', hasBearer: false })).toEqual({
      kind: 'platform-health',
    })
    expect(classifyRequestRoute({ urlPath: '/v1/node', mode: 'local', hasBearer: false })).toEqual({
      kind: 'node',
      mode: 'local',
      hasBearer: false,
    })
    expect(classifyRequestRoute({ urlPath: '/v1/node/health', mode: 'auto', hasBearer: false })).toEqual({
      kind: 'node',
      mode: 'auto',
      hasBearer: false,
    })
    expect(classifyRequestRoute({ urlPath: '/v1/node/worker', mode: 'auto', hasBearer: true })).toEqual({
      kind: 'node',
      mode: 'auto',
      hasBearer: true,
    })
    for (const aiPath of ['/v1/ai/models', '/v1/ai/chat/completions', '/v1/ai/embeddings', '/v1/ai/decisions']) {
      expect(classifyRequestRoute({ urlPath: aiPath, mode: 'local', hasBearer: false })).toEqual({
        kind: 'ai',
        mode: 'local',
        hasBearer: false,
      })
    }
    for (const svcPath of ['/v1/iam/me', '/v1/kms/keys', '/v1/billing/usage', '/zap/health']) {
      expect(classifyRequestRoute({ urlPath: svcPath, mode: 'auto', hasBearer: true })).toEqual({
        kind: 'service',
        mode: 'auto',
        hasBearer: true,
      })
    }
  })

  it('rewrites canonical /v1/ai/* paths only for direct standalone engine fallback', () => {
    expect(rewriteAiPathForEngine('/v1/ai/models')).toBe('/v1/models')
    expect(rewriteAiPathForEngine('/v1/ai/chat/completions?stream=true')).toBe('/v1/chat/completions?stream=true')
    expect(rewriteAiPathForEngine('/v1/ai/embeddings')).toBe('/v1/embeddings')
    expect(rewriteAiPathForEngine('/v1/ai')).toBe('/v1')
  })
})
