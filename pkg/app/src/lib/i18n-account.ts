import type { Account } from '@hanzo/i18n/react'

function decodeJwtSub(accessToken: string | null | undefined): string | undefined {
  if (!accessToken) return undefined
  try {
    const part = accessToken.split('.')[1]
    if (!part) return undefined
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')
    const decoded =
      typeof atob === 'function' ? atob(padded) : Buffer.from(padded, 'base64').toString('utf8')
    const claims = JSON.parse(decoded) as { sub?: unknown }
    return typeof claims.sub === 'string' && claims.sub ? claims.sub : undefined
  } catch {
    return undefined
  }
}

export function resolveI18nUserId(
  isAuthenticated: boolean,
  user: unknown,
  accessToken: string | null | undefined,
): string | undefined {
  if (!isAuthenticated) return undefined
  const sub = decodeJwtSub(accessToken)
  if (sub) return sub
  const raw = user as Record<string, unknown> | null | undefined
  if (typeof raw?.sub === 'string' && raw.sub) return raw.sub
  if (typeof raw?.id === 'string' && raw.id) return raw.id
  return undefined
}

export function resolveI18nAccount(
  isAuthenticated: boolean,
  apiBase: string,
  accessToken: string | null | undefined,
): Account | undefined {
  if (!isAuthenticated || !accessToken) return undefined
  return { base: apiBase, token: accessToken }
}
