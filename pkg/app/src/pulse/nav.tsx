'use client'

import type { RailLink } from '@hanzo/ui/chat'
import {
  Activity,
  BookOpen,
  Bot,
  CalendarClock,
  Home,
  Inbox,
  LayoutGrid,
  ListChecks,
  Terminal,
} from 'lucide-react'
import { ACTIVITY, app, BETA, BRIEFING, HOME, INBOX, SCHEDULE, type Place } from '../lib/host'

/**
 * Canonical Home + Inbox (Pulse layer) sidebar navigation (hanzo-inc/app issue 650):
 * - Primary attention views: Home (`/`), Inbox (`/inbox`), Activity (`/activity`),
 *   Briefing (`/briefing`), Schedule (`/schedule`).
 * - Lower-level destinations (`Where is work happening?`): Sessions, Tasks, Agents, Apps.
 */
export function pulseNav(
  activeMode: Place['mode'],
  move: (to: string) => void,
  t: (k: string) => string = (k) => k,
): { id: string; label: string; links: RailLink[] }[] {
  return [
    {
      id: 'pulse-primary',
      label: '',
      links: [
        {
          id: 'home',
          label: t('Home'),
          active: activeMode === 'home',
          icon: <Home size={16} aria-hidden />,
          onPress: () => move(HOME),
        },
        {
          id: 'inbox',
          label: t('Inbox'),
          active: activeMode === 'inbox',
          icon: <Inbox size={16} aria-hidden />,
          onPress: () => move(INBOX),
        },
        {
          id: 'activity',
          label: t('Activity'),
          active: activeMode === 'activity',
          icon: <Activity size={16} aria-hidden />,
          onPress: () => move(ACTIVITY),
        },
        {
          id: 'briefing',
          label: t('Briefing'),
          active: activeMode === 'briefing',
          icon: <BookOpen size={16} aria-hidden />,
          onPress: () => move(BRIEFING),
        },
        {
          id: 'schedule',
          label: t('Schedule'),
          active: activeMode === 'schedule',
          icon: <CalendarClock size={16} aria-hidden />,
          onPress: () => move(SCHEDULE),
        },
      ],
    },
    {
      id: 'pulse-work',
      label: t('Where work happens'),
      links: [
        {
          id: 'sessions',
          label: t('Sessions'),
          active: false,
          icon: <Terminal size={16} aria-hidden />,
          onPress: () => move('/work'),
        },
        {
          id: 'tasks',
          label: t('Tasks'),
          active: false,
          icon: <ListChecks size={16} aria-hidden />,
          onPress: () => move('/board'),
        },
        {
          id: 'agents',
          label: t('Agents'),
          active: false,
          icon: <Bot size={16} aria-hidden />,
          onPress: () => move(app('-/customize/agents')),
        },
        {
          id: 'apps',
          label: t('Apps'),
          active: false,
          icon: <LayoutGrid size={16} aria-hidden />,
          onPress: () => move(BETA),
        },
      ],
    },
  ]
}
