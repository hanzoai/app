import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CLOUD_API_URL,
  DEFAULT_ENGINE_URL,
  DEFAULT_HANZOD_URL,
  DEFAULT_IAM_URL,
  normalizeIamOrigin,
  probeLocalBackends,
  resolveOssEndpoints,
  sendLocalEngineChat,
} from './runtime.ts'

describe('OSS local runner runtime', () => {
  it('enforces unified https://hanzo.ai issuer and never hanzo.id', () => {
    expect(normalizeIamOrigin()).toBe('https://hanzo.ai')
    expect(normalizeIamOrigin('https://hanzo.id')).toBe('https://hanzo.ai')
    expect(normalizeIamOrigin('https://hanzo.ai/')).toBe('https://hanzo.ai')
  })

  it('defaults to local sovereign mode on localhost and cloud mode on remote origins', () => {
    const local = resolveOssEndpoints({
      locationOrigin: 'http://127.0.0.1:3000',
      locationHostname: '127.0.0.1',
    })
    expect(local.mode).toBe('local')
    expect(local.apiOrigin).toBe('http://127.0.0.1:3000')
    expect(local.iamOrigin).toBe(DEFAULT_IAM_URL)
    expect(local.hanzodOrigin).toBe(DEFAULT_HANZOD_URL)
    expect(local.engineOrigin).toBe(DEFAULT_ENGINE_URL)

    const remote = resolveOssEndpoints({
      locationOrigin: 'https://oss.example.com',
      locationHostname: 'oss.example.com',
    })
    expect(remote.mode).toBe('cloud')
    expect(remote.apiOrigin).toBe(DEFAULT_CLOUD_API_URL)
    expect(remote.iamOrigin).toBe(DEFAULT_IAM_URL)
  })

  it('respects explicit cloud mode selection on localhost', () => {
    const cloud = resolveOssEndpoints({
      locationOrigin: 'http://127.0.0.1:3000',
      locationHostname: '127.0.0.1',
      storedMode: 'cloud',
    })
    expect(cloud.mode).toBe('cloud')
    expect(cloud.iamOrigin).toBe('https://hanzo.ai')
  })

  it('probes local node and AI engine health via canonical /v1/platform/health', async () => {
    const seen: string[] = []
    const snap = await probeLocalBackends('http://127.0.0.1:3000', async (input) => {
      seen.push(String(input))
      return new Response(
        JSON.stringify({
          ok: true,
          node: { url: DEFAULT_HANZOD_URL, online: true, info: { hostname: 'devbox' } },
          ai: { url: DEFAULT_ENGINE_URL, online: true, models: ['zen-coder-7b'] },
        }),
        { status: 200 },
      )
    })
    expect(seen).toEqual(['http://127.0.0.1:3000/v1/platform/health'])
    expect(snap.hanzodOnline).toBe(true)
    expect(snap.hanzodLabel).toBe('Local (devbox)')
    expect(snap.engineOnline).toBe(true)
    expect(snap.engineModels).toEqual(['zen-coder-7b'])
  })

  it('sends sovereign local chat to canonical /v1/ai/chat/completions', async () => {
    const seen: string[] = []
    const reply = await sendLocalEngineChat({
      messages: [{ role: 'user', content: 'hello' }],
      model: 'zen-local',
      signal: new AbortController().signal,
      origin: 'http://127.0.0.1:3000',
      fetchImpl: async (input) => {
        const url = String(input)
        seen.push(url)
        return new Response(
          JSON.stringify({ choices: [{ message: { content: 'Hello from local AI' } }] }),
          { status: 200 },
        )
      },
    })
    expect(seen).toEqual(['http://127.0.0.1:3000/v1/ai/chat/completions'])
    expect(reply).toBe('Hello from local AI')
  })
})
