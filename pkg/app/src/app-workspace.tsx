'use client'

/**
 * React store provider, unified monochrome workspace chrome, collapsible side
 * panel / responsive mobile drawer, right-click ContextMenu, topbar FloatingMenu,
 * and `hanzo.app.bridge.v1` postMessage MCP bridge (`@hanzo/app/app-workspace`).
 *
 * Follows `/ui` substrate rules:
 * - `@hanzo/ui` & `@hanzo/gui` primitives (`YStack`, `XStack`, `Box`, `View`, `Button`, `Text`)
 * - `@hanzo/font` (`Zen` + `Zen Mono`) via `--font-sans` / `--font-mono`
 * - Monochrome dark / light / Liquid Glass semantic tokens (zero blue accents)
 * - Web-native, AI-native, and MCP-native (`hanzo.app.bridge.v1` + `/v1/mcp`)
 *
 * Licensed under Apache-2.0 OR MIT.
 */
import { Box, Button, Text, View, XStack, YStack } from '@hanzo/ui'
import {
  ArrowLeft,
  Cloud,
  Copy,
  ExternalLink,
  HardDrive,
  MoreHorizontal,
  PanelRight,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react'
import { CatalogAppIcon } from './CatalogAppIcon'
import {
  createDefaultMcpTools,
  executeLocalMcpTool,
  HANZO_APP_BRIDGE_PROTOCOL,
  type McpToolDefinition,
} from './app-mcp'
import {
  getDefaultBrowserStore,
  type AppStoreAdapter,
} from './app-state'

export const AppStoreContext = createContext<AppStoreAdapter | null>(null)

export interface AppStoreProviderProps {
  readonly store: AppStoreAdapter
  readonly children?: ReactNode
}

/**
 * Provide a scoped `AppStoreAdapter` (for example `createMemoryStore(...)` inside
 * `<AppPreview>` or unit tests) so all nested `useLocalStore` hooks run sandboxed.
 */
export function AppStoreProvider({ store, children }: AppStoreProviderProps) {
  return <AppStoreContext.Provider value={store}>{children}</AppStoreContext.Provider>
}

/** Return the active `AppStoreAdapter`, falling back to the default browser store. */
export function useAppStore(): AppStoreAdapter {
  const ctx = useContext(AppStoreContext)
  return ctx ?? getDefaultBrowserStore()
}

/**
 * Local-first React state hook bound to `AppStoreContext`.
 * Inside `<AppPreview>`, writes stay in memory and never touch `localStorage`.
 */
export function useLocalStore<T>(
  key: string,
  initial: T,
): readonly [T, (next: T | ((prev: T) => T)) => void] {
  const store = useAppStore()
  const initialRef = useRef(initial)
  initialRef.current = initial

  const [state, setState] = useState<T>(() => store.get<T>(key, initial))

  useEffect(() => {
    setState(store.get<T>(key, initialRef.current))
    return store.subscribe((changedKey) => {
      if (changedKey === null || changedKey === key) {
        setState(store.get<T>(key, initialRef.current))
      }
    })
  }, [store, key])

  const update = useCallback(
    (next: T | ((prev: T) => T)) => {
      const current = store.get<T>(key, initialRef.current)
      const resolved = typeof next === 'function' ? (next as (p: T) => T)(current) : next
      store.set<T>(key, resolved)
      setState(resolved)
    },
    [store, key],
  )

  return [state, update] as const
}

export interface WorkspaceMenuItem {
  readonly id: string
  readonly label: string
  readonly shortcut?: string
  readonly icon?: ReactNode
  readonly danger?: boolean
  readonly disabled?: boolean
  readonly onSelect: () => void
}

export type WorkspaceMcpTool = McpToolDefinition

export interface AppWorkspaceFrameProps {
  readonly appId: string
  readonly appName: string
  readonly suite: string
  readonly hip?: string
  readonly syncLabel?: string
  readonly cloudConnected?: boolean
  readonly headerActions?: ReactNode
  readonly contextMenuItems?: readonly WorkspaceMenuItem[]
  readonly mcpTools?: readonly WorkspaceMcpTool[]
  readonly onInvokeMcpTool?: (
    toolName: string,
    args: Record<string, unknown>,
  ) => Promise<unknown> | unknown
  readonly inspectorTitle?: string
  readonly inspectorContent?: ReactNode
  readonly defaultInspectorOpen?: boolean
  readonly onNavigate: (to: string) => void
  readonly children?: ReactNode
}

export const ZEN_FONT_SANS =
  "var(--font-sans, 'Zen', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif)"
export const ZEN_FONT_MONO =
  "var(--font-mono, 'Zen Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace)"

const EDITABLE_TARGET_SELECTOR =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"]'

const FOCUS_RING = {
  outlineWidth: 2,
  outlineStyle: 'solid',
  outlineColor: 'var(--ring)',
} as const

function isLightDocumentTheme(): boolean {
  if (typeof document === 'undefined') return false
  const root = document.documentElement
  const attr = root.getAttribute('data-theme') || root.getAttribute('data-color-scheme')
  if (attr === 'light') return true
  if (attr === 'dark') return false
  return root.classList.contains('light') && !root.classList.contains('dark')
}

export const WORKSPACE_STYLES: Readonly<{
  panel: CSSProperties
  card: CSSProperties
  input: CSSProperties
  textarea: CSSProperties
  select: CSSProperties
  btn: CSSProperties
  btnPrimary: CSSProperties
  btnGhost: CSSProperties
  badge: CSSProperties
  mono: CSSProperties
  menuSurface: CSSProperties
  menuItem: CSSProperties
}> = {
  panel: {
    background: 'var(--card)',
    border: '1px solid var(--border)',
    borderRadius: 10,
    fontFamily: ZEN_FONT_SANS,
    accentColor: 'var(--foreground)',
  },
  card: {
    background: 'var(--surface-card)',
    border: '1px solid var(--border)',
    borderRadius: 8,
    padding: 12,
    fontFamily: ZEN_FONT_SANS,
    accentColor: 'var(--foreground)',
  },
  input: {
    background: 'var(--background)',
    color: 'var(--foreground)',
    border: '1px solid var(--border-control)',
    borderRadius: 7,
    padding: '7px 10px',
    fontSize: 13,
    outline: 'none',
    outlineColor: 'var(--ring)',
    fontFamily: ZEN_FONT_SANS,
    accentColor: 'var(--foreground)',
  },
  textarea: {
    background: 'var(--background)',
    color: 'var(--foreground)',
    border: '1px solid var(--border-control)',
    borderRadius: 8,
    padding: '10px 12px',
    fontSize: 13,
    lineHeight: 1.55,
    outline: 'none',
    outlineColor: 'var(--ring)',
    fontFamily: ZEN_FONT_SANS,
    accentColor: 'var(--foreground)',
    resize: 'vertical',
  },
  select: {
    background: 'var(--background)',
    color: 'var(--foreground)',
    border: '1px solid var(--border-control)',
    borderRadius: 7,
    padding: '6px 10px',
    fontSize: 13,
    outline: 'none',
    outlineColor: 'var(--ring)',
    fontFamily: ZEN_FONT_SANS,
    accentColor: 'var(--foreground)',
  },
  btn: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: '6px 12px',
    borderRadius: 7,
    border: '1px solid var(--border-control)',
    background: 'transparent',
    color: 'var(--foreground)',
    fontSize: 12.5,
    fontWeight: 500,
    cursor: 'pointer',
    fontFamily: ZEN_FONT_SANS,
    accentColor: 'var(--foreground)',
    outlineColor: 'var(--ring)',
  },
  btnPrimary: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: '6px 13px',
    borderRadius: 7,
    border: '1px solid var(--foreground)',
    background: 'var(--foreground)',
    color: 'var(--background)',
    fontSize: 12.5,
    fontWeight: 600,
    cursor: 'pointer',
    fontFamily: ZEN_FONT_SANS,
    accentColor: 'var(--foreground)',
    outlineColor: 'var(--ring)',
  },
  btnGhost: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    padding: '5px 9px',
    borderRadius: 6,
    border: '1px solid transparent',
    background: 'transparent',
    color: 'var(--muted-foreground)',
    fontSize: 12,
    fontWeight: 500,
    cursor: 'pointer',
    fontFamily: ZEN_FONT_SANS,
    accentColor: 'var(--foreground)',
    outlineColor: 'var(--ring)',
  },
  badge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    padding: '2px 8px',
    borderRadius: 999,
    border: '1px solid var(--border)',
    fontSize: 11,
    fontWeight: 500,
    color: 'var(--muted-foreground)',
    fontFamily: ZEN_FONT_MONO,
  },
  mono: {
    fontFamily: ZEN_FONT_MONO,
  },
  menuSurface: {
    position: 'fixed',
    minWidth: 224,
    maxWidth: 'calc(100vw - 16px)',
    padding: 5,
    borderRadius: 12,
    background: 'var(--popover)',
    color: 'var(--popover-foreground)',
    border: '1px solid var(--border-strong)',
    boxShadow: 'var(--edge-highlight), var(--shadow-floating)',
    backdropFilter: 'blur(20px) saturate(160%)',
    WebkitBackdropFilter: 'blur(20px) saturate(160%)',
    zIndex: 'var(--z-popover)' as unknown as number,
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
    fontFamily: ZEN_FONT_SANS,
    accentColor: 'var(--foreground)',
    isolation: 'isolate',
  },
  menuItem: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    width: '100%',
    height: 30,
    padding: '0 9px',
    border: 'none',
    borderRadius: 7,
    background: 'transparent',
    color: 'var(--foreground)',
    fontSize: 12.5,
    fontWeight: 450,
    textAlign: 'left',
    cursor: 'pointer',
    fontFamily: ZEN_FONT_SANS,
    outlineColor: 'var(--ring)',
  },
}

export interface WorkspacePanelProps {
  readonly title: string
  readonly onClose?: () => void
  readonly width?: number
  /** Force mobile overlay drawer presentation regardless of viewport width. */
  readonly drawer?: boolean
  readonly children?: ReactNode
}

function useIsCompactViewport(breakpointPx = 768): boolean {
  const [compact, setCompact] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < breakpointPx : false,
  )

  useEffect(() => {
    if (typeof window === 'undefined') return
    const update = () => setCompact(window.innerWidth < breakpointPx)
    update()
    window.addEventListener('resize', update, { passive: true })
    return () => window.removeEventListener('resize', update)
  }, [breakpointPx])

  return compact
}

/**
 * Unified monochrome collapsible side panel on desktop/laptop/duo viewports,
 * and responsive overlay drawer on mobile viewports.
 */
export function WorkspacePanel({
  title,
  onClose,
  width = 320,
  drawer,
  children,
}: WorkspacePanelProps) {
  const isCompact = useIsCompactViewport(768)
  const asDrawer = drawer ?? isCompact

  useEffect(() => {
    if (!asDrawer || !onClose || typeof window === 'undefined') return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [asDrawer, onClose])

  const panel = (
    <YStack
      render={<aside />}
      data-slot="workspace-panel"
      data-mode={asDrawer ? 'drawer' : 'panel'}
      aria-label={title}
      width={asDrawer ? 'min(92vw, 360px)' : width}
      maxW="min(92vw, 420px)"
      height={asDrawer ? '100%' : undefined}
      shrink={0}
      minH={0}
      overflow="hidden"
      borderLeftWidth={1}
      borderColor="var(--border)"
      bg="var(--card)"
      boxShadow={asDrawer ? 'var(--shadow-floating)' : undefined}
      $platform-web={{ accentColor: 'var(--foreground)' }}
    >
      <XStack
        data-slot="workspace-panel-header"
        height={40}
        px="$3"
        items="center"
        justify="space-between"
        borderBottomWidth={1}
        borderColor="var(--edge)"
        shrink={0}
      >
        <Text fontSize="$2" fontWeight="600" color="$ink" numberOfLines={1}>
          {title}
        </Text>
        {onClose ? (
          <Box
            render={<button type="button" />}
            data-slot="workspace-panel-close"
            aria-label={`Close ${title}`}
            onClick={onClose}
            p="$1"
            rounded="$2"
            borderWidth={0}
            bg="transparent"
            color="$soft"
            cursor="pointer"
            hoverStyle={{ bg: '$hover', color: '$ink' }}
            focusVisibleStyle={FOCUS_RING}
          >
            <X size={13} aria-hidden />
          </Box>
        ) : null}
      </XStack>
      <YStack flex={1} minH={0} overflowY="auto" p="$3">
        {children}
      </YStack>
    </YStack>
  )

  if (!asDrawer) {
    return panel
  }

  return (
    <XStack
      data-slot="workspace-panel-backdrop"
      role="presentation"
      position="fixed"
      inset={0}
      z="var(--z-overlay)"
      bg="var(--surface-scrim)"
      justify="flex-end"
      onMouseDown={(e: ReactMouseEvent<HTMLElement>) => {
        if (e.target === e.currentTarget) onClose?.()
      }}
    >
      {panel}
    </XStack>
  )
}

export interface FloatingMenuProps {
  readonly x: number
  readonly y: number
  readonly slot?: 'context-menu-content' | 'dropdown-menu-content'
  readonly items: readonly WorkspaceMenuItem[]
  readonly onClose: () => void
}

/**
 * Unified monochrome popover menu / right-click menu renderer.
 * Uses semantic `--popover` (solid dark / light / Liquid Glass aware),
 * with `Escape` and outside-click dismissal.
 */
export function FloatingMenu({
  x,
  y,
  slot = 'dropdown-menu-content',
  items,
  onClose,
}: FloatingMenuProps) {
  const ref = useRef<HTMLElement | null>(null)
  const light = isLightDocumentTheme()

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    const onPointerDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onPointerDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onPointerDown)
    }
  }, [onClose])

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900
  const left = Math.max(8, Math.min(x, vw - 240))
  const top = Math.max(8, Math.min(y, vh - Math.max(160, items.length * 34 + 24)))

  return (
    <YStack
      ref={(node: unknown) => {
        ref.current = (node as HTMLElement | null) ?? null
      }}
      role="menu"
      data-slot={slot}
      data-theme-mode={light ? 'light' : 'dark'}
      position="fixed"
      l={left}
      t={top}
      minW={224}
      maxW="calc(100vw - 16px)"
      p="$1.5"
      gap="$0.5"
      rounded="$4"
      bg="var(--popover)"
      borderWidth={1}
      borderColor="var(--border-strong)"
      boxShadow="var(--shadow-floating)"
      z="var(--z-popover)"
      $platform-web={{
        backdropFilter: 'blur(20px) saturate(160%)',
        isolation: 'isolate',
        accentColor: 'var(--foreground)',
      }}
    >
      {items.map((item) => (
        <XStack
          key={item.id}
          render={<button type="button" />}
          role="menuitem"
          disabled={item.disabled}
          width="100%"
          height={30}
          px="$2.5"
          rounded="$2.5"
          borderWidth={0}
          items="center"
          justify="space-between"
          gap="$2.5"
          bg="transparent"
          cursor={item.disabled ? 'default' : 'pointer'}
          opacity={item.disabled ? 0.45 : 1}
          hoverStyle={item.disabled ? undefined : { bg: '$hover' }}
          focusStyle={item.disabled ? undefined : { bg: '$hover' }}
          focusVisibleStyle={FOCUS_RING}
          onClick={() => {
            if (item.disabled) return
            onClose()
            item.onSelect()
          }}
        >
          <XStack items="center" gap="$2" minW={0} flex={1}>
            {item.icon ? (
              <XStack items="center" justify="center" opacity={0.78} shrink={0}>
                {item.icon}
              </XStack>
            ) : null}
            <Text
              fontSize="$2"
              color={item.danger ? 'var(--destructive)' : '$ink'}
              numberOfLines={1}
              text="left"
            >
              {item.label}
            </Text>
          </XStack>
          {item.shortcut ? (
            <Text fontSize="$1" fontFamily="$mono" color="$faint" shrink={0}>
              {item.shortcut}
            </Text>
          ) : null}
        </XStack>
      ))}
    </YStack>
  )
}

export interface ContextMenuProps {
  readonly items: readonly WorkspaceMenuItem[]
  readonly disabled?: boolean
  readonly className?: string
  readonly onOpenChange?: (open: boolean) => void
  readonly children?: ReactNode
}

/**
 * Right-click monochrome ContextMenu wrapper. Preserves native context menus
 * inside `<input>`, `<textarea>`, `<select>`, and `contenteditable` elements.
 */
export function ContextMenu({
  items,
  disabled = false,
  className,
  onOpenChange,
  children,
}: ContextMenuProps) {
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)

  const close = useCallback(() => {
    setPosition(null)
    onOpenChange?.(false)
  }, [onOpenChange])

  const handleContextMenu = useCallback(
    (e: ReactMouseEvent<HTMLElement>) => {
      if (disabled || items.length === 0) return
      const target = e.target as HTMLElement | null
      if (target && typeof target.closest === 'function' && target.closest(EDITABLE_TARGET_SELECTOR)) {
        return
      }
      e.preventDefault()
      setPosition({ x: e.clientX, y: e.clientY })
      onOpenChange?.(true)
    },
    [disabled, items.length, onOpenChange],
  )

  return (
    <YStack
      data-slot="context-menu-trigger"
      className={className}
      flex={1}
      minH={0}
      onContextMenu={handleContextMenu}
    >
      {children}
      {position ? (
        <FloatingMenu
          x={position.x}
          y={position.y}
          slot="context-menu-content"
          items={items}
          onClose={close}
        />
      ) : null}
    </YStack>
  )
}

interface BridgeMessage {
  readonly protocol?: string
  readonly type?: string
  readonly appId?: string
  readonly requestId?: string
  readonly payload?: Record<string, unknown>
}

export function AppWorkspaceFrame({
  appId,
  appName,
  suite,
  hip,
  syncLabel,
  cloudConnected = false,
  headerActions,
  contextMenuItems,
  mcpTools,
  onInvokeMcpTool,
  inspectorTitle,
  inspectorContent,
  defaultInspectorOpen = false,
  onNavigate,
  children,
}: AppWorkspaceFrameProps) {
  const store = useAppStore()
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null)
  const [moreMenu, setMoreMenu] = useState<{ x: number; y: number } | null>(null)
  const [mcpOpen, setMcpOpen] = useState(defaultInspectorOpen)

  const resolvedMcpTools = useMemo<readonly WorkspaceMcpTool[]>(
    () =>
      mcpTools ??
      createDefaultMcpTools({
        appId,
        appName,
        suite,
        hip,
      }),
    [mcpTools, appId, appName, suite, hip],
  )

  // MCP-native bridge (`hanzo.app.bridge.v1`) so Desktop, Mobile, Chat, and Agents can drive this app
  useEffect(() => {
    if (typeof window === 'undefined') return
    const onMsg = async (event: MessageEvent) => {
      const msg = event.data as BridgeMessage | null
      if (!msg || msg.protocol !== HANZO_APP_BRIDGE_PROTOCOL) return
      if (msg.appId && msg.appId !== appId) return

      const reply = (payload: { ok: boolean; result?: unknown; error?: string }) => {
        const target = event.source as { postMessage?: (data: unknown, origin: string) => void } | null
        target?.postMessage?.(
          {
            protocol: HANZO_APP_BRIDGE_PROTOCOL,
            type: 'hanzo:mcp:result',
            appId,
            requestId: msg.requestId,
            payload,
          },
          '*',
        )
      }

      if (msg.type === 'hanzo:mcp:list') {
        reply({ ok: true, result: { appId, tools: resolvedMcpTools } })
        return
      }

      if (msg.type === 'hanzo:mcp:invoke') {
        const toolName = String(msg.payload?.tool ?? '')
        const args = (msg.payload?.args as Record<string, unknown>) ?? {}
        try {
          if (!toolName || toolName === 'list_tools') {
            reply({ ok: true, result: { appId, tools: resolvedMcpTools } })
            return
          }
          if (onInvokeMcpTool) {
            const result = await onInvokeMcpTool(toolName, args)
            reply({ ok: true, result })
            return
          }
          const local = executeLocalMcpTool(store, appId, toolName, args)
          reply(local.ok ? { ok: true, result: local.data } : { ok: false, error: local.error })
        } catch (err) {
          reply({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          })
        }
      }
    }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [appId, resolvedMcpTools, onInvokeMcpTool, store])

  const menuItems: WorkspaceMenuItem[] = useMemo(
    () => [
      ...(contextMenuItems ?? []),
      {
        id: 'ai-chat',
        label: 'Ask Hanzo AI',
        shortcut: '⌘K',
        icon: <Sparkles size={13} aria-hidden />,
        onSelect: () => onNavigate('/chat'),
      },
      {
        id: 'mcp-tools',
        label: mcpOpen ? 'Hide MCP & Inspector' : 'MCP Tools & Inspector',
        shortcut: '⌘.',
        icon: <Terminal size={13} aria-hidden />,
        onSelect: () => setMcpOpen((v) => !v),
      },
      {
        id: 'copy-link',
        label: 'Copy App Link',
        icon: <Copy size={13} aria-hidden />,
        onSelect: () => {
          try {
            void navigator.clipboard?.writeText(`https://hanzo.app/${appId}`)
          } catch {}
        },
      },
      {
        id: 'open-repo',
        label: `Open hanzo-apps/${appId}`,
        icon: <ExternalLink size={13} aria-hidden />,
        onSelect: () => {
          try {
            window.open(`https://factory.hanzo.ai/hanzo-apps/${appId}`, '_blank', 'noopener')
          } catch {}
        },
      },
      {
        id: 'back-apps',
        label: 'All 99 Hanzo Apps',
        icon: <ArrowLeft size={13} aria-hidden />,
        onSelect: () => onNavigate('/apps'),
      },
    ],
    [contextMenuItems, mcpOpen, appId, onNavigate],
  )

  const handleContextMenu = useCallback((e: ReactMouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null
    if (target && typeof target.closest === 'function' && target.closest(EDITABLE_TARGET_SELECTOR)) {
      return
    }
    e.preventDefault()
    setMoreMenu(null)
    setCtxMenu({ x: e.clientX, y: e.clientY })
  }, [])

  return (
    <YStack
      flex={1}
      minH={0}
      height="100%"
      width="100%"
      bg="$background"
      overflow="hidden"
      data-slot="native-app-workspace"
      data-app-id={appId}
      onContextMenu={handleContextMenu}
      $platform-web={{
        accentColor: 'var(--foreground)',
      }}
    >
      <XStack
        data-slot="native-app-header"
        data-tour-target="native-app-header"
        items="center"
        justify="space-between"
        gap="$3"
        minH={50}
        px="$3"
        py="$2"
        bg="$panel"
        borderBottomWidth={1}
        borderColor="$borderColor"
        shrink={0}
        flexWrap="wrap"
      >
        <XStack items="center" gap="$2.5" minW={0} flex={1} flexWrap="wrap">
          <Button
            size="sm"
            variant="ghost"
            data-slot="native-app-back"
            aria-label="Back to Apps"
            onClick={() => onNavigate('/apps')}
          >
            <ArrowLeft size={14} aria-hidden />
            Apps
          </Button>
          <XStack items="center" gap="$2" minW={0}>
            <CatalogAppIcon id={appId} size={22} framed decorative />
            <Text fontSize="$3" fontWeight="600" color="$ink" numberOfLines={1}>
              {appName}
            </Text>
          </XStack>
          <XStack
            items="center"
            px="$2"
            py="$0.5"
            rounded="$10"
            borderWidth={1}
            borderColor="var(--border)"
          >
            <Text fontSize="$1" fontFamily="$mono" color="$soft">
              {suite}
            </Text>
          </XStack>
          {hip ? (
            <XStack
              render={<a href={`https://hips.hanzo.ai/${hip.toLowerCase()}`} target="_blank" rel="noopener noreferrer" />}
              data-slot="native-app-hip"
              items="center"
              px="$2"
              py="$0.5"
              rounded="$10"
              borderWidth={1}
              borderColor="var(--border)"
              hoverStyle={{ borderColor: 'var(--border-strong)' }}
              focusVisibleStyle={FOCUS_RING}
              $platform-web={{ textDecoration: 'none' }}
            >
              <Text fontSize="$1" fontFamily="$mono" color="$soft">
                {hip}
              </Text>
            </XStack>
          ) : null}
          <XStack
            data-slot="native-app-sync-status"
            data-tour-target="native-app-sync-status"
            items="center"
            gap="$1"
            px="$2"
            py="$0.5"
            rounded="$10"
            borderWidth={1}
            borderColor="var(--border)"
          >
            {cloudConnected ? <Cloud size={11} aria-hidden /> : <HardDrive size={11} aria-hidden />}
            <Text fontSize="$1" fontFamily="$mono" color="$soft">
              {syncLabel ?? (cloudConnected ? 'Cloud Synced' : 'Local-First')}
            </Text>
          </XStack>
        </XStack>

        <XStack items="center" gap="$1.5" shrink={0} flexWrap="wrap">
          {headerActions}
          <Box
            render={<button type="button" />}
            data-slot="native-app-mcp-toggle"
            data-tour-target="native-app-mcp-toggle"
            aria-label="Toggle MCP and Inspector Panel"
            aria-expanded={mcpOpen}
            title="MCP Tools & Inspector (Right-click anywhere for menu)"
            onClick={() => setMcpOpen((v) => !v)}
            px="$2"
            py="$1.5"
            rounded="$2"
            borderWidth={1}
            borderColor={mcpOpen ? 'var(--border-strong)' : 'transparent'}
            bg="transparent"
            color={mcpOpen ? '$ink' : '$soft'}
            cursor="pointer"
            hoverStyle={{ bg: '$hover', color: '$ink' }}
            focusVisibleStyle={FOCUS_RING}
          >
            <PanelRight size={14} aria-hidden />
          </Box>
          <Box
            render={<button type="button" />}
            data-slot="native-app-menu-trigger"
            data-tour-target="native-app-menu-trigger"
            aria-label="Workspace Menu"
            aria-expanded={Boolean(moreMenu)}
            onClick={(e: ReactMouseEvent<HTMLElement>) => {
              const rect = e.currentTarget.getBoundingClientRect()
              setCtxMenu(null)
              setMoreMenu((prev) => (prev ? null : { x: rect.right - 224, y: rect.bottom + 6 }))
            }}
            px="$2"
            py="$1.5"
            rounded="$2"
            borderWidth={1}
            borderColor="transparent"
            bg="transparent"
            color="$soft"
            cursor="pointer"
            hoverStyle={{ bg: '$hover', color: '$ink' }}
            focusVisibleStyle={FOCUS_RING}
          >
            <MoreHorizontal size={14} aria-hidden />
          </Box>
        </XStack>
      </XStack>

      <XStack flex={1} minH={0} overflow="hidden">
        <YStack flex={1} minW={0} minH={0} overflow="hidden">
          {children}
        </YStack>
        {mcpOpen ? (
          <WorkspacePanel
            title={inspectorTitle ?? `${appName} · MCP & AI`}
            onClose={() => setMcpOpen(false)}
          >
            {inspectorContent ?? (
              <YStack gap="$2.5">
                <Text fontSize="$2" color="$soft">
                  Web-native, AI-native, MCP-native workspace bound to Hanzo Cloud (
                  <Text fontFamily="$mono" color="$ink">
                    {HANZO_APP_BRIDGE_PROTOCOL}
                  </Text>
                  ).
                </Text>
                <Text fontSize="$1" fontWeight="600" color="$faint">
                  Registered MCP Tools ({resolvedMcpTools.length})
                </Text>
                {resolvedMcpTools.map((t) => (
                  <YStack
                    key={t.name}
                    p="$2.5"
                    gap="$1"
                    rounded="$3"
                    bg="var(--surface-card)"
                    borderWidth={1}
                    borderColor="var(--border)"
                  >
                    <Text fontSize="$2" fontFamily="$mono" fontWeight="600" color="$ink">
                      {t.name}
                    </Text>
                    <Text fontSize="$1" color="$soft">
                      {t.description}
                    </Text>
                  </YStack>
                ))}
                <View>
                  <Text fontSize="$1" color="$faint">
                    Repo:{' '}
                    <Text fontFamily="$mono" color="$soft">
                      hanzo-apps/{appId}
                    </Text>
                  </Text>
                </View>
              </YStack>
            )}
          </WorkspacePanel>
        ) : null}
      </XStack>

      {ctxMenu ? (
        <FloatingMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          slot="context-menu-content"
          items={menuItems}
          onClose={() => setCtxMenu(null)}
        />
      ) : null}
      {moreMenu ? (
        <FloatingMenu
          x={moreMenu.x}
          y={moreMenu.y}
          slot="dropdown-menu-content"
          items={menuItems}
          onClose={() => setMoreMenu(null)}
        />
      ) : null}
    </YStack>
  )
}
