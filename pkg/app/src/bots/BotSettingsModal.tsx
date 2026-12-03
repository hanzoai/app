'use client'

import { useEffect, useState } from 'react'
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
  Text,
  XStack,
  YStack,
} from '@hanzo/ui'
import { X } from 'lucide-react'

export type BotThemeMode = 'dark' | 'light' | 'system'
export type BotThemePreset = 'zen' | 'clay' | 'zen-light'
export type BotGridCols = 'auto' | '2' | '3' | '4'
export type BotChatWidth = 'compact' | 'comfortable' | 'wide'

export interface BotLookPrefs {
  mode: BotThemeMode
  preset: BotThemePreset
  gridCols: BotGridCols
  chatWidth: BotChatWidth
  inspectorOpen: boolean
  contrast: number
  defaultModel: string
}

const PREFS_KEY = 'hanzo.bot.look.v1'

export const DEFAULT_BOT_LOOK_PREFS: BotLookPrefs = {
  mode: 'system',
  preset: 'zen',
  gridCols: 'auto',
  chatWidth: 'comfortable',
  inspectorOpen: true,
  contrast: 100,
  defaultModel: 'enso',
}

export function readBotLookPrefs(): BotLookPrefs {
  if (typeof window === 'undefined') return DEFAULT_BOT_LOOK_PREFS
  try {
    const raw = window.localStorage.getItem(PREFS_KEY)
    if (!raw) return DEFAULT_BOT_LOOK_PREFS
    const parsed = JSON.parse(raw) as Partial<BotLookPrefs>
    return { ...DEFAULT_BOT_LOOK_PREFS, ...parsed }
  } catch {
    return DEFAULT_BOT_LOOK_PREFS
  }
}

export function writeBotLookPrefs(next: BotLookPrefs): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(next))
    document.documentElement.style.setProperty('--hz-bot-contrast', `${next.contrast}%`)
    document.documentElement.dataset.botPreset = next.preset
  } catch {
    // ignore storage quota errors
  }
}

type SettingsSectionId =
  | 'general'
  | 'appearance'
  | 'chat'
  | 'voice'
  | 'keybindings'
  | 'models'
  | 'usage'
  | 'schedules'
  | 'computer'
  | 'devices'
  | 'memory'
  | 'channels'
  | 'mcp'
  | 'approvals'
  | 'updates'
  | 'about'

const SETTINGS_NAV: ReadonlyArray<{ id: SettingsSectionId; label: string; group: string }> = [
  { id: 'general', label: 'General', group: 'Preferences' },
  { id: 'appearance', label: 'Appearance', group: 'Preferences' },
  { id: 'chat', label: 'Chat', group: 'Preferences' },
  { id: 'voice', label: 'Voice', group: 'Preferences' },
  { id: 'keybindings', label: 'Keybindings', group: 'Preferences' },
  { id: 'models', label: 'Models & Providers', group: 'Agents & Workforce' },
  { id: 'usage', label: 'Usage & Plans', group: 'Agents & Workforce' },
  { id: 'schedules', label: 'Scheduled tasks', group: 'Agents & Workforce' },
  { id: 'computer', label: 'Computer & Browser', group: 'Agents & Workforce' },
  { id: 'devices', label: 'Devices', group: 'Agents & Workforce' },
  { id: 'memory', label: 'Memory', group: 'Agents & Workforce' },
  { id: 'channels', label: 'Messaging & Channels', group: 'Connections' },
  { id: 'mcp', label: 'MCP & Secrets', group: 'Connections' },
  { id: 'approvals', label: 'Approvals', group: 'System' },
  { id: 'updates', label: 'Updates', group: 'System' },
  { id: 'about', label: 'About', group: 'System' },
]

const THEME_PRESETS: ReadonlyArray<{ id: BotThemePreset; name: string; detail: string }> = [
  { id: 'zen', name: 'Zen', detail: 'Monochrome dark' },
  { id: 'clay', name: 'Clay', detail: 'Warm slate dark' },
  { id: 'zen-light', name: 'Zen Light', detail: 'Paper daylight' },
]

const MODEL_OPTIONS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'enso', label: 'enso (Auto Router)' },
  { id: 'enso-pro', label: 'enso-pro' },
  { id: 'enso-max', label: 'enso-max' },
  { id: 'zen4', label: 'zen4 (Agentic Coding)' },
  { id: 'kai-1.2', label: 'kai-1.2 (Decisions)' },
]

export function BotUnifiedSettingsModal({
  open,
  onClose,
  prefs,
  onChangePrefs,
}: {
  open: boolean
  onClose: () => void
  prefs: BotLookPrefs
  onChangePrefs: (next: BotLookPrefs) => void
}) {
  const [active, setActive] = useState<SettingsSectionId>('appearance')
  const [search, setSearch] = useState('')

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const groups = ['Preferences', 'Agents & Workforce', 'Connections', 'System'] as const
  const q = search.trim().toLowerCase()
  const filtered = q
    ? SETTINGS_NAV.filter((i) => `${i.label} ${i.group}`.toLowerCase().includes(q))
    : SETTINGS_NAV

  const patch = (partial: Partial<BotLookPrefs>) => {
    const next = { ...prefs, ...partial }
    onChangePrefs(next)
    writeBotLookPrefs(next)
  }

  return (
    <Dialog open={open} onOpenChange={(next: boolean) => { if (!next) onClose() }}>
      <DialogContent data-slot="bot-settings-modal" maxW={920} p="$0" overflow="hidden">
        <XStack height={620} maxH="86dvh" width="100%">
          <YStack
            width={232}
            shrink={0}
            borderRightWidth={1}
            borderColor="$borderColor"
            bg="$panel"
            p="$3"
            gap="$2.5"
            overflowY="auto"
            overflowX="hidden"
          >
            <Input
              size="sm"
              value={search}
              onChangeText={setSearch}
              placeholder="Search settings"
              aria-label="Search settings"
            />
            <YStack gap="$3">
              {groups.map((group) => {
                const items = filtered.filter((i) => i.group === group)
                if (!items.length) return null
                return (
                  <YStack key={group} gap="$0.5">
                    <Text fontSize="$1" fontWeight="600" color="$soft" px="$2" pb="$1">
                      {group}
                    </Text>
                    {items.map((item) => {
                      const isAct = item.id === active
                      return (
                        <Button
                          key={item.id}
                          size="sm"
                          variant={isAct ? 'default' : 'ghost'}
                          justify="flex-start"
                          onClick={() => setActive(item.id)}
                        >
                          {item.label}
                        </Button>
                      )
                    })}
                  </YStack>
                )
              })}
            </YStack>
          </YStack>

          <YStack flex={1} minW={0}>
            <DialogHeader>
              <XStack items="center" justify="space-between" px="$4" py="$3" borderBottomWidth={1} borderColor="$borderColor">
                <DialogTitle>{SETTINGS_NAV.find((s) => s.id === active)?.label ?? 'Settings'}</DialogTitle>
                <Button size="sm" variant="ghost" aria-label="Close settings" onClick={onClose}>
                  <X size={15} aria-hidden />
                </Button>
              </XStack>
            </DialogHeader>

            <YStack flex={1} overflowY="auto" overflowX="hidden" p="$4" gap="$4">
              {active === 'appearance' ? (
                <>
                  <YStack gap="$2.5">
                    <Text fontSize="$3" fontWeight="600" color="$ink">
                      Colors &amp; themes
                    </Text>
                    <XStack gap="$2" flexWrap="wrap">
                      {(['dark', 'light', 'system'] as const).map((m) => (
                        <Button
                          key={m}
                          size="sm"
                          variant={prefs.mode === m ? 'primary' : 'outline'}
                          onClick={() => patch({ mode: m })}
                        >
                          {m.charAt(0).toUpperCase() + m.slice(1)}
                        </Button>
                      ))}
                    </XStack>
                    <XStack gap="$2" flexWrap="wrap">
                      {THEME_PRESETS.map((p) => (
                        <Button
                          key={p.id}
                          size="sm"
                          variant={prefs.preset === p.id ? 'primary' : 'outline'}
                          onClick={() => patch({ preset: p.id })}
                        >
                          {`${p.name} · ${p.detail}`}
                        </Button>
                      ))}
                    </XStack>
                  </YStack>

                  <YStack gap="$2.5">
                    <Text fontSize="$3" fontWeight="600" color="$ink">
                      Layout
                    </Text>
                    <YStack rounded="$3" borderWidth={1} borderColor="$borderColor" bg="$panel" overflow="hidden">
                      <XStack p="$3" items="center" justify="space-between" gap="$3" flexWrap="wrap" borderBottomWidth={1} borderColor="$borderColor">
                        <YStack gap="$0.5">
                          <Text fontSize="$3" fontWeight="500" color="$ink">
                            Pinned avatar grid columns
                          </Text>
                          <Text fontSize="$2" color="$soft">
                            Choose how many persona avatars fit per row in the sidebar.
                          </Text>
                        </YStack>
                        <XStack gap="$1.5">
                          {(['auto', '2', '3', '4'] as const).map((c) => (
                            <Button
                              key={c}
                              size="sm"
                              variant={prefs.gridCols === c ? 'primary' : 'outline'}
                              onClick={() => patch({ gridCols: c })}
                            >
                              {c === 'auto' ? 'Auto' : `${c} col`}
                            </Button>
                          ))}
                        </XStack>
                      </XStack>

                      <XStack p="$3" items="center" justify="space-between" gap="$3" flexWrap="wrap" borderBottomWidth={1} borderColor="$borderColor">
                        <YStack gap="$0.5">
                          <Text fontSize="$3" fontWeight="500" color="$ink">
                            Chat width
                          </Text>
                          <Text fontSize="$2" color="$soft">
                            Set how wide message bubbles and the composer grow on large screens.
                          </Text>
                        </YStack>
                        <XStack gap="$1.5">
                          {(['compact', 'comfortable', 'wide'] as const).map((w) => (
                            <Button
                              key={w}
                              size="sm"
                              variant={prefs.chatWidth === w ? 'primary' : 'outline'}
                              onClick={() => patch({ chatWidth: w })}
                            >
                              {w.charAt(0).toUpperCase() + w.slice(1)}
                            </Button>
                          ))}
                        </XStack>
                      </XStack>

                      <XStack p="$3" items="center" justify="space-between" gap="$3" flexWrap="wrap">
                        <YStack gap="$0.5">
                          <Text fontSize="$3" fontWeight="500" color="$ink">
                            Right inspector panel
                          </Text>
                          <Text fontSize="$2" color="$soft">
                            Show or collapse the bot Activity, Library &amp; Settings inspector.
                          </Text>
                        </YStack>
                        <XStack gap="$1.5">
                          <Button
                            size="sm"
                            variant={prefs.inspectorOpen ? 'primary' : 'outline'}
                            onClick={() => patch({ inspectorOpen: true })}
                          >
                            Open by default
                          </Button>
                          <Button
                            size="sm"
                            variant={!prefs.inspectorOpen ? 'primary' : 'outline'}
                            onClick={() => patch({ inspectorOpen: false })}
                          >
                            Collapsed
                          </Button>
                        </XStack>
                      </XStack>
                    </YStack>
                  </YStack>

                  <YStack gap="$2">
                    <Text fontSize="$3" fontWeight="600" color="$ink">
                      Interface contrast
                    </Text>
                    <XStack p="$3" rounded="$3" borderWidth={1} borderColor="$borderColor" bg="$panel" items="center" justify="space-between" gap="$3">
                      <Text fontSize="$2" color="$soft">
                        Adjust contrast across workspace chrome.
                      </Text>
                      <XStack items="center" gap="$1.5">
                        {([90, 100, 110] as const).map((level) => (
                          <Button
                            key={level}
                            size="sm"
                            variant={prefs.contrast === level ? 'primary' : 'outline'}
                            onClick={() => patch({ contrast: level })}
                          >
                            {`${level}%`}
                          </Button>
                        ))}
                      </XStack>
                    </XStack>
                  </YStack>
                </>
              ) : active === 'models' ? (
                <YStack gap="$3">
                  <YStack p="$4" rounded="$3" borderWidth={1} borderColor="$borderColor" bg="$panel" gap="$2.5">
                    <Text fontSize="$3" fontWeight="600" color="$ink">
                      Default Orchestration Model
                    </Text>
                    <Text fontSize="$2" color="$soft">
                      Enso routes open reasoning to Zen, bounded decisions to Kai, and deterministic rules to Policy.
                    </Text>
                    <XStack gap="$1.5" flexWrap="wrap">
                      {MODEL_OPTIONS.map((m) => (
                        <Button
                          key={m.id}
                          size="sm"
                          variant={prefs.defaultModel === m.id ? 'primary' : 'outline'}
                          onClick={() => patch({ defaultModel: m.id })}
                        >
                          {m.label}
                        </Button>
                      ))}
                    </XStack>
                  </YStack>
                  <YStack p="$4" rounded="$3" borderWidth={1} borderColor="$borderColor" bg="$panel" gap="$1.5">
                    <Text fontSize="$3" fontWeight="600" color="$ink">
                      Unified Backend Runtime
                    </Text>
                    <Text fontSize="$2" color="$soft" fontFamily="$mono">
                      Cloud: https://api.hanzo.ai/v1 · Local Engine: http://127.0.0.1:1234 · Local Daemon: http://127.0.0.1:3690
                    </Text>
                  </YStack>
                </YStack>
              ) : (
                <YStack p="$4" rounded="$3" borderWidth={1} borderColor="$borderColor" bg="$panel" gap="$2">
                  <Text fontSize="$4" fontWeight="600" color="$ink">
                    {SETTINGS_NAV.find((s) => s.id === active)?.label}
                  </Text>
                  <Text fontSize="$2" color="$soft">
                    Unified Hanzo Dev &amp; Bot settings sync across Web, Desktop, Mobile, and your local hanzod (127.0.0.1:3690) daemon.
                  </Text>
                </YStack>
              )}
            </YStack>
          </YStack>
        </XStack>
      </DialogContent>
    </Dialog>
  )
}
