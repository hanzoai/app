import { describe, expect, it } from 'vitest'
import {
  OAUTH_RETURN_CHANNEL,
  completeParkedOAuthGrant,
  oauthReturnUrlForHost,
  parseOAuthReturn,
  resetCompletedGrantsForTest,
  stripOAuthReturnParams,
  summarizeGitHubConnection,
} from './oauth-return'

describe('oauth-return', () => {
  it('parses connected, complete, and error query states', () => {
    expect(parseOAuthReturn('?connected=github&account=octocat')).toEqual({
      kind: 'connected',
      provider: 'github',
      account: 'octocat',
    })
    expect(parseOAuthReturn('?complete=github&grant=grant_12345678')).toEqual({
      kind: 'complete',
      provider: 'github',
      grant: 'grant_12345678',
    })
    expect(parseOAuthReturn('?error=github&reason=access_denied')).toEqual({
      kind: 'error',
      provider: 'github',
      reason: 'access_denied',
    })
    expect(parseOAuthReturn('?foo=bar')).toBeNull()
  })

  it('strips oauth callback params and preserves non-oauth params', () => {
    expect(stripOAuthReturnParams('/settings', '?connected=github&account=a&tab=git')).toBe('/settings?tab=git')
    expect(stripOAuthReturnParams('/', '?complete=github&grant=12345678')).toBe('/')
  })

  it('allows localhost and first-party origins for oauthReturnUrlForHost', () => {
    expect(oauthReturnUrlForHost('http://127.0.0.1:3000')).toBe('http://127.0.0.1:3000/?at=-/settings/integrations')
    expect(oauthReturnUrlForHost('https://hanzo.ai')).toBe('https://hanzo.ai/?at=-/settings/integrations')
    expect(oauthReturnUrlForHost('https://evil.example')).toBe('https://hanzo.app/?at=-/settings/integrations')
  })

  it('summarizes personal OAuth and org GitHub App installations', () => {
    expect(summarizeGitHubConnection({ connected: true, login: 'alice' }, [])).toMatchObject({
      connected: true,
      userConnected: true,
      appConnected: false,
      badgeLabel: 'Connected (@alice)',
    })
    expect(
      summarizeGitHubConnection(null, [{ connected: true, login: 'hanzoai', grant: 'all' }]),
    ).toMatchObject({
      connected: true,
      userConnected: false,
      appConnected: true,
      badgeLabel: 'Connected (@hanzoai)',
      installationsLabel: '@hanzoai (all repos)',
    })
  })

  it('completes and deduplicates parked OAuth grants', async () => {
    resetCompletedGrantsForTest()
    let calls = 0
    const mockFetch: typeof fetch = async () => {
      calls++
      return new Response(JSON.stringify({ login: 'octocat' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    const [a, b] = await Promise.all([
      completeParkedOAuthGrant({
        apiBase: 'https://api.hanzo.ai',
        provider: 'github',
        grant: 'grant_abcdefgh',
        token: 'tok',
        fetchImpl: mockFetch,
      }),
      completeParkedOAuthGrant({
        apiBase: 'https://api.hanzo.ai',
        provider: 'github',
        grant: 'grant_abcdefgh',
        token: 'tok',
        fetchImpl: mockFetch,
      }),
    ])
    expect(calls).toBe(1)
    expect(a).toEqual({ type: OAUTH_RETURN_CHANNEL, provider: 'github', ok: true, account: 'octocat' })
    expect(b).toEqual(a)
  })
})
