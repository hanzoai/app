/**
 * Helpers for message and per-block hover actions: plain-text extraction,
 * reply quoting, markdown export, shareable snippet formatting, and local bookmarks.
 */

const BOOKMARKS_KEY = 'hanzo.chat.bookmarks'

/** Converts markdown prose/code into clean readable plain text. */
export function stripMarkdown(markdown: string): string {
  if (!markdown) return ''
  return markdown
    // Remove fenced code block delimiters while keeping code contents.
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, '$1')
    // Convert images to alt text.
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    // Convert inline links to their visible label.
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    // Unwrap inline code spans.
    .replace(/`([^`]+)`/g, '$1')
    // Strip ATX heading markers.
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, '')
    // Strip blockquote markers.
    .replace(/^[ \t]*>[ \t]?/gm, '')
    // Strip horizontal rules.
    .replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, '')
    // Unwrap bold, italic, and strikethrough markers.
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/(^|[\s(])([*_])([^\s*_](?:.*?[^\s*_])?)\2(?=[\s).,!?;:]|$)/g, '$1$3')
    // Collapse excess blank lines.
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Formats text as a markdown blockquote ready to insert into the composer draft. */
export function formatQuote(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return ''
  const quoted = trimmed
    .split('\n')
    .map((line) => (line.trim() ? `> ${line}` : '>'))
    .join('\n')
  return `${quoted}\n\n`
}

/** Builds a clean shareable snippet for a turn or text block. */
export function buildShareSnippet(text: string, opts?: { title?: string; url?: string }): string {
  const body = text.trim()
  if (!body) return ''
  const parts: string[] = []
  if (opts?.title?.trim()) parts.push(opts.title.trim())
  parts.push(body)
  if (opts?.url?.trim()) parts.push(opts.url.trim())
  return parts.join('\n\n')
}

/** Triggers a client-side download of markdown/text content. */
export function exportMarkdownFile(content: string, filename = 'message.md'): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof Blob === 'undefined') {
    return false
  }
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
  const href = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = href
  link.download = filename
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(href)
  return true
}

type BookmarkRecord = Record<string, { at: number; preview: string }>

function readBookmarks(): BookmarkRecord {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(BOOKMARKS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return parsed as BookmarkRecord
  } catch {
    return {}
  }
}

function writeBookmarks(map: BookmarkRecord): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(map))
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

export function isBookmarked(id: string): boolean {
  if (!id) return false
  return Boolean(readBookmarks()[id])
}

export function toggleBookmark(id: string, preview = ''): boolean {
  if (!id) return false
  const map = readBookmarks()
  if (map[id]) {
    delete map[id]
    writeBookmarks(map)
    return false
  }
  map[id] = { at: Date.now(), preview: preview.slice(0, 160) }
  writeBookmarks(map)
  return true
}
