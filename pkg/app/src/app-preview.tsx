'use client'

/**
 * Drop-in embeddable & animated scripted preview container for any Hanzo
 * standalone app (`@hanzo/app/app-preview`).
 *
 * Wraps any `NativeAppProps` component inside `<AppStoreProvider>` backed by an
 * isolated `createMemoryStore(initialState)` so previews never mutate browser
 * `localStorage`, and renders a monochrome Play/Pause HUD + animated cursor
 * matching `hanzo.ai`'s `DesktopShowcase`.
 *
 * Licensed under Apache-2.0 OR MIT.
 */
import { Box, Text, View, XStack, YStack } from '@hanzo/ui'
import { Pause, Play, RotateCcw } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type RefObject,
} from 'react'
import type { NativeAppProps } from './app-client'
import {
  applyScriptStep,
  createDefaultDemoScript,
  createMemoryStore,
  type AppStoreAdapter,
  type PreviewScriptStep,
  type TourCursorState,
} from './app-state'
import { AppStoreProvider } from './app-workspace'

export type AppPreviewMode = 'interactive' | 'scripted'

export interface AppPreviewProps {
  /** Any standalone Hanzo app component implementing `NativeAppProps`. */
  readonly app: ComponentType<NativeAppProps>
  /** Optional partial overrides merged into the generated `NativeAppProps`. */
  readonly appProps?: Partial<NativeAppProps>
  readonly appId?: string
  readonly appName?: string
  readonly suite?: string
  readonly summary?: string
  readonly hip?: string
  /** Initial sandboxed state loaded into `createMemoryStore(initialState)`. */
  readonly initialState?: Record<string, unknown>
  /** Optional caller-managed memory store (defaults to an internal isolated store). */
  readonly store?: AppStoreAdapter
  /** `'interactive'` allows free exploration; `'scripted'` runs the animated tour. */
  readonly mode?: AppPreviewMode
  /** Start playing automatically when mounted (defaults to `mode === 'scripted'`). */
  readonly autoPlay?: boolean
  /** Loop back to step 0 after the final script step (default: `true`). */
  readonly loop?: boolean
  /** Custom scripted steps; defaults to `createDefaultDemoScript(appName, hip)`. */
  readonly script?: readonly PreviewScriptStep[]
  /** Container height (default: `620`). */
  readonly height?: number | string
  /** Display the monochrome Play/Pause HUD overlay (default: `true`). */
  readonly showHud?: boolean
  /** Navigation callback intercepted from the embedded app. */
  readonly onNavigate?: (to: string) => void
  /** Invoked whenever a scripted step executes. */
  readonly onStepChange?: (
    stepIndex: number,
    step: PreviewScriptStep,
    cursor: TourCursorState,
  ) => void
  readonly className?: string
}

const DEFAULT_STEP_MS = 1800

const FOCUS_RING = {
  outlineWidth: 2,
  outlineStyle: 'solid',
  outlineColor: 'var(--ring)',
} as const

function PreviewCursor({
  containerRef,
  active,
  cursor,
}: {
  readonly containerRef: RefObject<HTMLElement | null>
  readonly active: boolean
  readonly cursor: TourCursorState
}) {
  const [pos, setPos] = useState<{ x: number; y: number; visible: boolean }>({
    x: 120,
    y: 96,
    visible: false,
  })

  useEffect(() => {
    if (!active || !cursor.target) {
      setPos((prev) => (prev.visible ? { ...prev, visible: false } : prev))
      return
    }
    const measure = () => {
      const box = containerRef.current
      if (!box) return
      const el =
        box.querySelector<HTMLElement>(`[data-tour-target="${cursor.target}"]`) ??
        box.querySelector<HTMLElement>(`[data-slot="${cursor.target}"]`)
      if (!el) return
      const br = box.getBoundingClientRect()
      const er = el.getBoundingClientRect()
      if (br.width === 0 || er.width === 0) return
      const rawX = er.left + er.width * 0.52 - br.left
      const rawY = er.top + er.height * 0.54 - br.top
      const x = Math.min(Math.max(8, rawX), Math.max(24, br.width - 28))
      const y = Math.min(Math.max(8, rawY), Math.max(24, br.height - 28))
      setPos({ x: Math.round(x), y: Math.round(y), visible: true })
    }
    measure()
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(measure) : 0
    window.addEventListener('resize', measure, { passive: true })
    return () => {
      if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
      window.removeEventListener('resize', measure)
    }
  }, [active, cursor.target, containerRef])

  if (!active || !pos.visible) return null

  return (
    <XStack
      data-slot="app-preview-cursor"
      data-clicking={cursor.clicking ? 'true' : 'false'}
      aria-hidden="true"
      position="absolute"
      t={pos.y}
      l={pos.x}
      z="var(--z-popover)"
      items="flex-start"
      gap="$1.5"
      pointerEvents="none"
      $platform-web={{
        transition: 'top 420ms cubic-bezier(0.22, 1, 0.36, 1), left 420ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      <View position="relative" width={22} height={22}>
        {cursor.clicking ? (
          <View
            position="absolute"
            t={-5}
            r={-5}
            b={-5}
            l={-5}
            rounded="$10"
            borderWidth={1.5}
            borderColor="var(--white-78)"
            bg="var(--white-14)"
          />
        ) : null}
        <svg viewBox="0 0 24 24" width={22} height={22} fill="none">
          <path
            d="M4.5 3.2L18.8 12.6L12.1 14.1L9.2 20.5L4.5 3.2Z"
            fill="var(--white)"
            stroke="var(--black)"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      </View>
      {cursor.caption ? (
        <XStack
          px="$2"
          py="$1"
          rounded="$10"
          bg="var(--surface-overlay)"
          borderWidth={1}
          borderColor="var(--border-strong)"
          boxShadow="var(--shadow-md)"
        >
          <Text fontSize="$1" color="$ink" numberOfLines={1}>
            {cursor.caption}
          </Text>
        </XStack>
      ) : null}
    </XStack>
  )
}

/**
 * Sandboxed, embeddable preview frame for any Hanzo standalone app.
 */
export function AppPreview({
  app: AppComponent,
  appProps,
  appId,
  appName,
  suite,
  summary,
  hip,
  initialState,
  store,
  mode = 'interactive',
  autoPlay,
  loop = true,
  script,
  height = 620,
  showHud = true,
  onNavigate,
  onStepChange,
  className,
}: AppPreviewProps) {
  const containerRef = useRef<HTMLElement | null>(null)
  const internalStoreRef = useRef<AppStoreAdapter | null>(null)
  if (!internalStoreRef.current) {
    internalStoreRef.current = createMemoryStore(initialState)
  }
  const activeStore = store ?? internalStoreRef.current

  const resolvedAppId = appId ?? appProps?.appId ?? 'preview'
  const resolvedAppName = appName ?? appProps?.appName ?? 'Hanzo App'
  const resolvedSuite = suite ?? appProps?.suite ?? 'Hanzo'
  const resolvedSummary = summary ?? appProps?.summary ?? ''
  const resolvedHip = hip ?? appProps?.hip ?? ''

  const steps = useMemo<readonly PreviewScriptStep[]>(
    () => (script && script.length > 0 ? script : createDefaultDemoScript(resolvedAppName, resolvedHip)),
    [script, resolvedAppName, resolvedHip],
  )

  const shouldAutoPlay = autoPlay ?? mode === 'scripted'
  const [playing, setPlaying] = useState<boolean>(shouldAutoPlay)
  const [stepIndex, setStepIndex] = useState<number>(0)
  const [cursor, setCursor] = useState<TourCursorState>({ target: null, clicking: false })

  useEffect(() => {
    setPlaying(autoPlay ?? mode === 'scripted')
  }, [autoPlay, mode])

  useEffect(() => {
    if (!playing || steps.length === 0) return
    const currentIdx = stepIndex % steps.length
    const step = steps[currentIdx]
    const nextCursor = applyScriptStep(activeStore, step)
    setCursor(nextCursor)
    onStepChange?.(currentIdx, step, nextCursor)

    const holdMs = Math.max(120, step.durationMs ?? DEFAULT_STEP_MS)
    const timer = setTimeout(() => {
      if (currentIdx + 1 < steps.length) {
        setStepIndex(currentIdx + 1)
      } else if (loop) {
        setStepIndex(0)
      } else {
        setPlaying(false)
      }
    }, holdMs)

    return () => clearTimeout(timer)
  }, [playing, stepIndex, steps, activeStore, loop, onStepChange])

  const handlePauseOnInteract = useCallback(() => {
    setPlaying((wasPlaying) => (wasPlaying ? false : wasPlaying))
  }, [])

  const handleTogglePlay = useCallback(() => {
    setPlaying((prev) => {
      if (!prev && stepIndex >= steps.length - 1 && !loop) {
        setStepIndex(0)
      }
      return !prev
    })
  }, [stepIndex, steps.length, loop])

  const handleReset = useCallback(() => {
    activeStore.reset()
    setStepIndex(0)
    setCursor({ target: null, clicking: false })
  }, [activeStore])

  const mergedProps = useMemo<NativeAppProps>(
    () => ({
      appId: resolvedAppId,
      appName: resolvedAppName,
      suite: resolvedSuite,
      summary: resolvedSummary,
      hip: resolvedHip,
      apiBase: appProps?.apiBase ?? 'https://api.hanzo.ai',
      isAuthenticated: appProps?.isAuthenticated ?? false,
      getToken: appProps?.getToken ?? (() => null),
      org: appProps?.org ?? null,
      onNavigate: onNavigate ?? appProps?.onNavigate ?? (() => {}),
    }),
    [
      resolvedAppId,
      resolvedAppName,
      resolvedSuite,
      resolvedSummary,
      resolvedHip,
      appProps?.apiBase,
      appProps?.isAuthenticated,
      appProps?.getToken,
      appProps?.org,
      appProps?.onNavigate,
      onNavigate,
    ],
  )

  const currentStep = steps[stepIndex % Math.max(1, steps.length)]
  const activeCaption = cursor.caption ?? currentStep?.caption ?? currentStep?.label

  return (
    <AppStoreProvider store={activeStore}>
      <YStack
        ref={(node: unknown) => {
          containerRef.current = (node as HTMLElement | null) ?? null
        }}
        className={className}
        data-slot="app-preview"
        data-app-id={resolvedAppId}
        data-mode={mode}
        data-tour={playing ? 'running' : 'paused'}
        position="relative"
        width="100%"
        height={height}
        minH={320}
        rounded="$4"
        overflow="hidden"
        borderWidth={1}
        borderColor="var(--border-strong)"
        bg="var(--background)"
        boxShadow="var(--shadow-floating)"
        $platform-web={{ accentColor: 'var(--foreground)' }}
      >
        <YStack
          data-slot="app-preview-viewport"
          flex={1}
          minH={0}
          overflow="hidden"
          onPointerDownCapture={handlePauseOnInteract}
          onKeyDownCapture={handlePauseOnInteract}
        >
          <AppComponent {...mergedProps} />
        </YStack>

        <PreviewCursor containerRef={containerRef} active={playing} cursor={cursor} />

        {showHud ? (
          <XStack
            data-slot="app-preview-hud"
            role="region"
            aria-label={`${resolvedAppName} preview controls`}
            position="absolute"
            r={12}
            b={12}
            z="var(--z-popover)"
            items="center"
            gap="$2"
            maxW="calc(100% - 24px)"
            pl="$2.5"
            pr="$2"
            py="$1.5"
            rounded="$10"
            bg="var(--surface-overlay)"
            borderWidth={1}
            borderColor="var(--border-strong)"
            boxShadow="var(--shadow-floating)"
            $platform-web={{
              backdropFilter: 'blur(16px) saturate(150%)',
            }}
          >
            <View
              aria-hidden="true"
              width={6}
              height={6}
              rounded="$10"
              bg={playing ? 'var(--foreground)' : 'var(--white-40)'}
              shrink={0}
            />
            <Text
              data-slot="app-preview-status"
              fontFamily="$mono"
              fontSize="$1"
              color="$soft"
              numberOfLines={1}
              maxW={260}
            >
              {playing
                ? activeCaption || `Tour ${stepIndex + 1}/${steps.length}`
                : 'Interactive preview'}
            </Text>
            <XStack
              render={<button type="button" />}
              data-slot="app-preview-toggle"
              aria-label={playing ? 'Pause preview tour' : 'Play preview tour'}
              onClick={handleTogglePlay}
              items="center"
              gap="$1.5"
              height={24}
              px="$2.5"
              rounded="$10"
              borderWidth={1}
              borderColor="var(--border-strong)"
              bg={playing ? 'var(--white-10)' : 'var(--foreground)'}
              color={playing ? 'var(--foreground)' : 'var(--background)'}
              cursor="pointer"
              focusVisibleStyle={FOCUS_RING}
            >
              {playing ? <Pause size={11} aria-hidden /> : <Play size={11} aria-hidden />}
              <Text
                fontSize="$1"
                fontWeight="600"
                color={playing ? 'var(--foreground)' : 'var(--background)'}
              >
                {playing ? 'Pause' : 'Play'}
              </Text>
            </XStack>
            <Box
              render={<button type="button" />}
              data-slot="app-preview-reset"
              aria-label="Reset preview state"
              title="Reset preview state"
              onClick={handleReset}
              width={24}
              height={24}
              rounded="$10"
              borderWidth={1}
              borderColor="var(--border)"
              bg="transparent"
              color="$soft"
              items="center"
              justify="center"
              cursor="pointer"
              hoverStyle={{ bg: '$hover', color: '$ink' }}
              focusVisibleStyle={FOCUS_RING}
            >
              <RotateCcw size={11} aria-hidden />
            </Box>
          </XStack>
        ) : null}
      </YStack>
    </AppStoreProvider>
  )
}
