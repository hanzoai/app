'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Check, Code2, Copy, Eye, FileCode, MessageSquare, Save, X } from 'lucide-react'
import { Button, Text, XStack, YStack } from '@hanzo/ui'
import { A2UISurface, compileA2UIToJSX, parseA2UI, type A2UIActionEvent } from '@hanzo/ui/a2ui'
import { useI18n } from '@hanzo/i18n/react'
import { readLocalFile, writeLocalFile } from './lib/local-fs'

const A2UI_FILE_RE = /\.a2ui\.jsonl?$/i

type A2UISplitView = 'none' | 'preview' | 'tsx'

export interface EditorProps {
  filePath: string
  fileName?: string
  onClose: () => void
  onAskInChat?: (filePath: string, fileName: string) => void
}

export function Editor({ filePath, fileName, onClose, onAskInChat }: EditorProps) {
  const { t } = useI18n()
  const name = fileName || filePath.split(/[/\\]/).pop() || 'Untitled'

  const [content, setContent] = useState<string>('')
  const [initialContent, setInitialContent] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [a2uiView, setA2uiView] = useState<A2UISplitView>(() => (A2UI_FILE_RE.test(name) ? 'preview' : 'none'))
  const [lastA2UIEvent, setLastA2UIEvent] = useState<A2UIActionEvent | null>(null)
  const [copiedTsx, setCopiedTsx] = useState(false)

  const isDirty = content !== initialContent

  const parsedA2UI = useMemo(() => (content.trim() ? parseA2UI(content) : []), [content])
  const firstA2UISurface = useMemo(
    () => parsedA2UI.find((s) => Boolean(s.rootId && s.components[s.rootId])) ?? null,
    [parsedA2UI],
  )
  const isA2UI = A2UI_FILE_RE.test(name) || Boolean(firstA2UISurface)

  const compiledTsx = useMemo(() => {
    if (!firstA2UISurface) return '// Fix A2UI JSONL to generate @hanzo/ui TSX.\n'
    const baseName = name.replace(A2UI_FILE_RE, '') || firstA2UISurface.surfaceId
    return compileA2UIToJSX(firstA2UISurface, { componentName: baseName })
  }, [firstA2UISurface, name])

  const handleCopyTsx = useCallback(async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(compiledTsx)
      }
      setCopiedTsx(true)
      setTimeout(() => setCopiedTsx(false), 1800)
    } catch {
      setCopiedTsx(false)
    }
  }, [compiledTsx])

  useEffect(() => {
    let live = true
    setLoading(true)
    setError(null)
    setLastA2UIEvent(null)
    setA2uiView(A2UI_FILE_RE.test(name) ? 'preview' : 'none')
    readLocalFile(filePath)
      .then((text) => {
        if (!live) return
        setContent(text)
        setInitialContent(text)
        setLoading(false)
      })
      .catch((err) => {
        if (!live) return
        setError(err instanceof Error ? err.message : String(err))
        setLoading(false)
      })
    return () => {
      live = false
    }
  }, [filePath, name])

  const handleSave = useCallback(async () => {
    if (saving || !isDirty) return
    setSaving(true)
    setError(null)
    try {
      await writeLocalFile(filePath, content)
      setInitialContent(content)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }, [filePath, content, saving, isDirty])

  // Handle Ctrl+S / Cmd+S
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void handleSave()
      }
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleSave, onClose])

  const lineCount = content.split('\n').length

  return (
    <YStack
      position="absolute"
      t={0}
      r={0}
      b={0}
      l={0}
      z={30}
      bg="$background"
      overflow="hidden"
      data-slot="local-file-editor"
    >
      {/* Top Header Bar */}
      <XStack
        height={52}
        items="center"
        justify="space-between"
        px="$4"
        borderBottomWidth={1}
        borderColor="$borderColor"
        bg="$panel"
        shrink={0}
      >
        <XStack items="center" gap="$3" minW={0} flex={1}>
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={t('Back')}>
            <ArrowLeft size={16} />
          </Button>

          <FileCode size={18} color="var(--primary)" aria-hidden />

          <YStack minW={0} flex={1}>
            <XStack items="center" gap="$2">
              <Text fontSize="$3" fontWeight="600" color="$ink" numberOfLines={1}>
                {name}
              </Text>
              {isDirty ? (
                <Text fontSize="$1" color="var(--primary)" fontWeight="600">
                  ● {t('Modified')}
                </Text>
              ) : null}
            </XStack>
            <Text fontSize="$1" color="$soft" numberOfLines={1}>
              {filePath}
            </Text>
          </YStack>
        </XStack>

        <XStack items="center" gap="$2">
          {error ? (
            <Text fontSize="$1" color="var(--destructive)" numberOfLines={1} maxW={240}>
              {error}
            </Text>
          ) : null}

          {isA2UI ? (
            <XStack items="center" gap="$1" data-slot="editor-a2ui-toggles">
              <Button
                variant={a2uiView === 'preview' ? 'secondary' : 'ghost'}
                size="sm"
                data-slot="editor-a2ui-preview-toggle"
                aria-pressed={a2uiView === 'preview'}
                onClick={() => setA2uiView((v) => (v === 'preview' ? 'none' : 'preview'))}
              >
                <Eye size={14} aria-hidden />
                {t('Split Preview')}
              </Button>
              <Button
                variant={a2uiView === 'tsx' ? 'secondary' : 'ghost'}
                size="sm"
                data-slot="editor-a2ui-tsx-toggle"
                aria-pressed={a2uiView === 'tsx'}
                onClick={() => setA2uiView((v) => (v === 'tsx' ? 'none' : 'tsx'))}
              >
                <Code2 size={14} aria-hidden />
                {t('TSX')}
              </Button>
            </XStack>
          ) : null}

          {onAskInChat ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onAskInChat(filePath, name)}
              aria-label={t('Ask in Chat')}
            >
              <MessageSquare size={14} />
              {t('Ask in Chat')}
            </Button>
          ) : null}

          <Button
            variant={isDirty ? 'default' : 'secondary'}
            size="sm"
            onClick={() => void handleSave()}
            disabled={saving || !isDirty}
            aria-label={t('Save')}
          >
            {saved ? <Check size={14} /> : <Save size={14} />}
            {saved ? t('Saved') : saving ? t('Saving…') : t('Save (⌘S)')}
          </Button>

          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={t('Close')}>
            <X size={16} />
          </Button>
        </XStack>
      </XStack>

      {/* Main Editor Body */}
      {loading ? (
        <YStack flex={1} items="center" justify="center" gap="$3">
          <Text fontSize="$3" color="$soft">
            {t('Loading file…')}
          </Text>
        </YStack>
      ) : error && !content ? (
        <YStack flex={1} items="center" justify="center" p="$6" gap="$3">
          <Text fontSize="$4" color="var(--destructive)" fontWeight="600">
            {t('Failed to open file')}
          </Text>
          <Text fontSize="$2" color="$soft" text="center" maxW={480}>
            {error}
          </Text>
          <Button variant="outline" size="sm" onClick={onClose} mt="$3">
            {t('Go back')}
          </Button>
        </YStack>
      ) : (
        <XStack flex={1} minH={0} overflow="hidden">
          {/* Line Numbers Gutter */}
          <YStack
            width={48}
            py="$3"
            px="$2"
            bg="$panel"
            borderRightWidth={1}
            borderColor="$borderColor"
            overflow="hidden"
            // The numbers are not part of the file, so a selection never takes them.
            $platform-web={{ userSelect: 'none' }}
            items="flex-end"
          >
            {Array.from({ length: Math.min(lineCount, 5000) }).map((_, i) => (
              <Text
                key={i}
                fontSize={12}
                lineHeight={20}
                fontFamily="$mono"
                color="$faint"
              >
                {i + 1}
              </Text>
            ))}
          </YStack>

          {/* The file, in the face and on the line its numbers are set in. */}
          <Text
            data-slot="editor-textarea"
            render={
              <textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                autoCorrect="off"
              />
            }
            flex={1}
            height="100%"
            bg="transparent"
            color="var(--foreground)"
            fontFamily="$mono"
            fontSize="$2"
            lineHeight={20}
            py={12}
            px={16}
            borderWidth={0}
            outlineStyle="none"
            whiteSpace="pre"
            $platform-web={{ resize: 'none', overflowWrap: 'normal', overflowX: 'auto', overflowY: 'auto' }}
          />

          {/* Live A2UI split pane (rendered interactive surface or compiled @hanzo/ui TSX) */}
          {isA2UI && a2uiView !== 'none' ? (
            <YStack
              data-slot="editor-a2ui-pane"
              flex={1}
              minW={0}
              minH={0}
              borderLeftWidth={1}
              borderColor="$borderColor"
              bg="$panel"
              overflowY="auto"
              overflowX="hidden"
              p="$4"
              gap="$3"
            >
              {a2uiView === 'preview' ? (
                <>
                  <XStack items="center" justify="space-between" gap="$2">
                    <Text fontSize="$2" fontWeight="600" color="$ink">
                      {t('Live A2UI Preview')}
                    </Text>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => setA2uiView('tsx')}
                    >
                      <Code2 size={13} aria-hidden />
                      {t('View TSX')}
                    </Button>
                  </XStack>
                  {firstA2UISurface ? (
                    <A2UISurface
                      payload={parsedA2UI}
                      onAction={(event) => setLastA2UIEvent(event)}
                    />
                  ) : (
                    <YStack
                      p="$3"
                      rounded="$3"
                      borderWidth={1}
                      borderColor="$borderColor"
                      bg="$background"
                    >
                      <Text fontSize="$2" color="$soft">
                        {t('Waiting for a valid A2UI 1.0 createSurface envelope…')}
                      </Text>
                    </YStack>
                  )}
                  {lastA2UIEvent ? (
                    <YStack
                      data-slot="editor-a2ui-last-action"
                      p="$3"
                      rounded="$3"
                      borderWidth={1}
                      borderColor="$borderColor"
                      bg="$background"
                      gap="$1"
                    >
                      <Text fontSize="$1" fontWeight="600" color="$ink">
                        {t('Last action')}: {lastA2UIEvent.name}
                      </Text>
                      <Text fontSize="$1" fontFamily="$mono" color="$soft" whiteSpace="pre-wrap">
                        {JSON.stringify(lastA2UIEvent.context, null, 2)}
                      </Text>
                    </YStack>
                  ) : null}
                </>
              ) : (
                <>
                  <XStack items="center" justify="space-between" gap="$2">
                    <Text fontSize="$2" fontWeight="600" color="$ink">
                      {t('Compiled @hanzo/ui TSX')}
                    </Text>
                    <Button
                      variant="outline"
                      size="xs"
                      data-slot="editor-a2ui-copy-tsx"
                      onClick={() => void handleCopyTsx()}
                    >
                      {copiedTsx ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
                      {copiedTsx ? t('Copied') : t('Copy TSX')}
                    </Button>
                  </XStack>
                  <Text
                    render="pre"
                    data-slot="editor-a2ui-tsx-code"
                    m={0}
                    p="$3"
                    rounded="$3"
                    borderWidth={1}
                    borderColor="$borderColor"
                    bg="$background"
                    color="var(--foreground)"
                    fontFamily="$mono"
                    fontSize={12}
                    lineHeight={18}
                    whiteSpace="pre"
                    overflowX="auto"
                  >
                    {compiledTsx}
                  </Text>
                </>
              )}
            </YStack>
          ) : null}
        </XStack>
      )}
    </YStack>
  )
}
