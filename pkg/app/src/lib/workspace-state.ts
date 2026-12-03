import { useSyncExternalStore } from 'react'

export type WebSurfaceKind = 'chat' | 'browser' | 'files' | 'diff' | 'context'

export interface WebSurfaceTab {
  id: string
  kind: WebSurfaceKind
  title: string
  url?: string
}

export interface WebSurfaceMeta {
  kind: WebSurfaceKind
  label: string
  shortcut: string
}

export const WEB_SURFACE_META: readonly WebSurfaceMeta[] = [
  { kind: 'chat', label: 'Side chat', shortcut: 'S' },
  { kind: 'browser', label: 'Browser', shortcut: 'B' },
  { kind: 'files', label: 'Files', shortcut: 'F' },
  { kind: 'diff', label: 'Diff', shortcut: 'D' },
  { kind: 'context', label: 'Context', shortcut: 'C' },
]

export interface WebWorkspacePanelsState {
  rightOpen: boolean
  maximized: boolean
  bottomOpen: boolean
  detailsOpen: boolean
  width: number
  tabs: WebSurfaceTab[]
  activeTabId: string | null
}

const WIDTH_KEY = 'hanzo.web.surfaceWidth'

function readSurfaceWidth(): number {
  try {
    if (typeof localStorage !== 'undefined') {
      const n = Number(localStorage.getItem(WIDTH_KEY))
      if (Number.isFinite(n) && n >= 320 && n <= 820) return n
    }
  } catch {
    // ignore storage errors
  }
  return 440
}

let panelState: WebWorkspacePanelsState = {
  rightOpen: false,
  maximized: false,
  bottomOpen: false,
  detailsOpen: false,
  width: typeof window !== 'undefined' ? readSurfaceWidth() : 440,
  tabs: [],
  activeTabId: null,
}

const listeners = new Set<() => void>()

function emit(next: WebWorkspacePanelsState) {
  panelState = next
  for (const fn of listeners) fn()
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function getWebWorkspacePanelsSnapshot(): WebWorkspacePanelsState {
  return panelState
}

export function useWebWorkspacePanels(): WebWorkspacePanelsState {
  return useSyncExternalStore(subscribe, getWebWorkspacePanelsSnapshot, getWebWorkspacePanelsSnapshot)
}

export function toggleWebRightPanel() {
  emit({
    ...panelState,
    rightOpen: !panelState.rightOpen,
    maximized: panelState.rightOpen ? false : panelState.maximized,
  })
}

export function toggleWebMaximized() {
  if (!panelState.rightOpen) return
  emit({ ...panelState, maximized: !panelState.maximized })
}

export function toggleWebBottomDrawer() {
  emit({ ...panelState, bottomOpen: !panelState.bottomOpen })
}

export function toggleWebDetailsPopover() {
  emit({ ...panelState, detailsOpen: !panelState.detailsOpen })
}

export function closeWebDetailsPopover() {
  if (!panelState.detailsOpen) return
  emit({ ...panelState, detailsOpen: false })
}

export function setWebSurfaceWidth(width: number) {
  const clamped = Math.max(320, Math.min(820, Math.round(width)))
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WIDTH_KEY, String(clamped))
    }
  } catch {
    // ignore
  }
  emit({ ...panelState, width: clamped })
}

export function openWebSurface(kind: WebSurfaceKind, opts?: { title?: string; url?: string }) {
  const meta = WEB_SURFACE_META.find((s) => s.kind === kind)
  const existing =
    kind === 'files' || kind === 'diff' || kind === 'context'
      ? panelState.tabs.find((t) => t.kind === kind)
      : undefined
  if (existing) {
    emit({ ...panelState, rightOpen: true, activeTabId: existing.id })
    return
  }
  const tab: WebSurfaceTab = {
    id: `${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    kind,
    title: opts?.title ?? meta?.label ?? kind,
    url: kind === 'browser' ? (opts?.url ?? 'https://hanzo.ai') : opts?.url,
  }
  emit({
    ...panelState,
    rightOpen: true,
    tabs: [...panelState.tabs, tab],
    activeTabId: tab.id,
  })
}

export function selectWebSurfaceTab(id: string) {
  emit({ ...panelState, activeTabId: id })
}

export function closeWebSurfaceTab(id: string) {
  const remaining = panelState.tabs.filter((t) => t.id !== id)
  const nextActive =
    panelState.activeTabId === id
      ? (remaining[remaining.length - 1]?.id ?? null)
      : panelState.activeTabId
  emit({ ...panelState, tabs: remaining, activeTabId: nextActive })
}

export function resetWebWorkspacePanelsForTest() {
  emit({
    rightOpen: false,
    maximized: false,
    bottomOpen: false,
    detailsOpen: false,
    width: 440,
    tabs: [],
    activeTabId: null,
  })
}
