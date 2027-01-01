// @vitest-environment happy-dom
import { Window } from 'happy-dom'
import { act, cloneElement, createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

// Ensure DOM globals exist under both `bun test` and `vitest` (happy-dom).
if (typeof document === 'undefined' || typeof window === 'undefined') {
  const happy = new Window({ url: 'https://hanzo.app/' })
  const keys = [
    'window',
    'document',
    'navigator',
    'HTMLElement',
    'Element',
    'Node',
    'Event',
    'MouseEvent',
    'KeyboardEvent',
    'MessageEvent',
    'CustomEvent',
    'localStorage',
    'requestAnimationFrame',
    'cancelAnimationFrame',
  ] as const
  for (const key of keys) {
    if (key in happy && !(key in globalThis)) {
      Object.defineProperty(globalThis, key, {
        value: (happy as unknown as Record<string, unknown>)[key],
        configurable: true,
        writable: true,
      })
    }
  }
}

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function makePrimitive(defaultTag: string) {
  return function Primitive(props: Record<string, unknown>) {
    const {
      children,
      render,
      ref,
      onClick,
      onContextMenu,
      onMouseDown,
      onPointerDownCapture,
      onKeyDownCapture,
      role,
      id,
      className,
      title,
      disabled,
      type,
      ...rest
    } = props

    const domProps: Record<string, unknown> = {}
    if (ref !== undefined) domProps.ref = ref
    if (onClick !== undefined) domProps.onClick = onClick
    if (onContextMenu !== undefined) domProps.onContextMenu = onContextMenu
    if (onMouseDown !== undefined) domProps.onMouseDown = onMouseDown
    if (onPointerDownCapture !== undefined) domProps.onPointerDownCapture = onPointerDownCapture
    if (onKeyDownCapture !== undefined) domProps.onKeyDownCapture = onKeyDownCapture
    if (role !== undefined) domProps.role = role
    if (id !== undefined) domProps.id = id
    if (className !== undefined) domProps.className = className
    if (title !== undefined) domProps.title = title
    if (disabled !== undefined) domProps.disabled = disabled
    if (type !== undefined) domProps.type = type

    for (const [k, v] of Object.entries(rest)) {
      if (k.startsWith('data-') || k.startsWith('aria-')) {
        domProps[k] = v
      }
    }

    if (isValidElement(render)) {
      return cloneElement(render as ReactElement<Record<string, unknown>>, domProps, children as ReactNode)
    }
    const tag = typeof render === 'string' ? render : defaultTag
    return createElement(tag, domProps, children as ReactNode)
  }
}

vi.mock('@hanzo/ui', () => ({
  Box: makePrimitive('div'),
  View: makePrimitive('div'),
  YStack: makePrimitive('div'),
  XStack: makePrimitive('div'),
  Text: makePrimitive('span'),
  Button: makePrimitive('button'),
}))

vi.mock('./CatalogAppIcon', () => ({
  CatalogAppIcon: ({ id }: { id: string }) =>
    createElement('span', { 'data-slot': 'catalog-app-icon', 'data-icon-id': id }),
}))

const { createMemoryStore, applyScriptStep } = await import('./app-state')
const { HANZO_APP_BRIDGE_PROTOCOL, executeLocalMcpTool } = await import('./app-mcp')
const {
  AppStoreProvider,
  AppWorkspaceFrame,
  ContextMenu,
  WORKSPACE_STYLES,
  WorkspacePanel,
  ZEN_FONT_MONO,
  ZEN_FONT_SANS,
  useLocalStore,
} = await import('./app-workspace')
const { AppPreview } = await import('./app-preview')

describe('app-workspace & app-preview React rendering', () => {
  let host: HTMLDivElement

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    window.localStorage?.clear?.()
  })

  afterEach(() => {
    host.remove()
    window.localStorage?.clear?.()
  })

  test('exports Zen font families and monochrome WORKSPACE_STYLES without blue accents', () => {
    expect(ZEN_FONT_SANS).toContain('Zen')
    expect(ZEN_FONT_MONO).toContain('Zen Mono')
    expect(WORKSPACE_STYLES.input.accentColor).toBe('var(--foreground)')
    expect(WORKSPACE_STYLES.panel.fontFamily).toBe(ZEN_FONT_SANS)
    expect(WORKSPACE_STYLES.mono.fontFamily).toBe(ZEN_FONT_MONO)
  })

  test('AppStoreProvider + useLocalStore isolates writes from localStorage and reacts to script/MCP updates', () => {
    const store = createMemoryStore({ count: 2, title: 'Initial' })

    function CounterApp() {
      const [count, setCount] = useLocalStore<number>('count', 0)
      const [title] = useLocalStore<string>('title', 'Fallback')
      return createElement(
        'div',
        null,
        createElement('span', { 'data-testid': 'count' }, String(count)),
        createElement('span', { 'data-testid': 'title' }, title),
        createElement(
          'button',
          {
            type: 'button',
            'data-testid': 'inc',
            onClick: () => setCount((c) => c + 1),
          },
          'Inc',
        ),
      )
    }

    const root = createRoot(host)
    act(() => {
      root.render(createElement(AppStoreProvider, { store, children: createElement(CounterApp) }))
    })

    expect(host.querySelector('[data-testid="count"]')?.textContent).toBe('2')
    expect(host.querySelector('[data-testid="title"]')?.textContent).toBe('Initial')

    act(() => {
      ;(host.querySelector('[data-testid="inc"]') as HTMLButtonElement).click()
    })
    expect(host.querySelector('[data-testid="count"]')?.textContent).toBe('3')
    expect(store.get('count', 0)).toBe(3)
    expect(window.localStorage?.length ?? 0).toBe(0)

    // External applyScriptStep updates mounted React hook automatically
    act(() => {
      applyScriptStep(store, { statePatch: { count: 10, title: 'Scripted' } })
    })
    expect(host.querySelector('[data-testid="count"]')?.textContent).toBe('10')
    expect(host.querySelector('[data-testid="title"]')?.textContent).toBe('Scripted')

    // External local MCP tool updates mounted React hook automatically
    act(() => {
      executeLocalMcpTool(store, 'demo', 'demo.set_state', { key: 'title', value: 'MCP Updated' })
    })
    expect(host.querySelector('[data-testid="title"]')?.textContent).toBe('MCP Updated')

    act(() => root.unmount())
  })

  test('WorkspacePanel renders panel and mobile drawer modes with Escape and close dismissal', () => {
    const onClose = vi.fn()
    const root = createRoot(host)

    act(() => {
      root.render(
        createElement(
          WorkspacePanel,
          { title: 'Inspector', onClose, drawer: false },
          createElement('p', null, 'Panel body'),
        ),
      )
    })

    const panel = host.querySelector('[data-slot="workspace-panel"]')
    expect(panel?.getAttribute('data-mode')).toBe('panel')
    expect(panel?.textContent).toContain('Inspector')
    expect(panel?.textContent).toContain('Panel body')

    act(() => {
      ;(host.querySelector('[data-slot="workspace-panel-close"]') as HTMLButtonElement).click()
    })
    expect(onClose).toHaveBeenCalledTimes(1)

    // Mobile drawer mode with Escape dismissal
    act(() => {
      root.render(
        createElement(
          WorkspacePanel,
          { title: 'Mobile Inspector', onClose, drawer: true },
          createElement('p', null, 'Drawer body'),
        ),
      )
    })
    expect(host.querySelector('[data-slot="workspace-panel-backdrop"]')).not.toBeNull()
    expect(host.querySelector('[data-slot="workspace-panel"]')?.getAttribute('data-mode')).toBe('drawer')

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(onClose).toHaveBeenCalledTimes(2)

    act(() => root.unmount())
  })

  test('ContextMenu opens on right-click, dismisses on Escape, and skips text inputs / contenteditable', () => {
    const onSelect = vi.fn()
    const root = createRoot(host)

    act(() => {
      root.render(
        createElement(
          ContextMenu,
          {
            items: [{ id: 'copy', label: 'Copy Action', shortcut: '⌘C', onSelect }],
          },
          createElement(
            'div',
            { 'data-testid': 'surface' },
            createElement('input', { 'data-testid': 'text-input', type: 'text' }),
            createElement('div', { 'data-testid': 'editable', contentEditable: true, suppressContentEditableWarning: true }, 'edit me'),
          ),
        ),
      )
    })

    // Right-click inside text input must NOT open custom menu
    const input = host.querySelector('[data-testid="text-input"]') as HTMLInputElement
    act(() => {
      input.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 50 }))
    })
    expect(host.querySelector('[data-slot="context-menu-content"]')).toBeNull()

    // Right-click inside contenteditable must NOT open custom menu
    const editable = host.querySelector('[data-testid="editable"]') as HTMLDivElement
    act(() => {
      editable.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 60 }))
    })
    expect(host.querySelector('[data-slot="context-menu-content"]')).toBeNull()

    // Right-click on regular surface opens ContextMenu
    const surface = host.querySelector('[data-testid="surface"]') as HTMLDivElement
    act(() => {
      surface.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 80 }))
    })
    const menu = host.querySelector('[data-slot="context-menu-content"]')
    expect(menu).not.toBeNull()
    expect(menu?.textContent).toContain('Copy Action')

    // Escape dismisses
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(host.querySelector('[data-slot="context-menu-content"]')).toBeNull()

    // Outside-click dismisses
    act(() => {
      surface.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 80 }))
    })
    expect(host.querySelector('[data-slot="context-menu-content"]')).not.toBeNull()
    act(() => {
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    })
    expect(host.querySelector('[data-slot="context-menu-content"]')).toBeNull()

    // Re-open and click item
    act(() => {
      surface.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 80 }))
    })
    const menuItem = host.querySelector('[role="menuitem"]') as HTMLButtonElement
    act(() => {
      menuItem.click()
    })
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[data-slot="context-menu-content"]')).toBeNull()

    act(() => root.unmount())
  })

  test('AppWorkspaceFrame renders chrome, toggles MCP panel, and answers hanzo.app.bridge.v1 postMessage', async () => {
    const store = createMemoryStore({ note: 'alpha' })
    const onNavigate = vi.fn()
    const root = createRoot(host)

    act(() => {
      root.render(
        createElement(
          AppStoreProvider,
          { store },
          createElement(
            AppWorkspaceFrame,
            {
              appId: 'notes',
              appName: 'Hanzo Notes',
              suite: 'Office',
              hip: 'HIP-012',
              onNavigate,
            },
            createElement('div', { 'data-testid': 'app-body' }, 'Workspace content'),
          ),
        ),
      )
    })

    expect(host.querySelector('[data-slot="native-app-header"]')?.textContent).toContain('Hanzo Notes')
    expect(host.querySelector('[data-slot="native-app-hip"]')?.textContent).toBe('HIP-012')
    expect(host.querySelector('[data-slot="native-app-sync-status"]')?.textContent).toContain('Local-First')

    // Back button navigates to /apps
    act(() => {
      ;(host.querySelector('[data-slot="native-app-back"]') as HTMLButtonElement).click()
    })
    expect(onNavigate).toHaveBeenCalledWith('/apps')

    // Toggle MCP inspector panel
    expect(host.querySelector('[data-slot="workspace-panel"]')).toBeNull()
    act(() => {
      ;(host.querySelector('[data-slot="native-app-mcp-toggle"]') as HTMLButtonElement).click()
    })
    const panel = host.querySelector('[data-slot="workspace-panel"]')
    expect(panel).not.toBeNull()
    expect(panel?.textContent).toContain('notes.get_state')

    // Topbar menu trigger opens FloatingMenu
    const moreTrigger = host.querySelector('[data-slot="native-app-menu-trigger"]') as HTMLButtonElement
    act(() => {
      moreTrigger.click()
    })
    expect(host.querySelector('[data-slot="dropdown-menu-content"]')).not.toBeNull()
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(host.querySelector('[data-slot="dropdown-menu-content"]')).toBeNull()

    // Dispatch hanzo.app.bridge.v1 postMessage MCP list + invoke
    const replies: unknown[] = []
    const fakeSource = { postMessage: (data: unknown) => replies.push(data) }
    await act(async () => {
      const listEv = new window.MessageEvent('message', {
        data: {
          protocol: HANZO_APP_BRIDGE_PROTOCOL,
          type: 'hanzo:mcp:list',
          appId: 'notes',
          requestId: 'req_list',
        },
      })
      Object.defineProperty(listEv, 'source', { value: fakeSource, configurable: true })
      window.dispatchEvent(listEv)

      const ev = new window.MessageEvent('message', {
        data: {
          protocol: HANZO_APP_BRIDGE_PROTOCOL,
          type: 'hanzo:mcp:invoke',
          appId: 'notes',
          requestId: 'req_1',
          payload: { tool: 'notes.set_state', args: { key: 'note', value: 'beta' } },
        },
      })
      Object.defineProperty(ev, 'source', { value: fakeSource, configurable: true })
      window.dispatchEvent(ev)
      await Promise.resolve()
    })

    expect(store.get('note', '')).toBe('beta')
    expect(replies).toHaveLength(2)
    expect(replies[0]).toMatchObject({
      protocol: HANZO_APP_BRIDGE_PROTOCOL,
      type: 'hanzo:mcp:result',
      appId: 'notes',
      requestId: 'req_list',
      payload: { ok: true },
    })
    expect(replies[1]).toMatchObject({
      protocol: HANZO_APP_BRIDGE_PROTOCOL,
      type: 'hanzo:mcp:result',
      appId: 'notes',
      requestId: 'req_1',
      payload: { ok: true, result: { key: 'note', value: 'beta' } },
    })

    act(() => root.unmount())
  })

  test('AppPreview sandboxes state, runs scripted steps with Play/Pause HUD, and resets cleanly', async () => {
    function SampleApp({ appId, appName, suite, hip, onNavigate }: {
      appId: string
      appName: string
      suite: string
      hip: string
      onNavigate: (to: string) => void
    }) {
      const [status] = useLocalStore<string>('status', 'idle')
      return createElement(
        AppWorkspaceFrame,
        { appId, appName, suite, hip, onNavigate },
        createElement('div', { 'data-testid': 'sample-status' }, status),
      )
    }

    const store = createMemoryStore({ status: 'idle' })
    const stepCalls: number[] = []
    const root = createRoot(host)

    act(() => {
      root.render(
        createElement(AppPreview, {
          app: SampleApp,
          appId: 'demo',
          appName: 'Demo App',
          suite: 'Dev',
          hip: 'HIP-099',
          store,
          mode: 'scripted',
          autoPlay: true,
          loop: false,
          script: [
            {
              id: 's1',
              caption: 'Step one',
              target: 'native-app-header',
              durationMs: 120,
              statePatch: { status: 'running-1' },
            },
            {
              id: 's2',
              caption: 'Step two',
              target: 'native-app-mcp-toggle',
              click: true,
              durationMs: 120,
              statePatch: { status: 'running-2' },
            },
          ],
          onStepChange: (idx) => stepCalls.push(idx),
        }),
      )
    })

    // Step 0 applied immediately on mount
    expect(host.querySelector('[data-testid="sample-status"]')?.textContent).toBe('running-1')
    expect(host.querySelector('[data-slot="app-preview"]')?.getAttribute('data-tour')).toBe('running')
    expect(host.querySelector('[data-slot="app-preview-status"]')?.textContent).toBe('Step one')
    expect(window.localStorage?.length ?? 0).toBe(0)

    // Advance to step 1
    await act(async () => {
      await new Promise((r) => setTimeout(r, 150))
    })
    expect(host.querySelector('[data-testid="sample-status"]')?.textContent).toBe('running-2')
    expect(stepCalls).toEqual([0, 1])

    // Pause / Play toggle via HUD button
    const toggleBtn = host.querySelector('[data-slot="app-preview-toggle"]') as HTMLButtonElement
    act(() => {
      toggleBtn.click()
    })
    expect(host.querySelector('[data-slot="app-preview"]')?.getAttribute('data-tour')).toBe('paused')
    expect(host.querySelector('[data-slot="app-preview-status"]')?.textContent).toBe('Interactive preview')

    // Reset button restores initial store state
    const resetBtn = host.querySelector('[data-slot="app-preview-reset"]') as HTMLButtonElement
    act(() => {
      resetBtn.click()
    })
    expect(host.querySelector('[data-testid="sample-status"]')?.textContent).toBe('idle')

    // Resume play and verify pointerdown inside viewport pauses automatically
    act(() => {
      toggleBtn.click()
    })
    expect(host.querySelector('[data-slot="app-preview"]')?.getAttribute('data-tour')).toBe('running')
    const viewport = host.querySelector('[data-slot="app-preview-viewport"]') as HTMLElement
    act(() => {
      viewport.dispatchEvent(new window.Event('pointerdown', { bubbles: true }))
    })
    expect(host.querySelector('[data-slot="app-preview"]')?.getAttribute('data-tour')).toBe('paused')

    act(() => root.unmount())
  })
})
