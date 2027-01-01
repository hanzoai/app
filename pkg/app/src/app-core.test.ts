import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import {
  cloudRequest,
  downloadDataUrl,
  downloadTextFile,
  uid,
} from './app-client'
import {
  HANZO_APP_BRIDGE_PROTOCOL,
  createDefaultMcpTools,
  executeLocalMcpTool,
  invokeCloudMcp,
} from './app-mcp'
import {
  DEFAULT_APP_STORAGE_PREFIX,
  applyScriptStep,
  createBrowserStore,
  createDefaultDemoScript,
  createMemoryStore,
  readStoredJson,
  writeStoredJson,
} from './app-state'

function createFakeStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(String(key)) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => void map.delete(String(key)),
    setItem: (key, value) => void map.set(String(key), String(value)),
  }
}

describe('app-client', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  test('cloudRequest normalizes URL, sets bearer & JSON headers, and parses JSON', async () => {
    let seenUrl = ''
    let seenInit: RequestInit | undefined
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(input)
      seenInit = init
      return new Response(JSON.stringify({ ok: true, items: [1, 2, 3] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }) as typeof fetch

    const res = await cloudRequest<{ ok: boolean; items: number[] }>(
      'https://api.hanzo.ai///',
      'v1/apps/list',
      'tok_test_123',
      { method: 'POST', body: JSON.stringify({ limit: 3 }) },
    )

    expect(seenUrl).toBe('https://api.hanzo.ai/v1/apps/list')
    const headers = new Headers(seenInit?.headers)
    expect(headers.get('Authorization')).toBe('Bearer tok_test_123')
    expect(headers.get('Accept')).toBe('application/json')
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(res).toEqual({ ok: true, status: 200, data: { ok: true, items: [1, 2, 3] } })
  })

  test('cloudRequest extracts structured error messages and handles non-JSON/network errors', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: 'quota exceeded' }), { status: 429 })) as typeof fetch

    const errRes = await cloudRequest('https://api.hanzo.ai', '/v1/run', null)
    expect(errRes).toEqual({ ok: false, status: 429, error: 'quota exceeded' })

    globalThis.fetch = (async () => new Response('plain text ok', { status: 200 })) as typeof fetch
    const textRes = await cloudRequest<string>('https://api.hanzo.ai', '/v1/health', null)
    expect(textRes).toEqual({ ok: true, status: 200, data: 'plain text ok' })

    globalThis.fetch = (async () => {
      throw new Error('network offline')
    }) as typeof fetch
    const netRes = await cloudRequest('https://api.hanzo.ai', '/v1/health', null)
    expect(netRes).toEqual({ ok: false, status: 0, error: 'network offline' })
  })

  test('cloudRequest enforces timeoutMs when signal is not supplied', async () => {
    globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new Error('aborted by timeout'))
        })
      })) as typeof fetch

    const res = await cloudRequest('https://api.hanzo.ai', '/v1/slow', null, {
      timeoutMs: 30,
    })
    expect(res.ok).toBe(false)
    expect(res.status).toBe(0)
    expect(res.error).toContain('aborted')
  })

  test('uid generates prefixed unique IDs and download helpers do not throw without DOM', () => {
    const a = uid('note')
    const b = uid('note')
    expect(a.startsWith('note_')).toBe(true)
    expect(b.startsWith('note_')).toBe(true)
    expect(a).not.toBe(b)
    expect(() => downloadTextFile('a.txt', 'hello')).not.toThrow()
    expect(() => downloadDataUrl('a.png', 'data:image/png;base64,AA==')).not.toThrow()
  })
})

describe('app-state', () => {
  test('createMemoryStore isolates state, clones objects, notifies subscribers, and resets cleanly', () => {
    const initial = { doc: { title: 'Draft', tags: ['v1'] }, count: 1 }
    const storeA = createMemoryStore(initial)
    const storeB = createMemoryStore({ count: 99 })

    // Mutating initial input after creation must not leak into storeA
    initial.doc.title = 'MutatedOutside'
    expect(storeA.get('doc', { title: '', tags: [] as string[] })).toEqual({
      title: 'Draft',
      tags: ['v1'],
    })

    // Mutating value returned by get() must not leak back into storeA
    const fetched = storeA.get('doc', { title: '', tags: [] as string[] })
    fetched.tags.push('mutated')
    expect(storeA.get('doc', { title: '', tags: [] as string[] }).tags).toEqual(['v1'])

    const events: Array<string | null> = []
    const unsub = storeA.subscribe((k) => events.push(k))

    storeA.set('count', 42)
    expect(storeA.get('count', 0)).toBe(42)
    expect(storeB.get('count', 0)).toBe(99)
    expect(events).toEqual(['count'])

    storeA.restore({ count: 7, extra: true })
    expect(storeA.snapshot()).toEqual({ count: 7, extra: true })
    expect(events).toEqual(['count', null])

    storeA.reset()
    expect(storeA.snapshot()).toEqual({ doc: { title: 'Draft', tags: ['v1'] }, count: 1 })
    expect(events).toEqual(['count', null, null])

    unsub()
    storeA.set('count', 500)
    expect(events).toEqual(['count', null, null])
  })

  test('createBrowserStore scopes localStorage keys by prefix and isolates sibling prefixes', () => {
    const storage = createFakeStorage()
    const prevWindow = (globalThis as Record<string, unknown>).window
    ;(globalThis as Record<string, unknown>).window = {
      localStorage: storage,
      addEventListener: () => {},
      removeEventListener: () => {},
    }

    try {
      const store = createBrowserStore('hanzo.test.a.')
      const sibling = createBrowserStore('hanzo.test.b.')

      store.set('theme', 'dark')
      store.set('items', [1, 2])
      sibling.set('theme', 'light')

      expect(store.get('theme', '')).toBe('dark')
      expect(store.snapshot()).toEqual({ theme: 'dark', items: [1, 2] })
      expect(sibling.snapshot()).toEqual({ theme: 'light' })

      store.restore({ replaced: true })
      expect(store.snapshot()).toEqual({ replaced: true })
      expect(sibling.snapshot()).toEqual({ theme: 'light' })

      store.reset()
      expect(store.snapshot()).toEqual({})
      expect(sibling.snapshot()).toEqual({ theme: 'light' })

      // Corrupt JSON falls back safely
      storage.setItem(`${DEFAULT_APP_STORAGE_PREFIX}bad`, '{not-json')
      expect(readStoredJson('bad', 'fallback')).toBe('fallback')
      writeStoredJson('good', { ok: true })
      expect(readStoredJson('good', { ok: false })).toEqual({ ok: true })
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window
      } else {
        ;(globalThis as Record<string, unknown>).window = prevWindow
      }
    }
  })

  test('createDefaultDemoScript and applyScriptStep execute state transitions and return cursor state', () => {
    const steps = createDefaultDemoScript('Hanzo Notes', 'HIP-012')
    expect(steps.length).toBeGreaterThanOrEqual(3)
    expect(steps[0].caption).toContain('Hanzo Notes (HIP-012)')

    const store = createMemoryStore({ count: 0, filter: 'all' })

    const cursor1 = applyScriptStep(store, {
      label: 'Filter active',
      target: 'filter-active',
      click: true,
      statePatch: { filter: 'active', count: 3 },
    })
    expect(cursor1).toEqual({
      target: 'filter-active',
      clicking: true,
      caption: 'Filter active',
    })
    expect(store.snapshot()).toEqual({ count: 3, filter: 'active' })

    const cursor2 = applyScriptStep(store, {
      caption: 'Set draft',
      setKey: 'draft',
      setValue: 'hello',
    })
    expect(cursor2).toEqual({ target: null, clicking: false, caption: 'Set draft' })
    expect(store.get('draft', '')).toBe('hello')

    applyScriptStep(store, {
      resetState: true,
      statePatch: { filter: 'pinned' },
    })
    expect(store.snapshot()).toEqual({ count: 0, filter: 'pinned' })

    applyScriptStep(store, {
      stateRestore: { fresh: true },
    })
    expect(store.snapshot()).toEqual({ fresh: true })
  })
})

describe('app-mcp', () => {
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    globalThis.fetch = originalFetch
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  test('createDefaultMcpTools produces canonical tool definitions for any app catalog entry', () => {
    const tools = createDefaultMcpTools({
      appId: 'sheets',
      appName: 'Hanzo Sheets',
      suite: 'Office',
      hip: 'HIP-021',
    })
    const names = tools.map((t) => t.name)
    expect(names).toEqual([
      'sheets.get_state',
      'sheets.set_state',
      'sheets.reset_state',
      'sheets.ai_assist',
      'sheets.export',
    ])
    expect(HANZO_APP_BRIDGE_PROTOCOL).toBe('hanzo.app.bridge.v1')
  })

  test('executeLocalMcpTool reads, writes, patches, exports, assists, and resets sandboxed store', () => {
    const store = createMemoryStore({ cells: { A1: 10 } })

    const setRes = executeLocalMcpTool(store, 'sheets', 'sheets.set_state', {
      key: 'title',
      value: 'Q1 Budget',
    })
    expect(setRes.ok).toBe(true)
    expect(store.get('title', '')).toBe('Q1 Budget')

    const getKeyRes = executeLocalMcpTool(store, 'sheets', 'get_state', { key: 'title' })
    expect(getKeyRes.ok).toBe(true)
    expect(getKeyRes.data).toEqual({ key: 'title', value: 'Q1 Budget' })

    const patchRes = executeLocalMcpTool(store, 'sheets', 'sheets.patch_state', {
      patch: { currency: 'USD', locked: false },
    })
    expect(patchRes.ok).toBe(true)

    const exportRes = executeLocalMcpTool(store, 'sheets', 'sheets.export', { format: 'json' })
    expect(exportRes.ok).toBe(true)
    expect((exportRes.data as { snapshot: Record<string, unknown> }).snapshot).toEqual({
      cells: { A1: 10 },
      title: 'Q1 Budget',
      currency: 'USD',
      locked: false,
    })

    const aiRes = executeLocalMcpTool(store, 'sheets', 'sheets.ai_assist', {
      prompt: 'Summarize Q1 budget',
    })
    expect(aiRes.ok).toBe(true)
    expect((aiRes.data as { stateKeys: string[] }).stateKeys).toContain('title')

    const resetRes = executeLocalMcpTool(store, 'sheets', 'sheets.reset_state')
    expect(resetRes.ok).toBe(true)
    expect(store.snapshot()).toEqual({ cells: { A1: 10 } })

    const invalidKey = executeLocalMcpTool(store, 'sheets', 'sheets.set_state', { key: '' })
    expect(invalidKey.ok).toBe(false)

    const unknown = executeLocalMcpTool(store, 'sheets', 'sheets.nonexistent')
    expect(unknown.ok).toBe(false)
    expect(unknown.error).toContain('Unknown local MCP tool')
  })

  test('invokeCloudMcp sends JSON-RPC 2.0 request to /v1/mcp and unwraps result or error', async () => {
    let seenUrl = ''
    let seenBody: Record<string, unknown> | null = null
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(input)
      seenBody = JSON.parse(String(init?.body ?? '{}'))
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: seenBody?.id,
          result: { content: [{ type: 'text', text: 'synced' }] },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }) as typeof fetch

    const okRes = await invokeCloudMcp<{ content: Array<{ type: string; text: string }> }>(
      'https://api.hanzo.ai',
      'tok_mcp',
      'sheets.export',
      { format: 'json' },
    )
    expect(seenUrl).toBe('https://api.hanzo.ai/v1/mcp')
    expect(seenBody?.jsonrpc).toBe('2.0')
    expect(seenBody?.method).toBe('tools/call')
    expect(seenBody?.params).toEqual({ name: 'sheets.export', arguments: { format: 'json' } })
    expect(okRes.ok).toBe(true)
    expect(okRes.data?.content[0].text).toBe('synced')

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: '1',
          error: { code: -32601, message: 'Method not found' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch

    const rpcErr = await invokeCloudMcp('https://api.hanzo.ai', 'tok_mcp', 'bad.tool')
    expect(rpcErr.ok).toBe(false)
    expect(rpcErr.error).toBe('Method not found')
  })
})
