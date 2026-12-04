'use client'

import type { RailLink } from '@hanzo/ui/chat'
import { Bookmark, Clock, Database, File, FolderOpen, PenTool, SlidersHorizontal } from 'lucide-react'
import { design } from '../lib/host'

export type DesignView = 'recent' | 'canvas' | 'storage' | 'components'

export type DesignCommand = 'new' | 'open' | 'recent' | 'storage' | 'storage-settings' | 'tab-select' | 'tab-close'

export interface DesignTabInfo {
  readonly id: string
  readonly name: string
  readonly active: boolean
  readonly dirty?: boolean
}

export const DESIGN_COMMAND_EVENT = 'hanzo:design:command'

/** Broadcast a command from the Design sidebar to the active DesignPane. */
export function dispatchDesignCommand(command: DesignCommand, tabId?: string): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent<{ command: DesignCommand; tabId?: string }>(DESIGN_COMMAND_EVENT, {
      detail: tabId ? { command, tabId } : { command },
    }),
  )
}

/** Parse `/design` or `/design/components` into the active Design sidebar view. */
export function parseDesignView(pathname: string): DesignView {
  const clean = pathname.replace(/\/+$/, '')
  if (clean === '/design/components' || clean.startsWith('/design/components/')) {
    return 'components'
  }
  return 'recent'
}

/**
 * Contextual left-sidebar navigation for `/design`.
 * Standardizes Design with Hanzo App's native tabbed workspace pattern:
 * Workspace actions, native Open tabs list synced with the editor, and s3.hanzo.ai Storage.
 */
export function designNav(
  activeView: DesignView,
  move: (to: string) => void,
  t: (k: string) => string = (k) => k,
  openTabs: readonly DesignTabInfo[] = [],
): { id: string; label: string; links: RailLink[] }[] {
  const sections: { id: string; label: string; links: RailLink[] }[] = [
    {
      id: 'design',
      label: '',
      links: [
        {
          id: 'recent',
          label: t('Recent'),
          active: activeView === 'recent',
          icon: <Clock size={16} aria-hidden />,
          onPress: () => {
            move(design(''))
            dispatchDesignCommand('recent')
          },
        },
        {
          id: 'new-canvas',
          label: t('New Canvas'),
          active: activeView === 'canvas' && openTabs.length === 0,
          icon: <PenTool size={16} aria-hidden />,
          onPress: () => {
            move(design(''))
            dispatchDesignCommand('new')
          },
        },
        {
          id: 'open-file',
          label: t('Open .fig / .pen'),
          active: false,
          icon: <FolderOpen size={16} aria-hidden />,
          onPress: () => {
            move(design(''))
            dispatchDesignCommand('open')
          },
        },
        {
          id: 'saved-components',
          label: t('Saved Components'),
          active: activeView === 'components',
          icon: <Bookmark size={16} aria-hidden />,
          onPress: () => move(design('components')),
        },
      ],
    },
  ]

  if (openTabs.length > 0) {
    sections.push({
      id: 'open-tabs',
      label: t('Open tabs'),
      links: openTabs.map((tab) => ({
        id: `design-tab-${tab.id}`,
        label: tab.dirty ? `${tab.name} •` : tab.name,
        active: activeView === 'canvas' && tab.active,
        icon: <File size={15} aria-hidden />,
        onPress: () => {
          move(design(''))
          dispatchDesignCommand('tab-select', tab.id)
        },
      })),
    })
  }

  sections.push({
    id: 'storage',
    label: t('Storage'),
    links: [
      {
        id: 'storage-workspace',
        label: t('s3.hanzo.ai'),
        active: activeView === 'storage',
        icon: <Database size={16} aria-hidden />,
        onPress: () => {
          move(design(''))
          dispatchDesignCommand('storage')
        },
      },
      {
        id: 'storage-settings',
        label: t('Storage settings'),
        active: false,
        icon: <SlidersHorizontal size={16} aria-hidden />,
        onPress: () => {
          move(design(''))
          dispatchDesignCommand('storage-settings')
        },
      },
    ],
  })

  return sections
}
