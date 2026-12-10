import { useEffect } from 'react'

export const SIDEBAR_SPAN_KEY = 'hanzo.sidebar.span'
export const APP_COLUMN_SPAN_KEY = 'hanzo.app.column'
export const MIN_SIDEBAR_SPAN = 180
export const MAX_SIDEBAR_SPAN = 420
export const DEFAULT_SIDEBAR_SPAN = 256
const COLLAPSE_DRAG_THRESHOLD = 110

export function clampSidebarSpan(raw: number): number {
  if (!Number.isFinite(raw)) return DEFAULT_SIDEBAR_SPAN
  return Math.max(MIN_SIDEBAR_SPAN, Math.min(MAX_SIDEBAR_SPAN, Math.round(raw)))
}

export function readSidebarSpan(): number {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(APP_COLUMN_SPAN_KEY) ?? localStorage.getItem(SIDEBAR_SPAN_KEY)
      if (saved != null) {
        const parsed = Number(saved)
        if (Number.isFinite(parsed) && parsed >= MIN_SIDEBAR_SPAN && parsed <= MAX_SIDEBAR_SPAN) {
          return Math.round(parsed)
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SIDEBAR_SPAN
}

export function saveSidebarSpan(span: number): number {
  const clamped = clampSidebarSpan(span)
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SIDEBAR_SPAN_KEY, String(clamped))
      localStorage.setItem(APP_COLUMN_SPAN_KEY, String(clamped))
    }
  } catch {
    // ignore storage errors
  }
  return clamped
}

export function applySidebarSpanToElement(col: HTMLElement, span: number): void {
  const clamped = clampSidebarSpan(span)
  col.style.setProperty('--span', `${clamped}px`)
  col.style.width = `var(--span, ${clamped}px)`
  col.style.maxWidth = `var(--span, ${clamped}px)`
  const win = col.closest('[data-slot="window"]') as HTMLElement | null
  win?.style.setProperty('--app-sidebar-span', `${clamped}px`)
  if (typeof document !== 'undefined') {
    document.documentElement?.style.setProperty('--app-sidebar-span', `${clamped}px`)
  }
}

export function triggerSidebarToggle(root: ParentNode = document): boolean {
  const candidates = Array.from(
    root.querySelectorAll<HTMLElement>('[data-slot="sidebar-toggle"]'),
  )
  const visible =
    candidates.find((btn) => {
      let cur: HTMLElement | null = btn
      while (cur && cur !== document.body) {
        if (typeof window !== 'undefined' && window.getComputedStyle(cur).display === 'none') {
          return false
        }
        cur = cur.parentElement
      }
      return true
    }) ?? candidates[0]

  if (!visible) return false
  visible.click()
  return true
}

export function attachSidebarResizers(root: ParentNode = document): () => void {
  const cleanups = new Map<HTMLElement, () => void>()

  const bindColumn = (col: HTMLElement) => {
    if (cleanups.has(col)) return
    if (col.closest('[data-slot="sidebar-peek"]')) return

    const currentSpan = readSidebarSpan()
    applySidebarSpanToElement(col, currentSpan)

    const nativeGutter = col.parentElement?.querySelector(
      '[role="separator"][aria-label="Resize sidebar"]:not([data-slot="sidebar-resizer"])',
    )
    if (nativeGutter) {
      const ro =
        typeof ResizeObserver !== 'undefined'
          ? new ResizeObserver(() => {
              const w = Math.round(col.getBoundingClientRect().width)
              if (w >= MIN_SIDEBAR_SPAN && w <= MAX_SIDEBAR_SPAN) {
                const win = col.closest('[data-slot="window"]') as HTMLElement | null
                win?.style.setProperty('--app-sidebar-span', `${w}px`)
                if (typeof document !== 'undefined') {
                  document.documentElement?.style.setProperty('--app-sidebar-span', `${w}px`)
                }
                try {
                  if (typeof localStorage !== 'undefined') {
                    localStorage.setItem(SIDEBAR_SPAN_KEY, String(w))
                  }
                } catch {
                  // ignore storage errors
                }
              }
            })
          : null
      ro?.observe(col)
      cleanups.set(col, () => ro?.disconnect())
      return
    }

    let handle = col.querySelector<HTMLDivElement>(':scope > [data-slot="sidebar-resizer"]')
    if (!handle) {
      handle = document.createElement('div')
      handle.setAttribute('data-slot', 'sidebar-resizer')
      handle.setAttribute('role', 'separator')
      handle.setAttribute('aria-orientation', 'vertical')
      handle.setAttribute('aria-label', 'Resize sidebar')
      handle.title = 'Drag to resize sidebar (double-click to reset)'
      handle.className = 'hz-sidebar-resizer'
      col.appendChild(handle)
    }

    let activeCleanup: (() => void) | null = null

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()

      const startX = e.clientX
      const measured = col.getBoundingClientRect().width
      const startSpan = measured >= MIN_SIDEBAR_SPAN ? measured : readSidebarSpan()
      let latestSpan = clampSidebarSpan(startSpan)
      let collapsedByDrag = false

      handle?.setAttribute('data-dragging', 'true')
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'

      const finish = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        handle?.removeAttribute('data-dragging')
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
        activeCleanup = null
        if (!collapsedByDrag) {
          saveSidebarSpan(latestSpan)
        }
      }

      const onMove = (ev: PointerEvent) => {
        const rawNext = startSpan + (ev.clientX - startX)
        if (rawNext < COLLAPSE_DRAG_THRESHOLD) {
          const shell = col.closest('[data-slot="sidebar-shell"]')
          if (!shell || shell.getAttribute('data-open') !== 'false') {
            collapsedByDrag = true
            triggerSidebarToggle(document)
            finish()
            return
          }
        }
        latestSpan = clampSidebarSpan(rawNext)
        applySidebarSpanToElement(col, latestSpan)
      }

      const onUp = () => finish()

      activeCleanup = finish
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }

    const onDoubleClick = (e: MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const reset = saveSidebarSpan(DEFAULT_SIDEBAR_SPAN)
      applySidebarSpanToElement(col, reset)
    }

    handle.addEventListener('pointerdown', onPointerDown)
    handle.addEventListener('dblclick', onDoubleClick)

    cleanups.set(col, () => {
      activeCleanup?.()
      handle?.removeEventListener('pointerdown', onPointerDown)
      handle?.removeEventListener('dblclick', onDoubleClick)
      handle?.remove()
    })
  }

  const scan = () => {
    const cols = root.querySelectorAll<HTMLElement>(
      '[data-slot="sidebar-shell"] [data-slot="app-column"], [data-slot="sidebar-shell"] [data-slot="settings-column"]',
    )
    for (const col of cols) bindColumn(col)
    for (const [col, fn] of cleanups) {
      if (!col.isConnected) {
        fn()
        cleanups.delete(col)
      }
    }
  }

  scan()

  const observer =
    typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => scan())
      : null
  if (observer && root instanceof Node) {
    observer.observe(root, { childList: true, subtree: true })
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing || e.altKey || e.shiftKey) return
    if (e.key.toLowerCase() !== 'b') return
    const isMac = typeof navigator !== 'undefined' && /Mac/.test(navigator.userAgent)
    const modPressed = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
    if (!modPressed) return
    const target = e.target as HTMLElement | null
    if (target?.closest('[contenteditable="true"], [contenteditable=""], [role="dialog"]')) return
    if (triggerSidebarToggle(root)) {
      e.preventDefault()
    }
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onKeyDown)
  }

  return () => {
    observer?.disconnect()
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', onKeyDown)
    }
    for (const fn of cleanups.values()) fn()
    cleanups.clear()
  }
}

export function useSidebarResizer(): void {
  useEffect(() => attachSidebarResizers(document), [])
}
