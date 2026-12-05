import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CLOUD_API_URL,
  DEFAULT_IAM_URL,
  fetchCapabilities,
  normalizeIamOrigin,
  resolveOssEndpoints,
  sendUnifiedChat,
} from './runtime.ts'

describe('OSS deployment-invariant runtime client', () => {
  it('enforces unified https://hanzo.ai issuer and never hanzo.id', () => {
    expect(normalizeIamOrigin()).toBe('https://hanzo.ai')
    expect(normalizeIamOrigin('https://hanzo.id')).toBe('https://hanzo.ai')
    expect(normalizeIamOrigin('https://hanzo.ai/')).toBe('https://hanzo.ai')
  })

  it('defaults to private placement on localhost and cloud on remote origins without leaking internal ports', () => {
    const local = resolveOssEndpoints({
      locationOrigin: 'http://127.0.0.1:3000',
      locationHostname: '127.0.0.1',
    })
    expect(local).toEqual({
      placement: 'private',
      apiOrigin: 'http://127.0.0.1:3000',
      iamOrigin: DEFAULT_IAM_URL,
      siteOrigin: DEFAULT_IAM_URL,
      clientId: 'hanzo-app',
    })

    const remote = resolveOssEndpoints({
      locationOrigin: 'https://oss.example.com',
      locationHostname: 'oss.example.com',
    })
    expect(remote.placement).toBe('cloud')
    expect(remote.apiOrigin).toBe(DEFAULT_CLOUD_API_URL)
  })

  it('discovers runtime capabilities exclusively via canonical GET /v1/platform/capabilities', async () => {
    const seen: string[] = []
    const caps = await fetchCapabilities('http://127.0.0.1:3000', async (input) => {
      seen.push(String(input))
      return new Response(
        JSON.stringify({
          api_version: '1',
          placement: 'private',
          capabilities: {
            chat: { available: true, streaming: true },
            embeddings: { available: true },
            storage: { available: true },
            agents: { available: true },
            browser: { available: true },
            meet: { available: false, reason: 'not_configured' },
            billing: { available: false, reason: 'offline' },
          },
        }),
        { status: 200 },
      )
    })

    expect(seen).toEqual(['http://127.0.0.1:3000/v1/platform/capabilities'])
    expect(caps.placement).toBe('private')
    expect(caps.capabilities.chat).toEqual({ available: true, streaming: true })
    expect(caps.capabilities.billing.reason).toBe('offline')
  })

  it('submits ONE request to canonical /v1/ai/chat/completions with SSE streaming enabled and no backend-specific URLs', async () => {
    const seen: Array<{ url: string; stream: boolean }> = []
    const deltas: string[] = []
    const encoder = new TextEncoder()

    const reply = await sendUnifiedChat({
      messages: [{ role: 'user', content: 'hello' }],
      model: 'zen4-nano',
      signal: new AbortController().signal,
      apiOrigin: 'http://127.0.0.1:3000',
      onDelta: (chunk) => deltas.push(chunk),
      fetchImpl: async (input, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { stream?: boolean }
        seen.push({ url: String(input), stream: Boolean(body.stream) })
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(
              encoder.encode('data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n'),
            )
            controller.enqueue(
              encoder.encode('data: {"choices":[{"delta":{"content":"sovereign"}}]}\n\n'),
            )
            controller.enqueue(encoder.encode('data: [DONE]\n\n'))
            controller.close()
          },
        })
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        })
      },
    })

    expect(seen).toEqual([{ url: 'http://127.0.0.1:3000/v1/ai/chat/completions', stream: true }])
    expect(deltas).toEqual(['Hello ', 'sovereign'])
    expect(reply).toBe('Hello sovereign')
  })
})
