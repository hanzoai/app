// @vitest-environment happy-dom
import { beforeEach, describe, expect, test } from 'vitest'
import { buildShareSnippet, formatQuote, isBookmarked, stripMarkdown, toggleBookmark } from './turnActions'
import { CHAT_COMPOSER_CSS, CHAT_COMPOSER_STYLE_ID, ensureChatComposerStyles } from '../chatLayout'

describe('turnActions helpers', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  test('stripMarkdown extracts clean plain text from formatted markdown', () => {
    const md = [
      '## Heading Title',
      '',
      'Use **bold**, _italic_, ~~old~~, and `const x = 1` with [Hanzo](https://hanzo.ai).',
      '',
      '> Quoted note',
      '',
      '```ts',
      'export const answer = 42',
      '```',
    ].join('\n')

    expect(stripMarkdown(md)).toBe(
      ['Heading Title', '', 'Use bold, italic, old, and const x = 1 with Hanzo.', '', 'Quoted note', '', 'export const answer = 42'].join('\n'),
    )
  })

  test('formatQuote prefixes every line as a markdown blockquote', () => {
    expect(formatQuote('First line\nSecond line')).toBe('> First line\n> Second line\n\n')
    expect(formatQuote('   ')).toBe('')
  })

  test('buildShareSnippet formats optional title and url cleanly', () => {
    expect(buildShareSnippet('Hello world', { title: 'My Chat', url: 'https://hanzo.app/chat/123' })).toBe(
      'My Chat\n\nHello world\n\nhttps://hanzo.app/chat/123',
    )
    expect(buildShareSnippet('Hello world')).toBe('Hello world')
  })

  test('toggleBookmark persists and clears bookmarks in localStorage', () => {
    expect(isBookmarked('turn-1')).toBe(false)
    expect(toggleBookmark('turn-1', 'Answer summary')).toBe(true)
    expect(isBookmarked('turn-1')).toBe(true)
    expect(toggleBookmark('turn-1')).toBe(false)
    expect(isBookmarked('turn-1')).toBe(false)
  })
})

describe('chatLayout stylesheet invariants', () => {
  beforeEach(() => {
    document.getElementById(CHAT_COMPOSER_STYLE_ID)?.remove()
  })

  test('ensureChatComposerStyles injects once with full-width composer, readable model pill, and monochrome stop button', () => {
    ensureChatComposerStyles()
    ensureChatComposerStyles()
    const nodes = document.querySelectorAll(`#${CHAT_COMPOSER_STYLE_ID}`)
    expect(nodes.length).toBe(1)
    expect(CHAT_COMPOSER_CSS).toContain('flex-direction: column !important')
    expect(CHAT_COMPOSER_CSS).toContain('[data-slot="composer-field"]')
    expect(CHAT_COMPOSER_CSS).toContain('width: 100% !important')
    expect(CHAT_COMPOSER_CSS).toContain('[data-slot="model-picker"]')
    expect(CHAT_COMPOSER_CSS).toContain('white-space: nowrap !important')
    expect(CHAT_COMPOSER_CSS).toContain('background-color: var(--foreground) !important')
    expect(CHAT_COMPOSER_CSS).toContain('color: var(--background) !important')
    expect(CHAT_COMPOSER_CSS).toContain('fill: var(--background) !important')
    expect(CHAT_COMPOSER_CSS).not.toContain('$bad')
  })
})
