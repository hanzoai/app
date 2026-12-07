'use client'

// WHAT A MESSAGE LOOKS LIKE. `lib/prose.ts` reads a turn's markdown into
// tokens and this sets each one in a gui element, so the type, the gaps, the
// code panel and the table are props on the element that draws them. Nothing
// reaches in by tag, so nothing can collide with another sheet's `.prose`.
//
// No markup is made from the text: every leaf is a string React escapes, a
// link carries only the href `destination` allows, and an image is its alt.

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Bookmark, Check, Copy, Download, FileText, GitBranch, MoreHorizontal, Quote, Share2, SlidersHorizontal } from 'lucide-react'
import { Anchor, Text, View, XStack, YStack } from '@hanzo/gui'
import { useI18n } from '@hanzo/i18n/react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  toast,
} from '@hanzo/ui'
import {
  A2UISurface,
  compileA2UIToJSX,
  extractA2UIBlocks,
  parseA2UI,
  type A2UIActionEvent,
} from '@hanzo/ui/a2ui'
import { Code } from '@hanzo/ui/chat'
import { inferA2UITitle } from './lib/a2uiLibrary'
import { destination, read, type Token, type Tokens } from './lib/prose'
import { exportMarkdownFile, stripMarkdown } from './lib/turnActions'

const INK = 'var(--foreground)'
const QUIET = 'var(--text-secondary, var(--muted-foreground))'
const EDGE = 'var(--pane-edge, var(--border))'
const GROUND = 'var(--surface-card-emphasis, var(--secondary))'
type Tone = typeof INK | typeof QUIET

/**
 * The reading type, px: a 16px body on a 24px line, and a heading's size and
 * line by depth, as the reference conversation sets them — the body a reader
 * reads at arm's length, not a sidebar's 14.
 */
const BODY = 16
const LINE = 24
const RUNG = [28, 24, 20, 17, 16, 16] as const
const LEAD = [36, 32, 28, 24, 24, 24] as const
type Rung = number

/** The character references a model writes, as the characters they name. An
 *  HTML renderer let the browser decode `&amp;`; a string React sets is shown
 *  exactly as written. */
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const decode = (s: string): string =>
  s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]+));/gi, (all, hex, dec, name) => {
    if (hex || dec) {
      const n = hex ? parseInt(hex, 16) : Number(dec)
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all
    }
    return NAMED[name.toLowerCase()] ?? all
  })

const WRAP = { overflowWrap: 'anywhere', wordBreak: 'break-word' } as const

/** One run of inline tokens, in `tone`, at the block's `rung`. */
function inline(tokens: Token[] | undefined, tone: Tone, rung: Rung = BODY): ReactNode[] {
  return (tokens ?? []).map((t, i) => {
    switch (t.type) {
      case 'strong':
        return (
          <Text key={i} render="strong" color={tone} fontWeight="600">
            {inline(t.tokens, tone, rung)}
          </Text>
        )
      case 'em':
        return (
          <Text key={i} render="em" color={tone} fontStyle="italic">
            {inline(t.tokens, tone, rung)}
          </Text>
        )
      case 'del':
        return (
          <Text key={i} render="del" color={tone} textDecorationLine="line-through" opacity={0.7}>
            {inline(t.tokens, tone, rung)}
          </Text>
        )
      case 'codespan':
        return (
          <Text
            key={i}
            render="code"
            color={tone}
            fontFamily="$mono"
            fontSize={Math.round(rung * 0.875)}
            px="$1"
            rounded={4}
            bg={GROUND}
            $platform-web={WRAP}
          >
            {decode(t.text)}
          </Text>
        )
      case 'br':
        return <br key={i} />
      case 'link': {
        const to = destination(t.href)
        if (!to) return inline(t.tokens, tone, rung)
        // AWAY IS A NEW TAB, HOME IS NOT. Someone else's page opened from a
        // message never gets a handle on this one and never inherits the
        // referrer; a link back into this app is a link.
        return (
          <Anchor
            key={i}
            href={to.href}
            {...(to.away ? { target: '_blank', rel: 'noopener noreferrer nofollow' } : {})}
            {...(t.title ? { title: t.title } : {})}
            fontSize={rung}
            color={INK}
            textDecorationLine="none"
            hoverStyle={{ textDecorationLine: 'none' }}
            $platform-web={WRAP}
          >
            {inline(t.tokens, INK, rung)}
          </Anchor>
        )
      }
      // An image is a fetch to wherever the message says, which is a reader's
      // address leaking to whoever wrote it. The alt text is the message.
      case 'image':
        return decode(t.text)
      // Raw HTML in a message is text somebody typed, shown as what it is.
      case 'html':
        return t.text
      case 'text':
        return 'tokens' in t && t.tokens ? inline(t.tokens, tone, rung) : decode(t.text)
      default:
        return 'text' in t ? decode(String(t.text)) : null
    }
  })
}

/** Display math block delimited by `$$ ... $$` on its own paragraph, contained in a horizontal scroller. */
function displayMathText(tokens: Token[] | undefined): string | null {
  if (!tokens || tokens.length !== 1) return null
  const only = tokens[0]
  if (!only || only.type !== 'text' || !('text' in only)) return null
  const raw = String(only.text).trim()
  if (raw.length > 4 && raw.startsWith('$$') && raw.endsWith('$$')) {
    const inner = raw.slice(2, -2).trim()
    return inner || null
  }
  return null
}

/** Running text: a paragraph, or a list item's own words. */
function Line({ tokens, tone }: { tokens: Token[] | undefined; tone: Tone }) {
  const math = displayMathText(tokens)
  if (math) {
    return (
      <View
        data-slot="prose-math"
        width="100%"
        maxW="100%"
        minW={0}
        overflowX="auto"
        px="$3"
        py="$2"
        rounded="$3"
        bg={GROUND}
        borderWidth={1}
        borderColor={EDGE}
      >
        <Text fontFamily="$mono" fontSize={14} lineHeight={22} color={tone} whiteSpace="pre">
          {math}
        </Text>
      </View>
    )
  }
  return (
    <Text render="p" color={tone} fontSize={BODY} lineHeight={LINE} maxW="100%" minW={0} $platform-web={WRAP}>
      {inline(tokens, tone)}
    </Text>
  )
}

interface A2UIRenderOptions {
  onAction?: (event: A2UIActionEvent) => void
  onInspect?: (info: { payload: string; title: string }) => void
  onSave?: (info: { payload: string; title: string }) => void
  readOnly?: boolean
}

const A2UI_LANGS = new Set(['a2ui', 'json+a2ui', 'application/json+a2ui'])

function isA2UILang(lang: string | undefined): boolean {
  if (!lang) return false
  const normalized = lang.trim().toLowerCase().split(/\s+/)[0] ?? ''
  return A2UI_LANGS.has(normalized)
}

/** Matches a line that unambiguously begins a raw Google A2UI envelope JSON object. */
const RAW_A2UI_ENVELOPE_RE =
  /^\s*\{[^\n]*"(?:createSurface|updateComponents|updateDataModel|deleteSurface|surfaceUpdate|dataModelUpdate|beginRendering)"\s*:/m

/**
 * Renders a Google A2UI 1.0 surface inline inside a message, paired with a
 * restrained action bar to inspect/live-edit in Preview, copy compiled
 * `@hanzo/ui` TSX, or save to the workspace component library.
 * While streaming the opening tokens (before a root component has parsed),
 * shows a calm, token-styled placeholder without throwing or flickering.
 */
function A2UIBlock({
  code,
  onAction,
  onInspect,
  onSave,
  readOnly,
}: {
  code: string
  onAction?: (event: A2UIActionEvent) => void
  onInspect?: (info: { payload: string; title: string }) => void
  onSave?: (info: { payload: string; title: string }) => void
  readOnly?: boolean
}) {
  const surfaces = useMemo(() => parseA2UI(code), [code])
  const firstSurface = useMemo(
    () => surfaces.find((s) => Boolean(s.rootId && s.components[s.rootId])) ?? null,
    [surfaces],
  )
  const title = useMemo(() => inferA2UITitle(code), [code])
  const [copiedTsx, setCopiedTsx] = useState(false)
  const [savedNotice, setSavedNotice] = useState(false)

  const handleCopyTsx = useCallback(async () => {
    if (!firstSurface) return
    const tsx = compileA2UIToJSX(firstSurface, { componentName: title })
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(tsx)
      }
      setCopiedTsx(true)
      setTimeout(() => setCopiedTsx(false), 1800)
    } catch {
      setCopiedTsx(false)
    }
  }, [firstSurface, title])

  const handleSave = useCallback(() => {
    if (!onSave) return
    onSave({ payload: code, title })
    setSavedNotice(true)
    setTimeout(() => setSavedNotice(false), 1800)
  }, [code, onSave, title])

  if (!firstSurface) {
    return (
      <YStack
        data-slot="prose-a2ui-loading"
        role="status"
        aria-live="polite"
        width="100%"
        maxW="100%"
        minW={0}
        px="$3"
        py="$2.5"
        rounded="$3"
        bg={GROUND}
        borderWidth={1}
        borderColor={EDGE}
        gap="$1"
      >
        <Text fontSize={13} lineHeight={18} color={QUIET}>
          Preparing interactive surface…
        </Text>
      </YStack>
    )
  }

  return (
    <YStack data-slot="prose-a2ui" width="100%" maxW="100%" minW={0} gap="$1.5">
      <A2UISurface payload={code} onAction={onAction} readOnly={readOnly} />
      <XStack
        data-slot="prose-a2ui-actions"
        items="center"
        justify="flex-end"
        gap="$1"
        flexWrap="wrap"
        pt="$0.5"
      >
        {!readOnly && onInspect ? (
          <XStack
            render={<button type="button" />}
            data-slot="prose-a2ui-inspect"
            onClick={() => onInspect({ payload: code, title })}
            items="center"
            gap="$1"
            px="$2"
            py="$1"
            rounded="$2"
            borderWidth={0}
            bg="transparent"
            cursor="pointer"
            hoverStyle={{ bg: '$hover' }}
          >
            <SlidersHorizontal size={12} color={QUIET} aria-hidden />
            <Text fontSize={12} lineHeight={16} color={QUIET}>
              Inspect &amp; Edit
            </Text>
          </XStack>
        ) : null}
        <XStack
          render={<button type="button" />}
          data-slot="prose-a2ui-copy-tsx"
          onClick={() => void handleCopyTsx()}
          items="center"
          gap="$1"
          px="$2"
          py="$1"
          rounded="$2"
          borderWidth={0}
          bg="transparent"
          cursor="pointer"
          hoverStyle={{ bg: '$hover' }}
        >
          {copiedTsx ? (
            <Check size={12} color={INK} aria-hidden />
          ) : (
            <Copy size={12} color={QUIET} aria-hidden />
          )}
          <Text fontSize={12} lineHeight={16} color={copiedTsx ? INK : QUIET}>
            {copiedTsx ? 'Copied TSX' : 'Copy @hanzo/ui TSX'}
          </Text>
        </XStack>
        {!readOnly && onSave ? (
          <XStack
            render={<button type="button" />}
            data-slot="prose-a2ui-save"
            onClick={handleSave}
            items="center"
            gap="$1"
            px="$2"
            py="$1"
            rounded="$2"
            borderWidth={0}
            bg="transparent"
            cursor="pointer"
            hoverStyle={{ bg: '$hover' }}
          >
            {savedNotice ? (
              <Check size={12} color={INK} aria-hidden />
            ) : (
              <Bookmark size={12} color={QUIET} aria-hidden />
            )}
            <Text fontSize={12} lineHeight={16} color={savedNotice ? INK : QUIET}>
              {savedNotice ? 'Saved' : 'Save'}
            </Text>
          </XStack>
        ) : null}
      </XStack>
    </YStack>
  )
}

function List({ list, tone, a2ui }: { list: Tokens.List; tone: Tone; a2ui?: A2UIRenderOptions }) {
  const start = typeof list.start === 'number' ? list.start : 1
  return (
    <YStack render={list.ordered ? 'ol' : 'ul'} m={0} p={0} gap="$1" width="100%" maxW="100%" minW={0}>
      {list.items.map((item, i) => (
        <XStack key={i} render="li" gap="$1" minW={0} maxW="100%">
          <Text aria-hidden color={tone} fontSize={BODY} lineHeight={LINE} minW={16} shrink={0} text="right">
            {item.task ? (item.checked ? '☑' : '☐') : list.ordered ? `${start + i}.` : '•'}
          </Text>
          <YStack flex={1} minW={0} maxW="100%" gap="$1">
            {blocks(item.tokens, tone, a2ui)}
          </YStack>
        </XStack>
      ))}
    </YStack>
  )
}

/** A table is a grid: one track per column, as wide as what the column holds,
 *  in a box that scrolls sideways rather than widening the message. Cells
 *  share an edge by drawing their right and bottom ones; the first row adds
 *  the top and the first column the left. */
function Table({ table, tone }: { table: Tokens.Table; tone: Tone }) {
  const align = (c: number) => table.align[c] ?? 'left'
  return (
    <View data-slot="prose-table-scroll" width="100%" maxW="100%" minW={0} overflowX="auto">
      <View role="table" display="grid" gridTemplateColumns={`repeat(${table.header.length}, max-content)`} self="flex-start">
        {[table.header, ...table.rows].map((row, r) => (
          <View key={r} role="row" display="contents">
            {row.map((cell, c) => (
              <Text
                key={c}
                role={r ? 'cell' : 'columnheader'}
                color={tone}
                fontSize={14}
                lineHeight={20}
                fontWeight={r ? '400' : '600'}
                text={align(c)}
                px="$2"
                py="$1"
                bg={r ? undefined : GROUND}
                borderColor={EDGE}
                borderStyle="solid"
                borderRightWidth={1}
                borderBottomWidth={1}
                borderTopWidth={r ? 0 : 1}
                borderLeftWidth={c ? 0 : 1}
              >
                {inline(cell.tokens, tone, 14)}
              </Text>
            ))}
          </View>
        ))}
      </View>
    </View>
  )
}

export interface ProseBlockActions {
  /** Quotes the hovered text or code block into the chat composer. */
  onQuote?: (blockText: string) => void
  /** Branches/forks the conversation from this turn. */
  onBranch?: (blockText: string) => void
  /** Shares or copies a shareable snippet for this block. */
  onShare?: (blockText: string) => void
}

function tokenRawText(t: Token): string {
  if ('raw' in t && typeof t.raw === 'string' && t.raw.trim()) return t.raw.trim()
  if ('text' in t && typeof t.text === 'string' && t.text.trim()) return t.text.trim()
  return ''
}

const BLOCK_BTN = {
  display: 'flex' as const,
  items: 'center' as const,
  justify: 'center' as const,
  width: 24,
  height: 24,
  rounded: '$2' as const,
  borderWidth: 0,
  bg: 'transparent' as const,
  cursor: 'pointer' as const,
  hoverStyle: { bg: '$hover' as const },
  focusVisibleStyle: { outlineWidth: 2, outlineStyle: 'solid' as const, outlineColor: 'var(--ring)' as const },
}

/** Shared quick-action buttons + More options menu for a prose block or code block. */
function BlockActionControls({
  raw,
  actions,
  includeCopy = true,
  slotName,
  floating = false,
}: {
  raw: string
  actions: ProseBlockActions
  includeCopy?: boolean
  slotName: 'prose-block-actions' | 'code-block-extra-actions'
  floating?: boolean
}) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => {
    if (!copied) return
    const id = window.setTimeout(() => setCopied(false), 1400)
    return () => window.clearTimeout(id)
  }, [copied])

  if (!raw.trim()) return null

  const copyText = (content: string, label: string) => {
    void navigator.clipboard?.writeText(content).then(
      () => {
        setCopied(true)
        toast.success(label)
      },
      () => toast.error(t('Could not copy')),
    )
  }

  return (
    <XStack
      data-slot={slotName}
      data-open={menuOpen || copied ? 'true' : undefined}
      items="center"
      gap={2}
      {...(floating
        ? {
            position: 'absolute' as const,
            t: -4,
            insetInlineEnd: 0,
            z: 5,
            px: 3,
            py: 2,
            rounded: '$2' as const,
            bg: 'var(--popover, var(--background))',
            borderWidth: 1,
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-sm)',
          }
        : {})}
    >
      {includeCopy ? (
        <XStack
          render={<button type="button" title={copied ? t('Copied') : t('Copy block')} />}
          data-slot="prose-block-copy"
          aria-label={copied ? t('Copied') : t('Copy block')}
          onClick={() => copyText(raw, t('Copied to clipboard'))}
          {...BLOCK_BTN}
        >
          {copied ? (
            <Check size={12.5} color="var(--state-success)" aria-hidden />
          ) : (
            <Copy size={12.5} color={QUIET} aria-hidden />
          )}
        </XStack>
      ) : null}
      {actions.onQuote ? (
        <XStack
          render={<button type="button" title={t('Quote in reply')} />}
          data-slot="prose-block-quote"
          aria-label={t('Quote in reply')}
          onClick={() => actions.onQuote?.(raw)}
          {...BLOCK_BTN}
        >
          <Quote size={12.5} color={QUIET} aria-hidden />
        </XStack>
      ) : null}
      {actions.onBranch ? (
        <XStack
          render={<button type="button" title={t('Branch chat from here')} />}
          data-slot="prose-block-branch"
          aria-label={t('Branch chat from here')}
          onClick={() => actions.onBranch?.(raw)}
          {...BLOCK_BTN}
        >
          <GitBranch size={12.5} color={QUIET} aria-hidden />
        </XStack>
      ) : null}
      {actions.onShare ? (
        <XStack
          render={<button type="button" title={t('Share block')} />}
          data-slot="prose-block-share"
          aria-label={t('Share block')}
          onClick={() => actions.onShare?.(raw)}
          {...BLOCK_BTN}
        >
          <Share2 size={12.5} color={QUIET} aria-hidden />
        </XStack>
      ) : null}
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <XStack
            render={<button type="button" title={t('More options')} />}
            data-slot="prose-block-more"
            aria-label={t('More block options')}
            {...BLOCK_BTN}
          >
            <MoreHorizontal size={13} color={QUIET} aria-hidden />
          </XStack>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" minW={196} data-slot="prose-block-menu">
          <DropdownMenuItem onSelect={() => copyText(raw, t('Copied Markdown'))}>
            <XStack items="center" gap="$2">
              <Copy size={13} color={QUIET} aria-hidden />
              <Text fontSize="$2" color="$ink">{t('Copy as Markdown')}</Text>
            </XStack>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => copyText(stripMarkdown(raw), t('Copied plain text'))}>
            <XStack items="center" gap="$2">
              <FileText size={13} color={QUIET} aria-hidden />
              <Text fontSize="$2" color="$ink">{t('Copy plain text')}</Text>
            </XStack>
          </DropdownMenuItem>
          {actions.onQuote ? (
            <DropdownMenuItem onSelect={() => actions.onQuote?.(raw)}>
              <XStack items="center" gap="$2">
                <Quote size={13} color={QUIET} aria-hidden />
                <Text fontSize="$2" color="$ink">{t('Quote in reply')}</Text>
              </XStack>
            </DropdownMenuItem>
          ) : null}
          {actions.onBranch || actions.onShare ? <DropdownMenuSeparator /> : null}
          {actions.onBranch ? (
            <DropdownMenuItem onSelect={() => actions.onBranch?.(raw)}>
              <XStack items="center" gap="$2">
                <GitBranch size={13} color={QUIET} aria-hidden />
                <Text fontSize="$2" color="$ink">{t('Branch chat from here')}</Text>
              </XStack>
            </DropdownMenuItem>
          ) : null}
          {actions.onShare ? (
            <DropdownMenuItem onSelect={() => actions.onShare?.(raw)}>
              <XStack items="center" gap="$2">
                <Share2 size={13} color={QUIET} aria-hidden />
                <Text fontSize="$2" color="$ink">{t('Share snippet')}</Text>
              </XStack>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => {
              if (exportMarkdownFile(raw, 'snippet.md')) {
                toast.success(t('Exported Markdown'))
              }
            }}
          >
            <XStack items="center" gap="$2">
              <Download size={13} color={QUIET} aria-hidden />
              <Text fontSize="$2" color="$ink">{t('Export block')}</Text>
            </XStack>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </XStack>
  )
}

function ProseBlock({
  raw,
  actions,
  children,
}: {
  raw: string
  actions?: ProseBlockActions
  children: ReactNode
}) {
  if (!actions || !raw.trim()) return <>{children}</>
  return (
    <YStack data-slot="prose-block" position="relative" width="100%" maxW="100%" minW={0}>
      {children}
      <BlockActionControls raw={raw} actions={actions} slotName="prose-block-actions" floating />
    </YStack>
  )
}

/** A run of block tokens. A tight list item's words arrive as a `text` block. */
function blocks(
  tokens: Token[] | undefined,
  tone: Tone,
  a2ui?: A2UIRenderOptions,
  blockActions?: ProseBlockActions,
): ReactNode[] {
  return (tokens ?? []).map((t, i) => {
    const raw = blockActions ? tokenRawText(t) : ''
    switch (t.type) {
      case 'paragraph': {
        const rawStr = typeof t.raw === 'string' ? t.raw : ''
        if (rawStr && RAW_A2UI_ENVELOPE_RE.test(rawStr)) {
          const segments = extractA2UIBlocks(rawStr)
          const hasSurface = segments.some(
            (seg) =>
              seg.type === 'a2ui' &&
              seg.surfaces.some((s) => Boolean(s.rootId && s.components[s.rootId])),
          )
          if (hasSurface) {
            return (
              <YStack key={i} gap="$2" width="100%" maxW="100%" minW={0}>
                {segments.map((seg, j) =>
                  seg.type === 'a2ui' ? (
                    <A2UIBlock
                      key={j}
                      code={seg.raw}
                      onAction={a2ui?.onAction}
                      onInspect={a2ui?.onInspect}
                      onSave={a2ui?.onSave}
                      readOnly={a2ui?.readOnly}
                    />
                  ) : (
                    <YStack key={j} gap="$2" width="100%" maxW="100%" minW={0}>
                      {blocks(read(seg.content), tone, a2ui)}
                    </YStack>
                  ),
                )}
              </YStack>
            )
          }
        }
        return (
          <ProseBlock key={i} raw={raw} actions={blockActions}>
            <Line tokens={t.tokens} tone={tone} />
          </ProseBlock>
        )
      }
      case 'text':
        return <Line key={i} tokens={'tokens' in t && t.tokens ? t.tokens : [t]} tone={tone} />
      case 'heading':
        return (
          <Text
            key={i}
            render={`h${t.depth}` as 'h1'}
            m={0}
            mt={t.depth < 3 ? 8 : 4}
            color={tone}
            fontSize={RUNG[t.depth - 1]}
            lineHeight={LEAD[t.depth - 1]}
            fontWeight="600"
            maxW="100%"
            minW={0}
            $platform-web={WRAP}
          >
            {inline(t.tokens, tone, RUNG[t.depth - 1])}
          </Text>
        )
      case 'list':
        return (
          <ProseBlock key={i} raw={raw} actions={blockActions}>
            <List list={t as Tokens.List} tone={tone} a2ui={a2ui} />
          </ProseBlock>
        )
      case 'table':
        return (
          <ProseBlock key={i} raw={raw} actions={blockActions}>
            <Table table={t as Tokens.Table} tone={tone} />
          </ProseBlock>
        )
      // A fenced block is @hanzo/ui's `Code`, except Google A2UI 1.0 fences
      // (`a2ui`, `json+a2ui`, `application/json+a2ui`), which render natively as
      // interactive surfaces inline inside the message.
      case 'code': {
        const lang = (t as Tokens.Code).lang
        if (isA2UILang(lang)) {
          return (
            <A2UIBlock
              key={i}
              code={t.text}
              onAction={a2ui?.onAction}
              onInspect={a2ui?.onInspect}
              onSave={a2ui?.onSave}
              readOnly={a2ui?.readOnly}
            />
          )
        }
        const fenced = lang ? `\`\`\`${lang}\n${t.text}\n\`\`\`` : `\`\`\`\n${t.text}\n\`\`\``
        return (
          <YStack key={i} data-slot="prose-code-scroll" width="100%" maxW="100%" minW={0} overflow="hidden">
            <Code
              language={lang || 'text'}
              value={t.text}
              rounded={12}
              borderColor={EDGE}
              bg="var(--side-fill, var(--card))"
              actions={
                blockActions ? (
                  <BlockActionControls
                    raw={fenced}
                    actions={blockActions}
                    includeCopy={false}
                    slotName="code-block-extra-actions"
                  />
                ) : undefined
              }
            >
              {t.text}
            </Code>
          </YStack>
        )
      }
      case 'blockquote':
        return (
          <ProseBlock key={i} raw={raw} actions={blockActions}>
            <YStack render="blockquote" m={0} pl="$3" gap="$2" width="100%" maxW="100%" minW={0} borderWidth={0} borderLeftWidth={2} borderStyle="solid" borderColor={EDGE}>
              {blocks(t.tokens, QUIET, a2ui)}
            </YStack>
          </ProseBlock>
        )
      case 'hr':
        return <View key={i} render="hr" m={0} height={0} borderWidth={0} borderTopWidth={1} borderStyle="solid" borderColor={EDGE} />
      case 'html':
        return <Line key={i} tokens={[t]} tone={tone} />
      default:
        return null
    }
  })
}

export interface ProseProps {
  text: string
  /** Dispatched when a user invokes an interactive Google A2UI 1.0 surface action. */
  onA2UIAction?: (event: A2UIActionEvent) => void
  /** Opens an inline A2UI surface inside the Preview workbench for review & live editing. */
  onInspectA2UI?: (info: { payload: string; title: string }) => void
  /** Saves an inline A2UI surface to the workspace component library. */
  onSaveA2UI?: (info: { payload: string; title: string }) => void
  /** Render embedded A2UI surfaces in read-only mode (e.g. shared transcripts or streaming turns). */
  a2uiReadOnly?: boolean
  /** Optional per-block hover actions (Copy, Quote, Branch, Share, More options) for assistant responses. */
  blockActions?: ProseBlockActions
}

/** One message's markdown, drawn. Empty in, nothing out — a streaming turn
 *  asks on every token and the first is nothing. */
export function Prose({ text, onA2UIAction, onInspectA2UI, onSaveA2UI, a2uiReadOnly, blockActions }: ProseProps) {
  if (!text) return null
  const a2ui: A2UIRenderOptions = {
    onAction: onA2UIAction,
    onInspect: onInspectA2UI,
    onSave: onSaveA2UI,
    readOnly: a2uiReadOnly,
  }
  return (
    <YStack data-slot="prose" gap="$2" width="100%" maxW="100%" minW={0}>
      {blocks(read(text), INK, a2ui, blockActions)}
    </YStack>
  )
}
