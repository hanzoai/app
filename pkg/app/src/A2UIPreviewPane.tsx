'use client'

import { useCallback, useEffect, useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { Bookmark, Check, Pencil, Sparkles, Trash2, X } from 'lucide-react'
import { Button, Input, Text, XStack, YStack } from '@hanzo/ui'
import { A2UIWorkbench, type A2UIActionEvent } from '@hanzo/ui/a2ui'
import type { SavedA2UIComponent } from './lib/a2uiLibrary'

export interface ActiveA2UI {
  payload: string
  title: string
  savedId?: string
  /** Monotonic nonce so reopening or loading another surface resets workbench state cleanly. */
  version: number
}

export interface A2UIPreviewPaneProps {
  active: ActiveA2UI | null
  saved: readonly SavedA2UIComponent[]
  onAction?: (event: A2UIActionEvent) => void
  onSelectSaved: (item: SavedA2UIComponent) => void
  onSave: (info: { id?: string; name?: string; payload: string }) => SavedA2UIComponent | void
  onRename: (id: string, name: string) => void
  onDelete: (id: string) => void
  onChangePayload?: (payload: string) => void
}

const EDGE = 'var(--pane-edge, var(--border))'
const SURFACE = 'var(--side-fill, var(--card))'

/**
 * Interactive A2UI 1.0 workbench tab inside Chat's Preview panel.
 *
 * Lets the person live-preview, run (actions route back into Chat), edit JSONL,
 * inspect & copy compiled `@hanzo/ui` TSX, and save/load/rename/delete reusable
 * workspace components on demand.
 */
export function A2UIPreviewPane({
  active,
  saved,
  onAction,
  onSelectSaved,
  onSave,
  onRename,
  onDelete,
  onChangePayload,
}: A2UIPreviewPaneProps) {
  const { t } = useI18n()
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [justSaved, setJustSaved] = useState(false)

  useEffect(() => {
    setRenamingId(null)
    setRenameDraft('')
    setJustSaved(false)
  }, [active?.version, active?.savedId])

  const handleWorkbenchSave = useCallback(
    (payload: string) => {
      onSave({
        id: active?.savedId,
        name: active?.title,
        payload,
      })
      setJustSaved(true)
      setTimeout(() => setJustSaved(false), 1800)
    },
    [active?.savedId, active?.title, onSave],
  )

  const commitRename = useCallback(
    (id: string) => {
      const next = renameDraft.trim()
      if (next) onRename(id, next)
      setRenamingId(null)
      setRenameDraft('')
    },
    [onRename, renameDraft],
  )

  const activeSaved = active?.savedId ? saved.find((c) => c.id === active.savedId) ?? null : null

  return (
    <YStack data-slot="a2ui-preview-pane" gap="$3" width="100%" minW={0}>
      {active ? (
        <YStack gap="$2.5" width="100%" minW={0}>
          <XStack
            items="center"
            justify="space-between"
            gap="$2"
            flexWrap="wrap"
            px="$2.5"
            py="$2"
            rounded="$3"
            borderWidth={1}
            borderColor={EDGE}
            bg={SURFACE}
          >
            <XStack items="center" gap="$2" flex={1} minW={0}>
              <Sparkles size={14} color="var(--muted-foreground)" aria-hidden />
              {activeSaved && renamingId === activeSaved.id ? (
                <XStack items="center" gap="$1.5" flex={1} minW={0}>
                  <Input
                    data-slot="a2ui-rename-input"
                    value={renameDraft}
                    onChangeText={setRenameDraft}
                    aria-label={t('Component name')}
                    flex={1}
                    minW={100}
                    size="sm"
                    onKeyDown={(e: { key?: string; preventDefault?: () => void }) => {
                      if (e.key === 'Enter') {
                        e.preventDefault?.()
                        commitRename(activeSaved.id)
                      } else if (e.key === 'Escape') {
                        e.preventDefault?.()
                        setRenamingId(null)
                        setRenameDraft('')
                      }
                    }}
                  />
                  <Button
                    size="xs"
                    variant="outline"
                    aria-label={t('Confirm rename')}
                    onClick={() => commitRename(activeSaved.id)}
                  >
                    <Check size={12} aria-hidden />
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    aria-label={t('Cancel rename')}
                    onClick={() => {
                      setRenamingId(null)
                      setRenameDraft('')
                    }}
                  >
                    <X size={12} aria-hidden />
                  </Button>
                </XStack>
              ) : (
                <YStack flex={1} minW={0}>
                  <Text fontSize="$2" fontWeight="600" color="$ink" numberOfLines={1}>
                    {active.title}
                  </Text>
                  <Text fontSize="$1" color="$soft" numberOfLines={1}>
                    {activeSaved ? t('Saved in workspace library') : t('Generated interactive surface')}
                  </Text>
                </YStack>
              )}
            </XStack>

            <XStack items="center" gap="$1">
              {justSaved ? (
                <Text fontSize="$1" color="$soft" px="$1.5">
                  {t('Saved')}
                </Text>
              ) : null}
              {activeSaved && renamingId !== activeSaved.id ? (
                <>
                  <Button
                    size="xs"
                    variant="ghost"
                    data-slot="a2ui-rename-button"
                    aria-label={t('Rename component')}
                    onClick={() => {
                      setRenamingId(activeSaved.id)
                      setRenameDraft(activeSaved.name)
                    }}
                  >
                    <Pencil size={12} aria-hidden />
                    {t('Rename')}
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    data-slot="a2ui-delete-button"
                    aria-label={t('Delete saved component')}
                    onClick={() => onDelete(activeSaved.id)}
                  >
                    <Trash2 size={12} aria-hidden />
                  </Button>
                </>
              ) : null}
            </XStack>
          </XStack>

          <A2UIWorkbench
            key={active.version}
            initialPayload={active.payload}
            title={active.title}
            onAction={onAction}
            onSave={handleWorkbenchSave}
            onChange={onChangePayload}
          />
        </YStack>
      ) : (
        <YStack
          data-slot="a2ui-preview-empty"
          p="$4"
          rounded="$3"
          borderWidth={1}
          borderColor={EDGE}
          bg={SURFACE}
          gap="$1.5"
        >
          <XStack items="center" gap="$2">
            <Sparkles size={15} color="var(--muted-foreground)" aria-hidden />
            <Text fontSize="$3" fontWeight="600" color="$ink">
              {t('Interactive UI Workbench')}
            </Text>
          </XStack>
          <Text fontSize="$2" color="$soft">
            {t(
              'Inspect, live-edit, save, run, and export @hanzo/ui TSX for any A2UI surface generated in Chat or Research.',
            )}
          </Text>
        </YStack>
      )}

      {saved.length > 0 ? (
        <YStack
          data-slot="a2ui-library-strip"
          p="$3"
          rounded="$3"
          borderWidth={1}
          borderColor={EDGE}
          bg={SURFACE}
          gap="$2"
        >
          <XStack items="center" justify="space-between" gap="$2">
            <XStack items="center" gap="$1.5">
              <Bookmark size={13} color="var(--muted-foreground)" aria-hidden />
              <Text fontSize="$2" fontWeight="600" color="$ink">
                {t('Saved Components')}
              </Text>
            </XStack>
            <Text fontSize="$1" color="$soft">
              {saved.length}
            </Text>
          </XStack>

          <YStack gap="$1">
            {saved.map((item) => {
              const selected = active?.savedId === item.id
              return (
                <XStack
                  key={item.id}
                  data-slot="a2ui-library-item"
                  items="center"
                  justify="space-between"
                  gap="$2"
                  px="$2"
                  py="$1.5"
                  rounded="$2"
                  borderWidth={1}
                  borderColor={selected ? 'var(--border-strong, var(--border))' : 'transparent'}
                  bg={selected ? '$raised' : 'transparent'}
                  hoverStyle={{ bg: '$hover' }}
                >
                  <XStack
                    render={<button type="button" />}
                    flex={1}
                    minW={0}
                    items="center"
                    gap="$2"
                    bg="transparent"
                    borderWidth={0}
                    p={0}
                    cursor="pointer"
                    onClick={() => onSelectSaved(item)}
                  >
                    <YStack flex={1} minW={0}>
                      <Text fontSize="$2" fontWeight={selected ? '600' : '500'} color="$ink" numberOfLines={1} text="start">
                        {item.name}
                      </Text>
                      <Text fontSize="$1" color="$soft" numberOfLines={1} text="start">
                        {item.surfaceId}
                      </Text>
                    </YStack>
                  </XStack>
                  <Button
                    size="xs"
                    variant="ghost"
                    aria-label={t('Delete {name}', { name: item.name })}
                    onClick={() => onDelete(item.id)}
                  >
                    <Trash2 size={12} aria-hidden />
                  </Button>
                </XStack>
              )
            })}
          </YStack>
        </YStack>
      ) : null}
    </YStack>
  )
}
