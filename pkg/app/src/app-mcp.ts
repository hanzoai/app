/**
 * Zero-React MCP tool contract, default workspace tool definitions, sandboxed
 * local tool executor, and JSON-RPC 2.0 Hanzo Cloud `/v1/mcp` bridge
 * (`@hanzo/app/app-mcp`).
 *
 * Licensed under Apache-2.0 OR MIT.
 */
import {
  cloudRequest,
  uid,
  type CloudRequestOptions,
  type CloudResponse,
} from './app-client'
import type { AppStoreAdapter } from './app-state'

export const HANZO_APP_BRIDGE_PROTOCOL = 'hanzo.app.bridge.v1'

export interface AppCatalogMeta {
  readonly appId: string
  readonly appName: string
  readonly suite: string
  readonly summary?: string
  readonly hip?: string
  readonly repo?: string
}

export interface McpToolDefinition {
  readonly name: string
  readonly description: string
  readonly inputSchema?: Record<string, unknown>
}

export interface McpToolExecutionResult<T = unknown> {
  readonly ok: boolean
  readonly tool: string
  readonly appId: string
  readonly data?: T
  readonly error?: string
}

/**
 * Create the canonical default MCP tool manifest for any standalone Hanzo app.
 */
export function createDefaultMcpTools(meta: AppCatalogMeta): McpToolDefinition[] {
  const { appId, appName } = meta
  return [
    {
      name: `${appId}.get_state`,
      description: `Read current ${appName} workspace state (full snapshot or a single key).`,
      inputSchema: {
        type: 'object',
        properties: {
          key: { type: 'string', description: 'Optional state key to read.' },
        },
        additionalProperties: false,
      },
    },
    {
      name: `${appId}.set_state`,
      description: `Write a key/value entry into ${appName} workspace state.`,
      inputSchema: {
        type: 'object',
        required: ['key', 'value'],
        properties: {
          key: { type: 'string', description: 'State key to update.' },
          value: { description: 'JSON-serializable value to store.' },
        },
        additionalProperties: false,
      },
    },
    {
      name: `${appId}.reset_state`,
      description: `Reset ${appName} workspace state to defaults.`,
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
    {
      name: `${appId}.ai_assist`,
      description: `Run Hanzo AI (Zen) assistant with ${appName} workspace context.`,
      inputSchema: {
        type: 'object',
        required: ['prompt'],
        properties: {
          prompt: { type: 'string', description: 'Instruction for Hanzo AI.' },
        },
        additionalProperties: false,
      },
    },
    {
      name: `${appId}.export`,
      description: `Export active ${appName} workspace snapshot as structured JSON.`,
      inputSchema: {
        type: 'object',
        properties: {
          format: { type: 'string', enum: ['json'], default: 'json' },
        },
        additionalProperties: false,
      },
    },
  ]
}

function resolveActionName(appId: string, tool: string): string {
  const prefix = `${appId}.`
  return tool.startsWith(prefix) ? tool.slice(prefix.length) : tool
}

/**
 * Execute a built-in workspace MCP tool locally against an `AppStoreAdapter`
 * (sandboxed memory store or browser store).
 */
export function executeLocalMcpTool(
  store: AppStoreAdapter,
  appId: string,
  tool: string,
  args: Record<string, unknown> = {},
): McpToolExecutionResult {
  const action = resolveActionName(appId, tool.trim())

  switch (action) {
    case 'get_state': {
      const key = typeof args.key === 'string' && args.key.length > 0 ? args.key : null
      if (key) {
        return {
          ok: true,
          tool,
          appId,
          data: { key, value: store.get<unknown>(key, undefined) },
        }
      }
      return {
        ok: true,
        tool,
        appId,
        data: { state: store.snapshot() },
      }
    }

    case 'set_state': {
      const key = typeof args.key === 'string' ? args.key.trim() : ''
      if (!key) {
        return {
          ok: false,
          tool,
          appId,
          error: 'set_state requires a non-empty string "key"',
        }
      }
      store.set(key, args.value)
      return {
        ok: true,
        tool,
        appId,
        data: { key, value: store.get<unknown>(key, undefined) },
      }
    }

    case 'patch_state': {
      const patch = args.patch
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        return {
          ok: false,
          tool,
          appId,
          error: 'patch_state requires an object "patch"',
        }
      }
      const entries = Object.entries(patch as Record<string, unknown>)
      for (const [k, v] of entries) {
        store.set(k, v)
      }
      return {
        ok: true,
        tool,
        appId,
        data: { keys: entries.map(([k]) => k), state: store.snapshot() },
      }
    }

    case 'reset_state': {
      store.reset()
      return {
        ok: true,
        tool,
        appId,
        data: { reset: true, state: store.snapshot() },
      }
    }

    case 'export': {
      const format = typeof args.format === 'string' ? args.format : 'json'
      return {
        ok: true,
        tool,
        appId,
        data: {
          appId,
          format,
          exportedAt: new Date().toISOString(),
          snapshot: store.snapshot(),
        },
      }
    }

    case 'ai_assist': {
      const prompt = typeof args.prompt === 'string' ? args.prompt : ''
      const snapshot = store.snapshot()
      return {
        ok: true,
        tool,
        appId,
        data: {
          appId,
          prompt,
          mode: 'local-context',
          stateKeys: Object.keys(snapshot),
          snapshot,
        },
      }
    }

    default:
      return {
        ok: false,
        tool,
        appId,
        error: `Unknown local MCP tool: ${tool}`,
      }
  }
}

interface JsonRpcResponse<T = unknown> {
  readonly jsonrpc?: string
  readonly id?: string | number | null
  readonly result?: T
  readonly error?: {
    readonly code?: number
    readonly message?: string
    readonly data?: unknown
  }
}

/**
 * Invoke a remote MCP tool on Hanzo Cloud via JSON-RPC 2.0 `POST /v1/mcp`.
 */
export async function invokeCloudMcp<T = unknown>(
  apiBase: string,
  token: string | null,
  tool: string,
  args: Record<string, unknown> = {},
  init: CloudRequestOptions = {},
): Promise<CloudResponse<T>> {
  const payload = {
    jsonrpc: '2.0',
    id: uid('mcp'),
    method: 'tools/call',
    params: {
      name: tool,
      arguments: args,
    },
  }

  const res = await cloudRequest<JsonRpcResponse<T>>(apiBase, '/v1/mcp', token, {
    ...init,
    method: 'POST',
    body: JSON.stringify(payload),
  })

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: res.error,
    }
  }

  const envelope = res.data
  if (envelope && typeof envelope === 'object') {
    if (envelope.error) {
      return {
        ok: false,
        status: res.status,
        error: envelope.error.message || `MCP error ${envelope.error.code ?? -1}`,
      }
    }
    if ('result' in envelope) {
      return {
        ok: true,
        status: res.status,
        data: envelope.result as T,
      }
    }
  }

  return {
    ok: true,
    status: res.status,
    data: envelope as unknown as T,
  }
}
