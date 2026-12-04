import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  clearTeamModelsCache,
  deviceModelId,
  extractConnectedProviders,
  fetchTeamAiSnapshot,
  isConnectedProviderModel,
  parseDeviceModelId,
  streamDeviceChat,
  synthesizeDeviceModels,
  type TeamDevice,
} from './teamModels'

afterEach(() => {
  clearTeamModelsCache()
})

describe('parseDeviceModelId & deviceModelId', () => {
  test('parses personal device and team model identifiers including colons in model tags', () => {
    const personal = deviceModelId('device', 'dev_mac1', 'ollama', 'llama3.3:70b')
    expect(personal).toBe('device:dev_mac1:ollama:llama3.3:70b')
    expect(parseDeviceModelId(personal)).toEqual({
      scope: 'device',
      deviceId: 'dev_mac1',
      provider: 'ollama',
      model: 'llama3.3:70b',
    })

    const team = deviceModelId('team', 'dev_gpu9', 'vllm', 'qwen3:32b-q4')
    expect(parseDeviceModelId(team)).toEqual({
      scope: 'team',
      deviceId: 'dev_gpu9',
      provider: 'vllm',
      model: 'qwen3:32b-q4',
    })
  })

  test('returns null for non-device models and malformed ids', () => {
    expect(parseDeviceModelId('enso-auto')).toBeNull()
    expect(parseDeviceModelId('openai/gpt-5')).toBeNull()
    expect(parseDeviceModelId('device:only-two:parts')).toBeNull()
    expect(parseDeviceModelId('device::ollama:llama3')).toBeNull()
    expect(parseDeviceModelId('')).toBeNull()
    expect(parseDeviceModelId(null)).toBeNull()
  })
})

describe('synthesizeDeviceModels', () => {
  test('synthesizes My Devices and Connected Team catalog entries with class=ours', () => {
    const devices: TeamDevice[] = [
      {
        id: 'dev_mac',
        name: 'MacBook Pro',
        state: 'online',
        routable: true,
        owned: true,
        share_scope: 'devices',
        providers: [
          { provider: 'ollama', instance: 'default', kind: 'local_ai', state: 'ready', models: ['llama3.3:70b', 'qwen3:8b'] },
        ],
      },
      {
        id: 'dev_spark',
        name: 'Spark GB10',
        state: 'online',
        routable: true,
        owned: false,
        owner_label: 'Alice',
        share_scope: 'team',
        providers: [
          { provider: 'ollama', instance: 'default', kind: 'local_ai', state: 'ready', models: ['zen-max-local'] },
        ],
      },
      {
        id: 'dev_offline',
        name: 'Sleeping Laptop',
        state: 'offline',
        owned: true,
        share_scope: 'devices',
        providers: [{ provider: 'ollama', instance: 'default', kind: 'local_ai', state: 'ready', models: ['mistral'] }],
      },
      {
        id: 'dev_private_teammate',
        name: 'Private Box',
        state: 'online',
        owned: false,
        owner_label: 'Bob',
        share_scope: 'private',
        providers: [{ provider: 'ollama', instance: 'default', kind: 'local_ai', state: 'ready', models: ['secret'] }],
      },
    ]

    const models = synthesizeDeviceModels(devices)
    expect(models.map((m) => m.id)).toEqual([
      'device:dev_mac:ollama:llama3.3:70b',
      'device:dev_mac:ollama:qwen3:8b',
      'team:dev_spark:ollama:zen-max-local',
    ])
    expect(models[0]).toMatchObject({
      owned_by: 'My Devices · MacBook Pro',
      class: 'ours',
      description: 'Private local AI on MacBook Pro (ollama)',
    })
    expect(models[2]).toMatchObject({
      owned_by: 'Team · Alice (Spark GB10)',
      class: 'ours',
      description: 'Shared team AI on Spark GB10 (ollama)',
    })
  })
})

describe('extractConnectedProviders & isConnectedProviderModel', () => {
  test('extracts connected org providers and team-shared KMS keys with aliases', () => {
    const connected = extractConnectedProviders(
      {
        connections: [
          { provider: 'openai', connected: true },
          { provider: 'anthropic', status: 'connected' },
          { provider: 'google', connected: false },
        ],
      },
      {
        accounts: [
          { id: 'k1', provider: 'deepseek', kind: 'key', owned: false, share_scope: 'team' },
          { id: 'k2', provider: 'mistral', kind: 'key', owned: false, share_scope: 'private' },
        ],
      },
    )

    expect(connected.has('openai')).toBe(true)
    expect(connected.has('anthropic')).toBe(true)
    expect(connected.has('deepseek')).toBe(true)
    expect(connected.has('google')).toBe(false)
    expect(connected.has('mistral')).toBe(false)

    expect(isConnectedProviderModel({ id: 'openai/gpt-5', owned_by: 'openai' }, connected)).toBe(true)
    expect(isConnectedProviderModel({ id: 'claude-opus-4-6', owned_by: 'anthropic' }, connected)).toBe(true)
    expect(isConnectedProviderModel({ id: 'deepseek/deepseek-r1', owned_by: 'deepseek' }, connected)).toBe(true)
    expect(isConnectedProviderModel({ id: 'google/gemini-2.5-pro', owned_by: 'google' }, connected)).toBe(false)
  })
})

describe('fetchTeamAiSnapshot', () => {
  test('skips all network calls when signed out', async () => {
    const fetchMock = vi.fn()
    const snap = await fetchTeamAiSnapshot({ apiBase: 'https://api.test', token: null, fetch: fetchMock as never })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(snap.models).toEqual([])
  })

  test('degrades cleanly on 404/legacy backend and caches single-flight', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/v1/devices')) {
        return new Response(
          JSON.stringify({
            devices: [
              { id: 'd1', name: 'Studio', state: 'online', providers: [{ provider: 'ollama', instance: 'default', kind: 'local_ai', state: 'ready', models: ['qwen3:8b'] }] },
            ],
          }),
        )
      }
      if (url.includes('/v1/ai/connections')) {
        return new Response(JSON.stringify({ connections: [{ provider: 'anthropic', connected: true }] }))
      }
      return new Response('not found', { status: 404 })
    })

    const [a, b] = await Promise.all([
      fetchTeamAiSnapshot({ apiBase: 'https://api.test', token: 'tok-1', org: 'hanzo', fetch: fetchMock as never }),
      fetchTeamAiSnapshot({ apiBase: 'https://api.test', token: 'tok-1', org: 'hanzo', fetch: fetchMock as never }),
    ])

    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(a.models.map((m) => m.id)).toEqual(['device:d1:ollama:qwen3:8b'])
    expect(b.connectedProviders.has('anthropic')).toBe(true)
    expect(a.billingLink).toBeNull()
  })
})

describe('streamDeviceChat', () => {
  test('dispatches lease, streams SSE deltas, and always releases lease in finally', async () => {
    const calls: Array<{ url: string; method: string; body?: string; headers?: Record<string, string> }> = []
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({
        url,
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? init.body : undefined,
        headers: init?.headers as Record<string, string>,
      })
      if (url.endsWith('/dispatch')) {
        return new Response(
          JSON.stringify({ zap: 'https://zap.dev.hanzo.ai', provider: 'ollama', instance: 'llama3.3:70b', lease: 'ls_123' }),
          { headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.endsWith('/v1/local-ai/chat')) {
        const encoder = new TextEncoder()
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n'))
            controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"world!"}}]}\n\n'))
            controller.enqueue(encoder.encode('data: [DONE]\n\n'))
            controller.close()
          },
        })
        return new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } })
      }
      if (url.endsWith('/dispatch/ls_123')) {
        return new Response(null, { status: 204 })
      }
      return new Response('unexpected', { status: 404 })
    })

    const deltas: string[] = []
    const out = await streamDeviceChat({
      apiBase: 'https://api.test',
      token: 'iam-jwt',
      org: 'hanzo',
      modelId: 'device:dev_1:ollama:llama3.3:70b',
      deviceName: 'Mac Studio',
      messages: [{ role: 'user', content: 'Hi' }],
      onDelta: (d) => deltas.push(d),
      fetch: fetchMock as never,
    })

    expect(out).toBe('Hello world!')
    expect(deltas).toEqual(['Hello ', 'world!'])
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'POST https://api.test/v1/devices/dev_1/dispatch',
      'POST https://zap.dev.hanzo.ai/v1/local-ai/chat',
      'DELETE https://api.test/v1/devices/dev_1/dispatch/ls_123',
    ])
    expect(calls[1].headers?.Authorization).toBe('Bearer iam-jwt')
    expect(calls[1].headers?.['X-Hanzo-Lease']).toBe('ls_123')
  })

  test('never falls back silently to cloud when device is offline — surfaces actionable error', async () => {
    const fetchMock = vi.fn(async () => new Response('gone', { status: 503 }))
    await expect(
      streamDeviceChat({
        apiBase: 'https://api.test',
        token: 'iam-jwt',
        modelId: 'team:dev_2:ollama:qwen3:8b',
        deviceName: 'Spark GB10',
        messages: [{ role: 'user', content: 'Hi' }],
        onDelta: () => {},
        fetch: fetchMock as never,
      }),
    ).rejects.toThrow('Spark GB10 is offline — pick another model or reconnect the device')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
