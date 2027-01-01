'use client'

// What Chat puts in the one side panel (@hanzo/build `Panel`, the panel Dev's
// runs use): Artifacts, what the conversation made, and Sources, what went into
// it and what it looked up. Pressing either opens it as a page tab — an
// answer's `index.html` rendered from its own bytes, a picture, a workspace
// file — beside the two.
//
// OUTPUTS AND SOURCES ARE DERIVED FROM THE TURNS, never from a second list kept
// in step with them: the conversation is the record, so a fenced block in an
// answer IS an output (@hanzo/build `artifacts`), and an image in a question, a
// file it carried, or a block in it that names a file IS a source. The one
// thing listed that is not yet a turn is what is held for the next message
// (`hold` in `pane.ts`), which a send spends into one.
//
// The panel's tabs, their order and the open one are kept per conversation by
// @hanzo/build (`useDeck`, scope `chat:<channel>`); the frame owns the column
// it stands in (`Side` in `Shell.tsx`).

import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { Bookmark, FileCode, Globe, Image as ImageMark, Paperclip, Plug, Plus, Sparkles } from 'lucide-react'
import {
  Box,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Text,
  XStack,
  YStack,
} from '@hanzo/ui'
import { useAi, type ChatMessage } from '@hanzo/ai/react'
import { artifacts, name as titleOf, PAGE, type Deck, type Entry, type Section, type Tabs } from '@hanzo/dev/builder'
import {
  emptySavedA2UISnapshot,
  inferA2UITitle,
  listSavedA2UI,
  subscribeA2UILibrary,
  type SavedA2UIComponent,
} from './lib/a2uiLibrary'
import { said as told } from './lib/attach'
import { download, fileOf, type Api } from './lib/files'
import { live, org, scope } from './lib/session'
import { api } from './lib/api'
import { list } from './lib/list'
import { localOf, take, type Held } from './pane'
import { useProviders, useSkills } from './tools'
import { activate, startDevice } from './connect'
import type { Say } from '@hanzo/i18n'

/** Panel kind id for the interactive A2UI 1.0 workbench tab in Preview. */
export const A2UI_KIND = 'a2ui'
export const A2UI_MIME = 'application/json+a2ui'

const A2UI_BLOCK_NAME_RE = /^(?:(?:a2ui|json\+a2ui|application\/json\+a2ui)\s+block|.*\.a2ui\.jsonl?)$/i

/** Whether a fenced block name from `@hanzo/dev/builder#artifacts` represents an A2UI 1.0 surface. */
export function isA2UIBlockName(name: string): boolean {
  return A2UI_BLOCK_NAME_RE.test(name.trim())
}

/** A conversation's panel before anyone has arranged it. */
export const SEED: Tabs = { tabs: [], at: null }

/**
 * One thing the conversation carries.
 *
 * `href` is where it can be opened and `body` the text of something that was
 * never a file — a fenced block exists only in the transcript until somebody
 * looks at it, and then it is rendered from these bytes.
 */
export interface Mark {
  id: string
  name: string
  kind: 'image' | 'code' | 'file' | 'a2ui'
  href?: string
  body?: string
  /** The type a browser should take it as, so it renders rather than downloads. */
  mime?: string
  /** A workspace file's id: it opens through a signed address minted when it is looked at. */
  file?: string
}

/** The text of a turn, whichever shape the wire used. */
const words = (m: ChatMessage): string =>
  typeof m.content === 'string'
    ? m.content
    : Array.isArray(m.content)
      ? m.content.map((p) => (p.type === 'text' ? p.text : '')).join('\n')
      : ''

/** Every image a turn carries, as addresses. */
const pictures = (m: ChatMessage): string[] =>
  Array.isArray(m.content)
    ? m.content.flatMap((p) => (p.type === 'image_url' && p.image_url?.url ? [p.image_url.url] : []))
    : []

/** What the assistant made: A2UI interactive surfaces, fenced blocks, and pictures, in the order they were said. */
function outputs(said: readonly ChatMessage[], t: Say): Mark[] {
  const out: Mark[] = []
  said.forEach((m, turn) => {
    if (m.role !== 'assistant') return
    artifacts(words(m)).forEach((a, n) => {
      if (isA2UIBlockName(a.name)) {
        out.push({
          id: `oa${turn}.${n}`,
          name: inferA2UITitle(a.body, t('Interactive UI')),
          kind: 'a2ui',
          body: a.body,
          mime: A2UI_MIME,
        })
        return
      }
      out.push({ id: `o${turn}.${n}`, name: a.name, kind: 'code', body: a.body, mime: a.mime })
    })
    pictures(m).forEach((href, i) => out.push({ id: `oi${turn}.${i}`, name: t('Generated image'), kind: 'image', href }))
  })
  return out
}

/** Extracts first-class A2UI interactive component artifacts from assistant turns. */
export function extractA2UIOutputs(said: readonly ChatMessage[]): Mark[] {
  return outputs(said, ((s: string) => s) as Say).filter((m) => m.kind === 'a2ui')
}

/**
 * What went into this conversation: pictures asked about, files a turn carried,
 * files sent fenced under their names (`compose` in `lib/attach`), and files
 * held for the next message.
 */
function sources(said: ChatMessage[], held: Held[], t: Say): Mark[] {
  const out: Mark[] = []
  said.forEach((m, turn) => {
    if (m.role !== 'user') return
    pictures(m).forEach((href, i) => out.push({ id: `s${turn}.${i}`, name: t('Attached image'), kind: 'image', href }))
    const read = told(words(m))
    for (const f of read.carried?.attached ?? []) {
      out.push({ id: `sw${turn}.${f.id}`, name: f.name, kind: f.type.startsWith('image/') ? 'image' : 'file', file: f.id, mime: f.type })
    }
    // A block sent under a file's name; a block that names only a language is not a source.
    artifacts(read.text).forEach((a, n) => {
      if (a.name.includes('.')) out.push({ id: `sf${turn}.${n}`, name: a.name, kind: 'file', body: a.body, mime: a.mime })
    })
  })
  for (const h of held) {
    out.push({ id: h.id, name: h.name, kind: h.type.startsWith('image/') ? 'image' : 'file', href: h.href || undefined, file: h.file?.id, mime: h.type })
  }
  return out
}

/** Distinguishes live web lookups from connected workspace/MCP tool integrations. */
export type SourceOrigin = 'web' | 'connected'

const WEB_TOOLS = /^(?:web[-_]?search|search|crawl|fetch|browse|open[-_]?url|read[-_]?url)$/i

export function classifySourceOrigin(toolName: string): SourceOrigin {
  return WEB_TOOLS.test(toolName.trim()) ? 'web' : 'connected'
}

export interface CitedLink {
  id: string
  title: string
  url: string
  host: string
}

const MD_LINK_RE = /\[([^\]\n]{1,160})\]\((https?:\/\/[^\s)]+)\)/g

/** Extracts unique inline web citations `[title](https://...)` from assistant turns. */
export function extractCitations(said: readonly ChatMessage[]): CitedLink[] {
  const seen = new Set<string>()
  const out: CitedLink[] = []
  said.forEach((m, turn) => {
    if (m.role !== 'assistant') return
    const text = words(m)
    let match: RegExpExecArray | null
    MD_LINK_RE.lastIndex = 0
    while ((match = MD_LINK_RE.exec(text)) !== null) {
      const title = match[1]?.trim() ?? ''
      const url = match[2]?.trim() ?? ''
      if (!url || seen.has(url)) continue
      try {
        const parsed = new URL(url)
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue
        seen.add(url)
        out.push({
          id: `cite:${turn}:${out.length}`,
          title: title || parsed.hostname.replace(/^www\./, ''),
          url,
          host: parsed.hostname.replace(/^www\./, ''),
        })
      } catch {
        // Ignore malformed links
      }
    }
  })
  return out
}

/** What the conversation looked up: each call, what it asked, and what came back, keyed by the call. */
function lookups(said: ChatMessage[]) {
  const back = new Map<string, string>()
  for (const m of said) if (m.role === 'tool' && m.tool_call_id) back.set(m.tool_call_id, typeof m.content === 'string' ? m.content : '')
  return said
    .flatMap((m) => m.tool_calls ?? [])
    .map((call) => ({
      id: call.id,
      name: call.function.name,
      origin: classifySourceOrigin(call.function.name),
      asked: call.function.arguments,
      got: back.get(call.id) ?? null,
    }))
}

const GLYPH: Record<Mark['kind'], typeof ImageMark> = {
  image: ImageMark,
  code: FileCode,
  file: Paperclip,
  a2ui: Sparkles,
}

/**
 * Opens a mark as a page tab: a row under Artifacts or Sources, or a file a
 * message carries (Chat's chips).
 *
 * A block is rendered from its own bytes, which the tab keeps, so it is there
 * after a reload. A workspace file opens through a signed address minted now,
 * the bytes this document still holds first (`localOf`).
 */
export async function look(deck: Deck, m: Mark, api: Api): Promise<void> {
  if (m.body !== undefined) return deck.open({ kind: PAGE, title: m.name, body: m.body, type: m.mime })
  if (m.href) return deck.open({ kind: PAGE, title: m.name, url: m.href, type: m.mime })
  if (!m.file) return
  const near = localOf(m.file)
  if (near) return deck.open({ kind: PAGE, title: m.name, url: near, type: m.mime })
  try {
    const f = await fileOf(api, m.file)
    deck.open({ kind: PAGE, title: m.name, url: await download(api, f.bucket, f.key), type: m.mime })
  } catch {
    // A file forgotten or a store unreachable opens nothing; the row stays.
  }
}

/**
 * A menu row's words.
 *
 * gui RENDERS NO BARE STRING. Every view is a react-native-web `View`, which
 * refuses a raw text child — `DropdownMenuItem` wraps one for you and
 * `DropdownMenuSubTrigger` does not — so every row is wrapped once here.
 */
const Word = ({ children }: { children: ReactNode }) => (
  <Text fontSize="$2" color="$ink" numberOfLines={1}>
    {children}
  </Text>
)

/** A menu row that is a statement rather than a control, wrapped for the same reason. */
const Note = ({ children }: { children: ReactNode }) => (
  <DropdownMenuLabel>
    <Text fontSize="$2" color="$soft">
      {children}
    </Text>
  </DropdownMenuLabel>
)

/**
 * The `+` on Sources: everything a reader can bring into this conversation.
 *
 * EVERY ROW DOES SOMETHING. Files come off the reader's own disk. Skills are
 * `GET /v1/tools/skills` and toggling one is `PUT /v1/tools/activation`, the
 * one write path that turns skills, plugins and connectors into callable tools.
 * Services are `GET /v1/provider/connection/catalog`, connected by the
 * device flow their cards declare. One panel, not flyouts: it hangs off the
 * right edge of the window, where a submenu has no space to open.
 */
function Add({ at }: { at: string }) {
  const { t } = useI18n()
  const ai = useAi()
  return (
    <DropdownMenu placement="bottom-end" maxHeight={420}>
      <DropdownMenuTrigger asChild>
        <Box render="button" aria-label={t('Add to this conversation')} p="$1" rounded="$2" hoverStyle={{ bg: '$hover' }}>
          <Plus size={16} aria-hidden />
        </Box>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" maxW="calc(100vw - 24px)">
        <DropdownMenuItem onClick={() => take(at, { api: ai, org: org() })}>
          <Word>{t('Attach files')}</Word>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <Skills />
        <DropdownMenuSeparator />
        <Services />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * What this org's agents can reach for, as checkbox rows: `menuitemcheckbox`
 * with `aria-checked`, so the state is read as well as seen.
 */
function Skills() {
  const { t } = useI18n()
  const { rows, trouble } = useSkills()
  const [busy, setBusy] = useState<string | null>(null)
  const [on, setOn] = useState<Set<string> | null>(null)

  if (trouble) return <Note>{trouble}</Note>
  if (rows === null) return <Note>{t('Reading skills.')}</Note>
  if (rows.length === 0) return <Note>{t('No skills on this account yet.')}</Note>

  // The server's set once it has answered, and the list's own flag until then.
  const isOn = (n: string, was: boolean) => (on ? on.has(n) : was)

  return (
    <>
      <Note>{t('Skills')}</Note>
      {rows.map((s) => {
        const lit = isOn(s.name, s.activated)
        return (
          <DropdownMenuCheckboxItem
            key={s.name}
            checked={lit}
            // Held open: switching two skills on is one errand.
            onSelect={(e?: Event) => e?.preventDefault()}
            onCheckedChange={() => {
              setBusy(s.name)
              // The answer is the whole set, so a refusal or another tab's change shows.
              void activate(s.name, !lit)
                .then((enabled) => setOn(new Set(enabled)))
                .catch(() => {})
                .finally(() => setBusy(null))
            }}
          >
            <Word>{busy === s.name ? `${s.name}…` : s.name}</Word>
          </DropdownMenuCheckboxItem>
        )
      })}
    </>
  )
}

/** What this account could connect, narrowed to the device flow, the one intake this menu can finish. */
function Services() {
  const { t } = useI18n()
  const { rows, trouble } = useProviders()
  const [step, setStep] = useState<string | null>(null)

  if (trouble) return <Note>{trouble}</Note>
  if (rows === null) return <Note>{t('Reading.')}</Note>

  const can = rows.filter((p) => p.methods.includes('device'))
  if (can.length === 0) return <Note>{t('Nothing to connect from here yet.')}</Note>

  return (
    <>
      <Note>{step ?? t('Connect')}</Note>
      {can.map((p) => (
        <DropdownMenuItem
          key={p.id}
          onSelect={(e?: Event) => e?.preventDefault()}
          onClick={() => {
            setStep(t('Starting {name}…', { name: p.name }))
            void startDevice(p.id)
              .then((begun) => {
                // The code is the reader's to type at the provider's page.
                setStep(t('Enter {code} at {site}', { code: begun.userCode, site: titleOf(begun.verifyUrl) }))
                window.open(begun.verifyUrl, '_blank', 'noopener,noreferrer')
              })
              .catch((e: unknown) => setStep(String((e as Error)?.message ?? t('Could not start'))))
          }}
        >
          <Word>{p.name}</Word>
        </DropdownMenuItem>
      ))}
    </>
  )
}

/**
 * The conversation's summary as sections (@hanzo/build `Summary`): what it
 * produced (Outputs, led by Create file or site, which starts a Dev run),
 * reusable Saved Components, and what went into it (Sources, with the `+`
 * that brings more). Each row opens in a tab beside the conversation.
 */
export function useSections({
  at,
  said,
  held,
  deck,
  onCreate,
  onInspectA2UI,
  savedComponents,
}: {
  at: string
  said: ChatMessage[]
  held: Held[]
  deck: Deck
  onCreate: () => void
  onInspectA2UI?: (info: { payload: string; title: string; savedId?: string }) => void
  savedComponents?: readonly SavedA2UIComponent[]
}): Section[] {
  const { t } = useI18n()
  const ai = useAi()
  const storedSaved = useSyncExternalStore(
    subscribeA2UILibrary,
    () => listSavedA2UI(),
    emptySavedA2UISnapshot,
  )
  const saved = savedComponents ?? storedSaved
  const made = useMemo(() => outputs(said, t), [said, t])
  const took = useMemo(() => sources(said, held, t), [said, held, t])
  const done = useMemo(() => lookups(said), [said])
  const cited = useMemo(() => extractCitations(said), [said])
  return useMemo(() => {
    const row = (m: Mark): Entry => {
      const Glyph = GLYPH[m.kind]
      if (m.kind === 'a2ui' && onInspectA2UI && m.body !== undefined) {
        return {
          id: m.id,
          title: m.name,
          detail: t('Interactive UI'),
          icon: <Glyph size={15} aria-hidden />,
          open: () => onInspectA2UI({ payload: m.body!, title: m.name }),
        }
      }
      return { id: m.id, title: m.name, icon: <Glyph size={15} aria-hidden />, open: () => void look(deck, m, ai) }
    }
    const asked = done.map((call) => {
      const isWeb = call.origin === 'web'
      const m: Mark = { id: call.id, name: call.name, kind: 'file', body: [call.asked, call.got ?? ''].filter(Boolean).join('\n\n'), mime: 'text/plain' }
      return {
        ...row(m),
        title: isWeb && /^(?:web[-_]?search|search)$/i.test(call.name) ? t('Web search') : call.name,
        icon: isWeb ? <Globe size={15} aria-hidden /> : <Plug size={15} aria-hidden />,
        detail: `${isWeb ? t('Web') : t('Connected')}${call.asked ? ` · ${call.asked}` : ''}`,
      }
    })
    const citedRows: Entry[] = cited.map((c) => ({
      id: c.id,
      title: c.title,
      icon: <Globe size={15} aria-hidden />,
      detail: `${t('Web')} · ${c.host}`,
      open: () => deck.open({ kind: PAGE, title: c.title, url: c.url }),
    }))
    const sourceRows = [...citedRows, ...asked, ...took.map(row)]
    const savedRows: Entry[] = onInspectA2UI
      ? saved.map((c) => ({
          id: `saved-a2ui:${c.id}`,
          title: c.name,
          detail: c.surfaceId,
          icon: <Bookmark size={15} aria-hidden />,
          open: () => onInspectA2UI({ payload: c.payload, title: c.name, savedId: c.id }),
        }))
      : []
    const out: Section[] = [
      {
        id: 'outputs',
        title: t('Outputs'),
        action: (
          <Box render={<button type="button" />} aria-label={t('Create a file or site')} onClick={onCreate} p="$1" rounded="$2" cursor="pointer" hoverStyle={{ bg: '$hover' }}>
            <Plus size={16} aria-hidden />
          </Box>
        ),
        lead: { title: t('Create a file or site'), run: onCreate },
        entries: made.map(row),
      },
    ]
    if (onInspectA2UI && savedRows.length > 0) {
      out.push({
        id: 'saved-components',
        title: t('Saved Components'),
        entries: savedRows,
      })
    }
    out.push({
      id: 'sources',
      title: t('Sources'),
      action: <Add at={at} />,
      lead: sourceRows.length ? undefined : { title: t('Attach files or connect apps'), run: () => take(at, { api: ai, org: org() }) },
      entries: sourceRows,
    })
    return out
  }, [at, made, took, done, cited, saved, deck, ai, onCreate, onInspectA2UI, t])
}

/**
 * Docked inner rounded Outputs / Sources card aligned at the top-right inside
 * the inner Chat pane (`main[data-slot="pane"]`).
 */
export function OutputsCard({
  sections,
  label,
  onOpen,
  onClose,
}: {
  sections: Section[]
  label: string
  onOpen?: () => void
  onClose?: () => void
}) {
  useEffect(() => {
    if (!onClose) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (document.querySelector('[data-slot="dropdown-menu-content"], [role="menu"]')) return
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <YStack
      data-slot="summary"
      role="complementary"
      aria-label={label}
      width={268}
      maxW="calc(100vw - 24px)"
      maxH="calc(100% - 24px)"
      shrink={0}
      self="flex-start"
      mt={12}
      marginInlineEnd={12}
      rounded={12}
      borderWidth={1}
      borderColor="var(--pane-edge, var(--border))"
      bg="var(--side-fill, var(--card))"
      overflowY="auto"
      overflowX="hidden"
    >
      {sections.map((s, i) => (
        <YStack
          key={s.id}
          px={12}
          py={10}
          gap={2}
          borderTopWidth={i ? 1 : 0}
          borderColor="var(--pane-edge, var(--border))"
        >
          <XStack items="center" justify="space-between" minH={26}>
            <Text fontSize="$2" fontWeight="600" color="$ink">
              {s.title}
            </Text>
            {s.action}
          </XStack>
          {s.lead ? (
            <XStack
              render={<button type="button" />}
              onClick={s.lead.run}
              items="center"
              minH={28}
              px={6}
              mx={-6}
              rounded="$2"
              borderWidth={0}
              bg="transparent"
              cursor="pointer"
              hoverStyle={{ bg: '$hover' }}
            >
              <Text fontSize="$2" color="var(--text-secondary, var(--muted-foreground))" numberOfLines={1}>
                {s.lead.title}
              </Text>
            </XStack>
          ) : null}
          {s.entries.map((e) => (
            <XStack
              key={e.id}
              render={<button type="button" />}
              onClick={
                e.open
                  ? () => {
                      onOpen?.()
                      e.open?.()
                    }
                  : undefined
              }
              items="center"
              gap="$2"
              minH={30}
              px={6}
              mx={-6}
              rounded="$2"
              cursor={e.open ? 'pointer' : undefined}
              hoverStyle={e.open ? { bg: '$hover' } : undefined}
            >
              {e.icon ? (
                <XStack width={16} justify="center" shrink={0} $platform-web={{ color: 'var(--text-secondary, var(--muted-foreground))' }}>
                  {e.icon}
                </XStack>
              ) : null}
              <YStack flex={1} minW={0} gap={1}>
                <Text fontSize="$2" fontWeight="500" color="$ink" numberOfLines={1} text="start">
                  {e.title}
                </Text>
                {e.detail ? (
                  <Text fontSize="$1" color="$soft" numberOfLines={1} text="start">
                    {e.detail}
                  </Text>
                ) : null}
              </YStack>
            </XStack>
          ))}
        </YStack>
      ))}
    </YStack>
  )
}

/**
 * The organization's sites, as an empty tab suggests them: `GET /v1/project`,
 * every row with a live address. Read once a conversation; nothing on a refusal.
 */
export function useSites(): { title: string; url: string }[] {
  const { t } = useI18n()
  const site = t('Site')
  const [rows, setRows] = useState<{ title: string; url: string }[]>([])
  useEffect(() => {
    // A visitor with no session has no organization and no sites, and the read answers 401.
    if (!live()) return
    const stop = new AbortController()
    fetch(`${api()}/v1/project`, { headers: scope(), signal: stop.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: unknown) => {
        if (stop.signal.aborted) return
        const all = list<{ name?: string; slug?: string; liveUrl?: string }>(Array.isArray(body) ? body : (body as { data?: unknown } | null)?.data)
        setRows(all.filter((p) => typeof p.liveUrl === 'string' && (p.liveUrl as string).startsWith('https://')).map((p) => ({ title: p.name || p.slug || site, url: p.liveUrl as string })))
      })
      .catch(() => {})
    return () => stop.abort()
  }, [site])
  return rows
}
