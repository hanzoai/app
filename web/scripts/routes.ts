/**
 * Canonical `/v1/<svc>` route registry, classification, and conformance guard
 * for the Hanzo local/web proxy (`web/scripts/dev.ts`).
 *
 * Local, desktop, self-hosted, and hosted deployments expose the exact same
 * `/v1/<svc>` contract:
 *   - Operational probes: `/healthz`, `/readyz`, `/metrics`
 *   - Platform health:    `/v1/platform/health`
 *   - Local node daemon:  `/v1/node/*`
 *   - AI inference:       `/v1/ai/*`
 *   - Other services:     `/v1/<svc>/*`, `/zap/*`
 *
 * Legacy prefixes (`/__local/*`, `/__cloud/*`, `/api/*`, `/v1/identity/*`,
 * `/v1/secrets/*`) are rejected explicitly so they are never proxied or served.
 */

export type ProxyMode = 'local' | 'cloud' | 'auto'

export interface ForbiddenRouteRule {
  readonly prefix: string
  readonly replacement: string
}

export const FORBIDDEN_ROUTE_RULES: readonly ForbiddenRouteRule[] = [
  { prefix: '/__local', replacement: '/v1/platform/health, /v1/node/*, or /v1/ai/*' },
  { prefix: '/__cloud', replacement: '/v1/<svc>/*' },
  { prefix: '/api', replacement: '/v1/<svc>/*' },
  { prefix: '/v1/identity', replacement: '/v1/iam/*' },
  { prefix: '/v1/secrets', replacement: '/v1/kms/*' },
]

export const OPERATIONAL_PATHS = ['/healthz', '/readyz', '/metrics'] as const
export type OperationalPath = (typeof OPERATIONAL_PATHS)[number]

export interface RegisteredRoute {
  readonly kind: 'platform-health' | 'node' | 'ai' | 'service'
  readonly service: string
  readonly pattern: string
}

/**
 * Authoritative route table registered by the local/web proxy listener.
 * CI conformance tests inspect this table directly to enforce `/v1/<svc>/<op>`.
 */
export const REGISTERED_PROXY_ROUTES: readonly RegisteredRoute[] = [
  { kind: 'platform-health', service: 'platform', pattern: '/v1/platform/health' },
  { kind: 'node', service: 'node', pattern: '/v1/node/*' },
  { kind: 'ai', service: 'ai', pattern: '/v1/ai/*' },
  { kind: 'service', service: '*', pattern: '/v1/*' },
]

export type RouteDecision =
  | { readonly kind: 'hmr' }
  | { readonly kind: 'operational'; readonly path: OperationalPath }
  | { readonly kind: 'platform-health' }
  | { readonly kind: 'forbidden'; readonly prefix: string; readonly replacement: string }
  | { readonly kind: 'node'; readonly mode: ProxyMode; readonly hasBearer: boolean }
  | { readonly kind: 'ai'; readonly mode: ProxyMode; readonly hasBearer: boolean }
  | { readonly kind: 'service'; readonly mode: ProxyMode; readonly hasBearer: boolean }
  | { readonly kind: 'static' }

function matchesPrefix(urlPath: string, prefix: string): boolean {
  return urlPath === prefix || urlPath.startsWith(`${prefix}/`)
}

/** Return the matching forbidden rule when `urlPath` uses a banned legacy namespace. */
export function matchForbiddenRoute(urlPath: string): ForbiddenRouteRule | null {
  for (const rule of FORBIDDEN_ROUTE_RULES) {
    if (matchesPrefix(urlPath, rule.prefix)) {
      return rule
    }
  }
  return null
}

/** True when `urlPath` violates the canonical `/v1/<svc>` namespace contract. */
export function isForbiddenRoute(urlPath: string): boolean {
  return matchForbiddenRoute(urlPath) !== null
}

/**
 * Validate every registered proxy route against the canonical `/v1/<svc>`
 * contract. Returns a list of violations (empty when fully conformant).
 */
export function validateRegisteredRoutes(routes: readonly RegisteredRoute[] = REGISTERED_PROXY_ROUTES): string[] {
  const violations: string[] = []
  for (const route of routes) {
    const cleanPattern = route.pattern.replace(/\/\*$/, '')
    if (isForbiddenRoute(cleanPattern)) {
      violations.push(`registered route "${route.pattern}" uses forbidden namespace`)
      continue
    }
    if (!route.pattern.startsWith('/v1/')) {
      violations.push(`registered route "${route.pattern}" must start with /v1/`)
    }
  }
  return violations
}

/**
 * Rewrite canonical `/v1/ai/*` inference paths to raw OpenAI-compatible `/v1/*`
 * only when falling back directly to a standalone `hanzo engine` listener.
 */
export function rewriteAiPathForEngine(rawUrl: string): string {
  const [pathPart, queryPart] = rawUrl.split('?', 2)
  const rewritten = pathPart === '/v1/ai'
    ? '/v1'
    : pathPart.startsWith('/v1/ai/')
      ? `/v1${pathPart.slice('/v1/ai'.length)}`
      : pathPart
  return queryPart !== undefined ? `${rewritten}?${queryPart}` : rewritten
}

/** Classify an incoming request path into its canonical handler. */
export function classifyRequestRoute(opts: {
  readonly urlPath: string
  readonly mode: ProxyMode
  readonly hasBearer: boolean
}): RouteDecision {
  const { urlPath, mode, hasBearer } = opts

  if (urlPath === '/__oss_hmr') {
    return { kind: 'hmr' }
  }

  if (urlPath === '/healthz' || urlPath === '/readyz' || urlPath === '/metrics') {
    return { kind: 'operational', path: urlPath }
  }

  const forbidden = matchForbiddenRoute(urlPath)
  if (forbidden) {
    return { kind: 'forbidden', prefix: forbidden.prefix, replacement: forbidden.replacement }
  }

  if (urlPath === '/v1/platform/health') {
    return { kind: 'platform-health' }
  }

  if (matchesPrefix(urlPath, '/v1/node')) {
    return { kind: 'node', mode, hasBearer }
  }

  if (matchesPrefix(urlPath, '/v1/ai')) {
    return { kind: 'ai', mode, hasBearer }
  }

  if (matchesPrefix(urlPath, '/v1') || matchesPrefix(urlPath, '/zap')) {
    return { kind: 'service', mode, hasBearer }
  }

  return { kind: 'static' }
}
