// @vitest-environment happy-dom
import { act, createElement, type ReactElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { part } = vi.hoisted(() => {
  type Part = {
    children?: ReactNode
    render?: ReactElement | string
    'aria-label'?: string
    'data-connector'?: string
    disabled?: boolean
    onClick?: () => void
  }
  const part = ({ children, render, 'aria-label': label, 'data-connector': dc, disabled, onClick }: Part) =>
    createElement(
      typeof render === 'string' ? render : 'div',
      { 'aria-label': label, 'data-connector': dc, disabled, onClick },
      children,
    )
  return { part }
})

vi.mock('@hanzo/gui', () => ({
  Input: ({ 'aria-label': label, placeholder, value, onChange, type }: Record<string, unknown>) =>
    createElement('input', { 'aria-label': label, placeholder, value, onChange, type }),
  Text: part,
  XStack: part,
  YStack: part,
}))

vi.mock('@hanzo/ui', () => ({
  Box: part,
  Dialog: ({ children, open }: { children: ReactNode; open?: boolean }) =>
    open ? createElement('div', { 'data-slot': 'dialog' }, children) : null,
  DialogContent: part,
  DialogTitle: part,
  SizableText: part,
  Text: part,
  View: part,
  XStack: part,
  YStack: part,
}))

vi.mock('@hanzo/i18n/react', () => ({
  useI18n: () => ({
    t: (s: string, vars?: Record<string, unknown>) =>
      vars ? s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? '')) : s,
  }),
}))

vi.mock('@hanzo/iam/react', () => ({
  useIam: () => ({ isAuthenticated: true, accessToken: 'tok_test' }),
}))

vi.mock('../lib/api', () => ({ api: () => 'https://api.hanzo.ai' }))
vi.mock('../lib/session', () => ({ scope: () => ({ Authorization: 'Bearer tok_test' }) }))
vi.mock('../lib/destination', () => ({ enter: vi.fn() }))

import { CONNECTOR_CATALOG, ConnectorsCatalog } from './ConnectorsDialog'

describe('ConnectorsCatalog Gmail & Official MCP', () => {
  let calls: { path: string; method: string; body?: unknown }[]
  let box: HTMLElement
  let root: Root

  const settle = () =>
    act(async () => {
      for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0))
    })

  beforeEach(() => {
    calls = []
    box = document.createElement('div')
    document.body.appendChild(box)
    root = createRoot(box)
  })

  afterEach(() => {
    act(() => root.unmount())
    box.remove()
    vi.unstubAllGlobals()
  })

  test('catalog keeps Gmail separate from org Google Drive and exposes Official Google MCP endpoints', () => {
    const gmail = CONNECTOR_CATALOG.find((c) => c.id === 'gmail')
    const drive = CONNECTOR_CATALOG.find((c) => c.id === 'google-drive')
    const calendar = CONNECTOR_CATALOG.find((c) => c.id === 'google-calendar')

    expect(gmail?.providerId).toBeUndefined()
    expect(gmail?.mcpEndpoint).toBe('https://gmailmcp.googleapis.com/mcp/v1')
    expect(drive?.providerId).toBe('google')
    expect(drive?.mcpEndpoint).toBe('https://drivemcp.googleapis.com/mcp/v1')
    expect(calendar?.providerId).toBe('google')
    expect(calendar?.mcpEndpoint).toBe('https://calendarmcp.googleapis.com/mcp/v1')
  })

  test('Connect Gmail calls /v1/provider/google/user/connect (not org Drive /v1/provider/google/connect)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
        const path = url.replace('https://api.hanzo.ai', '')
        calls.push({ path, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(init.body) : undefined })
        if (path === '/v1/provider/google/user/connect') {
          return { ok: true, status: 200, json: async () => ({ authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=cid' }) }
        }
        return { ok: true, status: 200, json: async () => ({}) }
      }),
    )
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null)

    act(() => root.render(createElement(ConnectorsCatalog)))
    await settle()

    const connectBtn = box.querySelector('button[aria-label="Connect Gmail"]') as HTMLButtonElement
    expect(connectBtn).toBeTruthy()
    act(() => connectBtn.click())
    await settle()

    expect(calls.some((c) => c.path === '/v1/provider/google/user/connect' && c.method === 'POST')).toBe(true)
    expect(calls.some((c) => c.path === '/v1/provider/google/connect')).toBe(false)
    expect(openSpy).toHaveBeenCalledWith(
      'https://accounts.google.com/o/oauth2/v2/auth?client_id=cid',
      '_blank',
      'noopener,noreferrer',
    )
  })

  test('Add Official MCP registers https://gmailmcp.googleapis.com/mcp/v1 on /v1/tool/mcp/servers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
        const path = url.replace('https://api.hanzo.ai', '')
        calls.push({ path, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(init.body) : undefined })
        return { ok: true, status: 200, json: async () => ({}) }
      }),
    )

    act(() => root.render(createElement(ConnectorsCatalog)))
    await settle()

    const mcpBtn = box.querySelector('button[aria-label="Configure Gmail Official MCP"]') as HTMLButtonElement
    expect(mcpBtn).toBeTruthy()
    act(() => mcpBtn.click())
    await settle()

    const addBtn = Array.from(box.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('Add Official MCP'),
    )!
    expect(addBtn).toBeTruthy()
    act(() => addBtn.click())
    await settle()

    expect(calls).toContainEqual({
      path: '/v1/tool/mcp/servers',
      method: 'POST',
      body: {
        name: 'gmail-mcp',
        url: 'https://gmailmcp.googleapis.com/mcp/v1',
        transport: 'streamable-http',
      },
    })
  })
})
