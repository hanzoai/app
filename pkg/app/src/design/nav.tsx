'use client'

import type { RailLink } from '@hanzo/ui/chat'
import { Bookmark, FolderOpen, PenTool, Sparkles } from 'lucide-react'
import { design, studio } from '../lib/host'

export type DesignView = 'canvas' | 'components'

export type DesignCommand = 'new' | 'open'

export const DESIGN_COMMAND_EVENT = 'hanzo:design:command'

/** Broadcast a command from the Design sidebar (New Canvas / Open .fig/.pen) to the active DesignPane. */
export function dispatchDesignCommand(command: DesignCommand): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<{ command: DesignCommand }>(DESIGN_COMMAND_EVENT, { detail: { command } }))
}

/** Parse `/design` or `/design/components` into the active Design sidebar view. */
export function parseDesignView(pathname: string): DesignView {
  const clean = pathname.replace(/\/+$/, '')
  if (clean === '/design/components' || clean.startsWith('/design/components/')) {
    return 'components'
  }
  return 'canvas'
}

/** Contextual left-sidebar navigation for `/design` (cohesive with `/chat`, `/dev`, `/flow`, `/research`). */
export function designNav(
  activeView: DesignView,
  move: (to: string) => void,
  t: (k: string) => string = (k) => k,
): { id: string; label: string; links: RailLink[] }[] {
  return [
    {
      id: 'design',
      label: '',
      links: [
        {
          id: 'new-canvas',
          label: t('New Canvas'),
          active: activeView === 'canvas',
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
        {
          id: 'hanzo-studio',
          label: t('Hanzo Studio'),
          active: false,
          icon: <Sparkles size={16} aria-hidden />,
          onPress: () => move(studio('')),
        },
      ],
    },
  ]
}
