import { describe, expect, it } from 'vitest'
import {
  closeWebSurfaceTab,
  getWebWorkspacePanelsSnapshot,
  openWebSurface,
  resetWebWorkspacePanelsForTest,
  setWebSurfaceWidth,
  toggleWebBottomDrawer,
  toggleWebMaximized,
  toggleWebRightPanel,
} from './workspace-state'

describe('workspace-state', () => {
  it('manages right panel, tabs, drawer, and clamped width', () => {
    resetWebWorkspacePanelsForTest()
    expect(getWebWorkspacePanelsSnapshot().rightOpen).toBe(false)

    openWebSurface('files')
    let snap = getWebWorkspacePanelsSnapshot()
    expect(snap.rightOpen).toBe(true)
    expect(snap.tabs).toHaveLength(1)

    // Singleton kinds deduplicate instead of opening duplicate tabs.
    openWebSurface('files')
    expect(getWebWorkspacePanelsSnapshot().tabs).toHaveLength(1)

    toggleWebMaximized()
    expect(getWebWorkspacePanelsSnapshot().maximized).toBe(true)
    toggleWebRightPanel()
    expect(getWebWorkspacePanelsSnapshot().rightOpen).toBe(false)
    expect(getWebWorkspacePanelsSnapshot().maximized).toBe(false)

    toggleWebBottomDrawer()
    expect(getWebWorkspacePanelsSnapshot().bottomOpen).toBe(true)

    setWebSurfaceWidth(1200)
    expect(getWebWorkspacePanelsSnapshot().width).toBe(820)
    setWebSurfaceWidth(100)
    expect(getWebWorkspacePanelsSnapshot().width).toBe(320)

    snap = getWebWorkspacePanelsSnapshot()
    closeWebSurfaceTab(snap.tabs[0]!.id)
    expect(getWebWorkspacePanelsSnapshot().tabs).toHaveLength(0)
    expect(getWebWorkspacePanelsSnapshot().activeTabId).toBeNull()
  })
})
