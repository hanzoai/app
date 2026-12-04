'use client'

/**
 * Native `/design` workspace: embeds the Hanzo Design AI-native vector editor
 * (`github.com/hanzoai/design`) full-bleed inside the `@hanzo/app` shell with
 * typed `hanzo:design:*` postMessage bridging, live theme & auth sync, calm
 * monochrome loading & fallback states, and seamless A2UI 1.0 export into the
 * workspace `a2uiLibrary` for `/chat` & `<A2UIWorkbench />`.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Bookmark, ExternalLink, Layers, MessageSquare, RotateCw, Sparkles, Trash2, X } from 'lucide-react'
import { current, dark } from '@hanzo/appearance'
import { useI18n } from '@hanzo/i18n/react'
import { View } from '@hanzo/gui'
import { Button, Spinner, Text, XStack, YStack } from '@hanzo/ui'
import { DESIGN_COMMAND_EVENT, type DesignCommand } from './design/nav'
import { api } from './lib/api'
import {
  deleteA2UIComponent,
  emptySavedA2UISnapshot,
  inferA2UITitle,
  listSavedA2UI,
  saveA2UIComponent,
  subscribeA2UILibrary,
  type SavedA2UIComponent,
} from './lib/a2uiLibrary'
import { design, studio } from './lib/host'
import { bearer, org as currentOrg } from './lib/session'

/** Default production Hanzo Design editor host when no override or same-origin config is set. */
export const DEFAULT_DESIGN_URL = 'https://design.hanzo.ai'

/** How long `/design` waits for the editor frame to load before offering the calm fallback banner. */
export const DESIGN_LOAD_TIMEOUT_MS = 15_000

/** Browser permissions granted to the embedded vector editor. */
const ALLOW = 'clipboard-read; clipboard-write; fullscreen'

export type DesignTheme = 'dark' | 'light'

export interface DesignInitMessage {
  type: 'hanzo:design:init'
  token: string | null
  apiBase: string
  org: string | null
  theme: DesignTheme
}

export interface DesignThemeMessage {
  type: 'hanzo:design:theme'
  theme: DesignTheme
}

export interface DesignCommandMessage {
  type: 'hanzo:design:command'
  command: DesignCommand
  tabId?: string
}

export type DesignHostMessage = DesignInitMessage | DesignThemeMessage | DesignCommandMessage

export interface DesignReadyMessage {
  type: 'hanzo:design:ready'
}

export interface DesignExportA2UIMessage {
  type: 'hanzo:design:export-a2ui'
  payload: string | Record<string, unknown> | unknown[]
  title?: string
  surfaceId?: string
}

export type DesignFrameMessage = DesignReadyMessage | DesignExportA2UIMessage

export interface DesignEditorUrlOptions {
  editorUrl?: string | null
  theme?: DesignTheme
}

export interface ResolvedDesignEditor {
  /** Embedded iframe URL with `?embed=hanzo&theme=<dark|light>`. */
  src: string
  /** Verified origin for `postMessage` exchange. */
  origin: string
  /** Standalone URL (without `embed=hanzo`) for "Open in new tab". */
  standalone: string
}

export interface DesignPaneProps {
  /** Optional explicit Hanzo Design editor URL (overrides `window.__HANZO_CONFIG__.designUrl` and default). */
  editorUrl?: string | null
  /** Active Hanzo API base URL forwarded via `hanzo:design:init`. */
  apiBase?: string
  /** Active organization slug/id forwarded via `hanzo:design:init`. */
  org?: string | null
  /** Active IAM bearer token forwarded via `hanzo:design:init`. */
  token?: string | null
  /** Active theme (`'dark' | 'light' | 'system'`). Resolves live from `@hanzo/appearance` when omitted or `'system'`. */
  theme?: 'dark' | 'light' | 'system'
  /** Current sub-route under `/design` (e.g. `''` or `'components'`). */
  at?: string
  /** Called when opening an exported or saved A2UI component in `/chat`. */
  onOpenInChat?: (component: SavedA2UIComponent) => void
  /** Called when opening `/studio` from the fallback state. */
  onOpenStudio?: () => void
  /** Called when navigating between `/design` sub-views (e.g. back from Saved Components to Canvas). */
  onNavigate?: (address: string) => void
  /** Override load timeout (ms) before showing the fallback banner. */
  loadTimeoutMs?: number
}

interface HanzoRuntimeConfig {
  designUrl?: unknown
}

/** Resolve the base Hanzo Design URL from explicit prop, `window.__HANZO_CONFIG__.designUrl`, or default host. */
export function resolveDesignBaseUrl(editorUrl?: string | null): string {
  const explicit = typeof editorUrl === 'string' ? editorUrl.trim() : ''
  if (explicit) return explicit
  if (typeof window !== 'undefined') {
    const cfg = (window as Window & { __HANZO_CONFIG__?: HanzoRuntimeConfig }).__HANZO_CONFIG__
    if (typeof cfg?.designUrl === 'string' && cfg.designUrl.trim()) {
      return cfg.designUrl.trim()
    }
  }
  return DEFAULT_DESIGN_URL
}

/** Build the embedded Hanzo Design iframe URL (`?embed=hanzo&theme=<dark|light>`), its verified origin, and standalone link. */
export function designEditorUrl(options: DesignEditorUrlOptions = {}): ResolvedDesignEditor {
  const rawBase = resolveDesignBaseUrl(options.editorUrl)
  const baseOrigin =
    typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null'
      ? window.location.origin
      : DEFAULT_DESIGN_URL

  let parsed: URL
  try {
    parsed = new URL(rawBase, baseOrigin)
  } catch {
    parsed = new URL(DEFAULT_DESIGN_URL)
  }

  const standaloneUrl = new URL(parsed.toString())
  standaloneUrl.searchParams.delete('embed')

  const embedUrl = new URL(parsed.toString())
  if (embedUrl.origin === DEFAULT_DESIGN_URL && (embedUrl.pathname === '/' || embedUrl.pathname === '')) {
    embedUrl.pathname = '/api/embed'
  }
  embedUrl.searchParams.set('embed', 'hanzo')
  embedUrl.searchParams.set('theme', options.theme === 'light' ? 'light' : 'dark')

  return {
    src: embedUrl.toString(),
    origin: embedUrl.origin,
    standalone: standaloneUrl.toString(),
  }
}

function normalizeA2UIPayload(raw: unknown): string | null {
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    return trimmed || null
  }
  if (Array.isArray(raw)) {
    const lines = raw
      .map((item) => {
        if (typeof item === 'string') return item.trim()
        try {
          return JSON.stringify(item)
        } catch {
          return ''
        }
      })
      .filter(Boolean)
    return lines.length > 0 ? lines.join('\n') : null
  }
  if (raw && typeof raw === 'object') {
    try {
      return JSON.stringify(raw)
    } catch {
      return null
    }
  }
  return null
}

function readAppearanceTheme(explicit: 'dark' | 'light' | 'system' | undefined, orgId?: string | null): DesignTheme {
  if (explicit === 'dark' || explicit === 'light') return explicit
  try {
    if (explicit === 'system') return dark('system') ? 'dark' : 'light'
    const { pref } = current({ orgId: orgId ?? undefined })
    return dark(pref.theme ?? 'system') ? 'dark' : 'light'
  } catch {
    if (typeof document !== 'undefined') {
      const scheme =
        document.documentElement.getAttribute('data-scheme') ??
        document.documentElement.getAttribute('data-theme')
      if (scheme === 'light') return 'light'
      if (scheme === 'dark') return 'dark'
    }
    return 'dark'
  }
}

function useResolvedDesignTheme(explicit: 'dark' | 'light' | 'system' | undefined, orgId?: string | null): DesignTheme {
  const [resolved, setResolved] = useState<DesignTheme>(() => readAppearanceTheme(explicit, orgId))

  useEffect(() => {
    const sync = () => {
      const next = readAppearanceTheme(explicit, orgId)
      setResolved((prev) => (prev === next ? prev : next))
    }
    sync()
    if (explicit === 'dark' || explicit === 'light' || typeof document === 'undefined') return

    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-scheme', 'data-theme'],
    })

    let mq: MediaQueryList | null = null
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      mq = window.matchMedia('(prefers-color-scheme: dark)')
      mq.addEventListener?.('change', sync)
    }

    return () => {
      observer.disconnect()
      mq?.removeEventListener?.('change', sync)
    }
  }, [explicit, orgId])

  return resolved
}

/**
 * Full-bleed native `/design` workspace hosting the Hanzo Design editor with
 * origin-verified `hanzo:design:*` host bridging and A2UI 1.0 library sync.
 */
export function DesignPane({
  editorUrl,
  apiBase,
  org,
  token,
  theme: themeProp,
  at = '',
  onOpenInChat,
  onOpenStudio,
  onNavigate,
  loadTimeoutMs = DESIGN_LOAD_TIMEOUT_MS,
}: DesignPaneProps) {
  const { t } = useI18n()
  const resolvedOrg = org !== undefined ? org : currentOrg()
  const resolvedToken = token !== undefined ? token : bearer()
  const resolvedApiBase = apiBase || api()
  const resolvedTheme = useResolvedDesignTheme(themeProp, resolvedOrg)

  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [exported, setExported] = useState<SavedA2UIComponent | null>(null)

  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const bridgeReadyRef = useRef(false)
  const pendingCommandsRef = useRef<Array<{ command: DesignCommand; tabId?: string }>>([])
  const lastThemeSentRef = useRef<DesignTheme | null>(null)
  const lastInitKeyRef = useRef<string | null>(null)

  // Keep the iframe's initial theme stable for a given mount/retry so live theme switches
  // sync via `hanzo:design:theme` postMessage without reloading the canvas.
  const initialThemeRef = useRef<DesignTheme>(resolvedTheme)
  const baseUrl = resolveDesignBaseUrl(editorUrl)

  const resolved = useMemo(() => {
    initialThemeRef.current = resolvedTheme
    return designEditorUrl({ editorUrl: baseUrl, theme: initialThemeRef.current })
    // Intentionally exclude `resolvedTheme`: theme updates flow over `hanzo:design:theme`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseUrl, attempt])

  const targetOrigin = resolved.origin

  const postToEditor = useCallback(
    (message: DesignHostMessage) => {
      const win = iframeRef.current?.contentWindow
      if (!win) return
      try {
        win.postMessage(message, targetOrigin)
      } catch {
        // Detached or cross-origin window no longer reachable
      }
    },
    [targetOrigin],
  )

  const sendInit = useCallback(() => {
    const message: DesignInitMessage = {
      type: 'hanzo:design:init',
      token: resolvedToken ?? null,
      apiBase: resolvedApiBase,
      org: resolvedOrg ?? null,
      theme: resolvedTheme,
    }
    postToEditor(message)
    lastThemeSentRef.current = resolvedTheme
    lastInitKeyRef.current = `${resolvedToken ?? ''}\0${resolvedApiBase}\0${resolvedOrg ?? ''}`
  }, [postToEditor, resolvedToken, resolvedApiBase, resolvedOrg, resolvedTheme])

  const sendInitRef = useRef(sendInit)
  sendInitRef.current = sendInit

  // Reset bridge state whenever the base URL or retry attempt changes.
  useEffect(() => {
    bridgeReadyRef.current = false
    lastThemeSentRef.current = null
    lastInitKeyRef.current = null
    setStatus('loading')
  }, [baseUrl, attempt])

  // Timeout fallback when the editor host is unreachable or blocked.
  useEffect(() => {
    if (status !== 'loading') return
    const timer = window.setTimeout(() => {
      setStatus((prev) => (prev === 'loading' ? 'error' : prev))
    }, loadTimeoutMs)
    return () => window.clearTimeout(timer)
  }, [status, attempt, loadTimeoutMs])

  // Live theme sync after the editor has announced ready (or loaded).
  useEffect(() => {
    if (!bridgeReadyRef.current && status !== 'ready') return
    if (lastThemeSentRef.current === resolvedTheme) return
    postToEditor({ type: 'hanzo:design:theme', theme: resolvedTheme })
    lastThemeSentRef.current = resolvedTheme
  }, [resolvedTheme, status, postToEditor])

  // Live auth / org / apiBase sync after the editor has announced ready.
  useEffect(() => {
    if (!bridgeReadyRef.current) return
    const key = `${resolvedToken ?? ''}\0${resolvedApiBase}\0${resolvedOrg ?? ''}`
    if (lastInitKeyRef.current === key) return
    sendInit()
  }, [resolvedToken, resolvedApiBase, resolvedOrg, sendInit])

  // Origin-verified `hanzo:design:*` inbound message bridge.
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== targetOrigin) return
      const frameWin = iframeRef.current?.contentWindow
      if (frameWin && event.source && event.source !== frameWin) return
      const data = event.data as Record<string, unknown> | null
      if (!data || typeof data !== 'object' || typeof data.type !== 'string') return

      if (data.type === 'hanzo:design:ready') {
        bridgeReadyRef.current = true
        setStatus('ready')
        sendInitRef.current()
        if (pendingCommandsRef.current.length > 0) {
          const queued = pendingCommandsRef.current.splice(0)
          for (const command of queued) {
            postToEditor({ type: 'hanzo:design:command', command: command.command, ...(command.tabId ? { tabId: command.tabId } : {}) })
          }
        }
        return
      }

      if (data.type === 'hanzo:design:export-a2ui') {
        const payload = normalizeA2UIPayload(data.payload)
        if (!payload) return
        const title =
          typeof data.title === 'string' && data.title.trim()
            ? data.title.trim()
            : inferA2UITitle(payload)
        const surfaceId =
          typeof data.surfaceId === 'string' && data.surfaceId.trim()
            ? data.surfaceId.trim()
            : undefined
        try {
          const saved = saveA2UIComponent({ name: title, payload, surfaceId })
          setExported(saved)
        } catch {
          // Ignore oversized/invalid export payloads without crashing the workspace
        }
      }
    }

    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [targetOrigin, postToEditor])

  // Forward sidebar commands (`New Canvas`, `Open .fig / .pen`) to the embedded editor.
  useEffect(() => {
    const onCommand = (event: Event) => {
      const detail = (event as CustomEvent<{ command?: DesignCommand; tabId?: string }>).detail
      const command = detail?.command
      const tabId = detail?.tabId
      if (
        command !== 'new' &&
        command !== 'open' &&
        command !== 'recent' &&
        command !== 'storage' &&
        command !== 'storage-settings' &&
        command !== 'tab-select' &&
        command !== 'tab-close'
      ) return
      if (bridgeReadyRef.current) {
        postToEditor({ type: 'hanzo:design:command', command, ...(tabId ? { tabId } : {}) })
      } else {
        pendingCommandsRef.current.push(tabId ? { command, tabId } : { command })
      }
    }
    window.addEventListener(DESIGN_COMMAND_EVENT, onCommand)
    return () => window.removeEventListener(DESIGN_COMMAND_EVENT, onCommand)
  }, [postToEditor])

  const savedComponents = useSyncExternalStore(
    subscribeA2UILibrary,
    () => listSavedA2UI(),
    emptySavedA2UISnapshot,
  )

  const showComponents = at === 'components' || at.startsWith('components/')

  const handleLoad = useCallback(() => {
    setStatus((prev) => (prev === 'error' ? prev : 'ready'))
  }, [])

  const handleError = useCallback(() => {
    bridgeReadyRef.current = false
    setStatus('error')
  }, [])

  // Bind native load/error listeners directly on the iframe element so @hanzo/gui
  // `View render={...}` prop merging never drops iframe lifecycle events.
  useEffect(() => {
    const frame = iframeRef.current
    if (!frame) return
    frame.addEventListener('load', handleLoad)
    frame.addEventListener('error', handleError)
    return () => {
      frame.removeEventListener('load', handleLoad)
      frame.removeEventListener('error', handleError)
    }
  }, [attempt, baseUrl, handleLoad, handleError])

  const handleRetry = useCallback(() => {
    bridgeReadyRef.current = false
    setStatus('loading')
    setAttempt((n) => n + 1)
  }, [])

  const handleOpenNewTab = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.open(resolved.standalone, '_blank', 'noopener,noreferrer')
    }
  }, [resolved.standalone])

  const handleOpenStudio = useCallback(() => {
    if (onOpenStudio) onOpenStudio()
    else if (onNavigate) onNavigate(studio(''))
    else if (typeof window !== 'undefined') window.location.assign(studio(''))
  }, [onOpenStudio, onNavigate])

  const handleOpenComponentInChat = useCallback(
    (item: SavedA2UIComponent) => {
      setExported(null)
      if (onOpenInChat) {
        onOpenInChat(item)
      } else if (onNavigate) {
        onNavigate(`/chat?a2ui=${encodeURIComponent(item.id)}`)
      }
    },
    [onOpenInChat, onNavigate],
  )

  return (
    <YStack
      data-slot="design-pane"
      flex={1}
      minW={0}
      minH={0}
      height="100%"
      width="100%"
      position="relative"
      overflow="hidden"
      bg="$background"
    >
      <View
        key={attempt}
        ref={iframeRef as never}
        flex={1}
        width="100%"
        height="100%"
        minW={0}
        minH={0}
        borderWidth={0}
        bg="transparent"
        render={
          <iframe
            ref={iframeRef}
            src={resolved.src}
            title={t('Hanzo Design')}
            allow={ALLOW}
            referrerPolicy="strict-origin-when-cross-origin"
            data-slot="design-frame"
            onLoad={handleLoad}
            onError={handleError}
          />
        }
      />

      {status === 'loading' ? (
        <YStack
          data-slot="design-loading"
          position="absolute"
          t={0}
          l={0}
          r={0}
          b={0}
          bg="$background"
          p="$4"
          gap="$4"
        >
          <XStack items="center" justify="space-between" gap="$3">
            <XStack items="center" gap="$2">
              <YStack width={24} height={24} rounded="$2" bg="$sunken" borderWidth={1} borderColor="$edge" />
              <YStack width={120} height={14} rounded="$2" bg="$sunken" />
            </XStack>
            <XStack items="center" gap="$2">
              <YStack width={64} height={24} rounded="$2" bg="$sunken" />
              <YStack width={64} height={24} rounded="$2" bg="$sunken" />
            </XStack>
          </XStack>
          <YStack
            flex={1}
            minH={0}
            rounded="$3"
            borderWidth={1}
            borderColor="$edge"
            bg="$sunken"
            items="center"
            justify="center"
            gap="$3"
          >
            <Spinner size={24} color="$soft" />
            <Text fontSize="$2" color="$soft">
              {t('Loading Hanzo Design…')}
            </Text>
          </YStack>
        </YStack>
      ) : null}

      {status === 'error' ? (
        <YStack
          data-slot="design-fallback"
          position="absolute"
          t={0}
          l={0}
          r={0}
          b={0}
          bg="$background"
          items="center"
          justify="center"
          p="$6"
        >
          <YStack
            maxW={420}
            width="100%"
            p="$5"
            rounded="$4"
            borderWidth={1}
            borderColor="$edge"
            bg="$sunken"
            gap="$3"
            items="center"
          >
            <Layers size={22} aria-hidden />
            <Text fontSize="$4" fontWeight="600" color="$ink" text="center">
              {t('Hanzo Design is unreachable')}
            </Text>
            <Text fontSize="$2" color="$soft" text="center">
              {t('The vector editor did not respond in time. Retry here, open it in a new tab, or switch to Hanzo Studio.')}
            </Text>
            <XStack items="center" justify="center" gap="$2" flexWrap="wrap" pt="$1">
              <Button
                size="sm"
                variant="outline"
                data-slot="design-retry"
                onPress={handleRetry}
              >
                <RotateCw size={14} aria-hidden />
                {t('Retry')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                data-slot="design-open-tab"
                onPress={handleOpenNewTab}
              >
                <ExternalLink size={14} aria-hidden />
                {t('Open in new tab')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                data-slot="design-open-studio"
                onPress={handleOpenStudio}
              >
                <Sparkles size={14} aria-hidden />
                {t('Open Hanzo Studio')}
              </Button>
            </XStack>
          </YStack>
        </YStack>
      ) : null}

      {exported ? (
        <XStack
          data-slot="design-export-banner"
          role="status"
          position="absolute"
          b={16}
          r={16}
          maxW={460}
          items="center"
          gap="$2.5"
          px="$3"
          py="$2.5"
          rounded="$3"
          borderWidth={1}
          borderColor="$edge"
          bg="$background"
          z="var(--z-raised)"
        >
          <Bookmark size={14} aria-hidden />
          <Text fontSize="$2" color="$ink" flex={1} minW={0} numberOfLines={1}>
            {t('Saved "{title}" to Components', { title: exported.name })}
          </Text>
          <Button
            size="xs"
            variant="outline"
            data-slot="design-open-in-chat"
            onPress={() => handleOpenComponentInChat(exported)}
          >
            <MessageSquare size={12} aria-hidden />
            {t('Open in Chat')}
          </Button>
          <Button
            size="xs"
            variant="ghost"
            data-slot="design-export-dismiss"
            aria-label={t('Dismiss')}
            onPress={() => setExported(null)}
          >
            <X size={12} aria-hidden />
            {t('Dismiss')}
          </Button>
        </XStack>
      ) : null}

      {showComponents ? (
        <YStack
          data-slot="design-components-panel"
          position="absolute"
          t={0}
          l={0}
          r={0}
          b={0}
          bg="$background"
          p="$5"
          gap="$4"
          overflowY="auto"
        >
          <XStack items="center" justify="space-between" gap="$3" flexWrap="wrap">
            <XStack items="center" gap="$2">
              <Bookmark size={16} aria-hidden />
              <Text fontSize="$4" fontWeight="600" color="$ink">
                {t('Saved Components')}
              </Text>
              <Text fontSize="$2" color="$soft">
                {savedComponents.length}
              </Text>
            </XStack>
            <Button
              size="sm"
              variant="outline"
              data-slot="design-back-to-canvas"
              onPress={() => onNavigate?.(design(''))}
            >
              {t('Back to Canvas')}
            </Button>
          </XStack>

          {savedComponents.length === 0 ? (
            <YStack
              p="$5"
              rounded="$3"
              borderWidth={1}
              borderColor="$edge"
              bg="$sunken"
              gap="$1.5"
              maxW={520}
            >
              <Text fontSize="$3" fontWeight="500" color="$ink">
                {t('No saved components yet')}
              </Text>
              <Text fontSize="$2" color="$soft">
                {t('Export a selection as A2UI from the Design canvas to save reusable interactive components for Chat.')}
              </Text>
            </YStack>
          ) : (
            <YStack gap="$2" maxW={720}>
              {savedComponents.map((item) => (
                <XStack
                  key={item.id}
                  data-slot="design-component-row"
                  items="center"
                  justify="space-between"
                  gap="$3"
                  px="$3"
                  py="$2.5"
                  rounded="$3"
                  borderWidth={1}
                  borderColor="$edge"
                  bg="$sunken"
                >
                  <YStack flex={1} minW={0} gap="$0.5">
                    <Text fontSize="$2" fontWeight="500" color="$ink" numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text fontSize="$1" color="$soft" numberOfLines={1}>
                      {item.surfaceId}
                    </Text>
                  </YStack>
                  <XStack items="center" gap="$1.5">
                    <Button
                      size="xs"
                      variant="outline"
                      onPress={() => handleOpenComponentInChat(item)}
                    >
                      <MessageSquare size={12} aria-hidden />
                      {t('Open in Chat')}
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      aria-label={t('Delete saved component')}
                      onPress={() => deleteA2UIComponent(item.id)}
                    >
                      <Trash2 size={12} aria-hidden />
                    </Button>
                  </XStack>
                </XStack>
              ))}
            </YStack>
          )}
        </YStack>
      ) : null}
    </YStack>
  )
}

export default DesignPane
