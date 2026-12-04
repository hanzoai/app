// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { HANZO_A2UI_CATALOG_ID } from '@hanzo/ui/a2ui'
import { mount, tap, type Mounted } from '../vitest.real'
import { DesignPane, designEditorUrl, type DesignPaneProps } from './DesignPane'
import { designNav, dispatchDesignCommand, parseDesignView } from './design/nav'
import { listSavedA2UI, resetA2UILibraryCache } from './lib/a2uiLibrary'

// Intercept iframe src & auto-load so happy-dom never makes real network requests
// and load/error transitions stay 100% deterministic.
const iframeSources = new WeakMap<Element, string>()
const origSetAttribute = HTMLIFrameElement.prototype.setAttribute
const origGetAttribute = HTMLIFrameElement.prototype.getAttribute
const origDispatchEvent = HTMLIFrameElement.prototype.dispatchEvent
let allowManualLoad = false

beforeAll(() => {
  HTMLIFrameElement.prototype.dispatchEvent = function (event: Event) {
    return event.type === 'load' && !allowManualLoad ? false : origDispatchEvent.call(this, event)
  }
  HTMLIFrameElement.prototype.setAttribute = function (name: string, value: string) {
    if (name === 'src') iframeSources.set(this, value)
    else origSetAttribute.call(this, name, value)
  }
  HTMLIFrameElement.prototype.getAttribute = function (name: string) {
    return name === 'src' ? (iframeSources.get(this) ?? null) : origGetAttribute.call(this, name)
  }
})

afterAll(() => {
  HTMLIFrameElement.prototype.setAttribute = origSetAttribute
  HTMLIFrameElement.prototype.getAttribute = origGetAttribute
  HTMLIFrameElement.prototype.dispatchEvent = origDispatchEvent
})

let mounted: Mounted | null = null

beforeEach(() => {
  localStorage.clear()
  resetA2UILibraryCache()
  delete (window as Window & { __HANZO_CONFIG__?: unknown }).__HANZO_CONFIG__
})

afterEach(async () => {
  if (mounted) {
    await mounted.done()
    mounted = null
  }
  delete (window as Window & { __HANZO_CONFIG__?: unknown }).__HANZO_CONFIG__
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function attachMockWindow(frame: HTMLIFrameElement) {
  const posted: Array<[unknown, string]> = []
  const win = {
    postMessage: (message: unknown, targetOrigin: string) => {
      posted.push([message, targetOrigin])
    },
  }
  Object.defineProperty(frame, 'contentWindow', { configurable: true, value: win })
  return { win, posted }
}

async function emitMessage(data: unknown, origin: string, source?: unknown) {
  await act(async () => {
    const event = new MessageEvent('message', { data })
    Object.defineProperty(event, 'origin', { value: origin })
    if (source !== undefined) {
      Object.defineProperty(event, 'source', { value: source })
    }
    window.dispatchEvent(event)
  })
}

const SAMPLE_A2UI_PAYLOAD = JSON.stringify({
  version: 'v1.0',
  createSurface: {
    surfaceId: 'hero-pricing-card',
    catalogId: HANZO_A2UI_CATALOG_ID,
    root: 'card',
    components: [
      { id: 'card', component: 'Card', title: 'Pricing Card', children: ['label'] },
      { id: 'label', component: 'Text', text: 'Pro Plan' },
    ],
  },
})

describe('designEditorUrl resolution', () => {
  it('defaults to https://design.hanzo.ai with embed=hanzo and theme', () => {
    const resolved = designEditorUrl({ theme: 'dark' })
    expect(resolved.src).toBe('https://design.hanzo.ai/?embed=hanzo&theme=dark')
    expect(resolved.origin).toBe('https://design.hanzo.ai')
    expect(resolved.standalone).toBe('https://design.hanzo.ai/')
  })

  it('respects window.__HANZO_CONFIG__.designUrl including same-origin /design-editor/', () => {
    ;(window as Window & { __HANZO_CONFIG__?: { designUrl?: string } }).__HANZO_CONFIG__ = {
      designUrl: '/design-editor/',
    }
    const resolved = designEditorUrl({ theme: 'light' })
    expect(resolved.origin).toBe(window.location.origin)
    expect(resolved.src).toBe(`${window.location.origin}/design-editor/?embed=hanzo&theme=light`)
    expect(resolved.standalone).toBe(`${window.location.origin}/design-editor/`)
  })

  it('prefers explicit editorUrl prop over window.__HANZO_CONFIG__.designUrl', () => {
    ;(window as Window & { __HANZO_CONFIG__?: { designUrl?: string } }).__HANZO_CONFIG__ = {
      designUrl: '/design-editor/',
    }
    const resolved = designEditorUrl({ editorUrl: 'https://design-staging.hanzo.ai/canvas', theme: 'dark' })
    expect(resolved.origin).toBe('https://design-staging.hanzo.ai')
    expect(resolved.src).toBe('https://design-staging.hanzo.ai/canvas?embed=hanzo&theme=dark')
  })
})

describe('designNav sidebar items', () => {
  it('merges Recent and s3.hanzo.ai Storage into the single Design sidebar without Hanzo Studio', () => {
    const moves: string[] = []
    const commands: string[] = []
    const onCmd = (e: Event) => commands.push((e as CustomEvent<{ command: string }>).detail.command)
    window.addEventListener('hanzo:design:command', onCmd)
    try {
      const groups = designNav(parseDesignView('/design'), (to) => moves.push(to))
      const links = groups.flatMap((g) => g.links)
      expect(links.map((l) => l.label)).toEqual([
        'Recent',
        'New Canvas',
        'Open .fig / .pen',
        'Saved Components',
        's3.hanzo.ai',
        'Storage settings',
      ])
      expect(links[0].active).toBe(true)
      expect(links[3].active).toBe(false)

      links[0].onPress?.()
      links[1].onPress?.()
      links[2].onPress?.()
      links[3].onPress?.()
      links[4].onPress?.()
      links[5].onPress?.()

      expect(moves).toEqual(['/design', '/design', '/design', '/design/components', '/design', '/design'])
      expect(commands).toEqual(['recent', 'new', 'open', 'storage', 'storage-settings'])
      expect(parseDesignView('/design/components')).toBe('components')
    } finally {
      window.removeEventListener('hanzo:design:command', onCmd)
    }
  })
})

describe('DesignPane native /design workspace', () => {
  async function renderPane(props: DesignPaneProps = {}) {
    if (!mounted) mounted = await mount()
    await mounted.draw(
      createElement(DesignPane, {
        apiBase: 'https://api.hanzo.ai',
        org: 'hanzo',
        token: 'tok-live-1',
        theme: 'dark',
        ...props,
      }),
    )
    const frame = document.querySelector<HTMLIFrameElement>('iframe[data-slot="design-frame"]')
    expect(frame).toBeTruthy()
    return frame!
  }

  it('renders full-bleed Design workspace with ?embed=hanzo and calm monochrome loading skeleton', async () => {
    const frame = await renderPane({ theme: 'dark' })
    expect(document.querySelector('[data-slot="design-pane"]')).toBeTruthy()
    expect(frame.getAttribute('src')).toContain('embed=hanzo')
    expect(frame.getAttribute('src')).toContain('theme=dark')
    expect(document.querySelector('[data-slot="design-loading"]')).toBeTruthy()
    expect(document.querySelector('[data-slot="design-fallback"]')).toBeNull()
  })

  it('verifies origin on hanzo:design:ready, posts hanzo:design:init, and ignores spoofed cross-origin messages', async () => {
    const frame = await renderPane({
      editorUrl: 'https://design.hanzo.ai',
      apiBase: 'https://api.hanzo.ai',
      org: 'hanzo-org',
      token: 'secret-bearer',
      theme: 'dark',
    })
    const { win, posted } = attachMockWindow(frame)

    // Spoofed origin must be ignored completely and keep skeleton visible.
    await emitMessage({ type: 'hanzo:design:ready' }, 'https://evil.example', win)
    expect(posted).toEqual([])
    expect(document.querySelector('[data-slot="design-loading"]')).toBeTruthy()

    // Spoofed source window from same origin must also be ignored.
    await emitMessage({ type: 'hanzo:design:ready' }, 'https://design.hanzo.ai', { postMessage: () => {} })
    expect(posted).toEqual([])

    // Authentic origin + contentWindow triggers hanzo:design:init and clears loading skeleton.
    await emitMessage({ type: 'hanzo:design:ready' }, 'https://design.hanzo.ai', win)
    expect(document.querySelector('[data-slot="design-loading"]')).toBeNull()
    expect(posted).toEqual([
      [
        {
          type: 'hanzo:design:init',
          token: 'secret-bearer',
          apiBase: 'https://api.hanzo.ai',
          org: 'hanzo-org',
          theme: 'dark',
        },
        'https://design.hanzo.ai',
      ],
    ])
  })

  it('syncs live theme changes via hanzo:design:theme and auth/org updates via hanzo:design:init without reloading iframe', async () => {
    const frame = await renderPane({
      editorUrl: 'https://design.hanzo.ai',
      apiBase: 'https://api.hanzo.ai',
      org: 'org-a',
      token: 'tok-1',
      theme: 'dark',
    })
    const { win, posted } = attachMockWindow(frame)
    const initialSrc = frame.getAttribute('src')

    await emitMessage({ type: 'hanzo:design:ready' }, 'https://design.hanzo.ai', win)
    expect(posted).toHaveLength(1)

    // Switch theme live: sends hanzo:design:theme without mutating iframe src.
    await renderPane({
      editorUrl: 'https://design.hanzo.ai',
      apiBase: 'https://api.hanzo.ai',
      org: 'org-a',
      token: 'tok-1',
      theme: 'light',
    })
    expect(frame.getAttribute('src')).toBe(initialSrc)
    expect(posted[1]).toEqual([
      { type: 'hanzo:design:theme', theme: 'light' },
      'https://design.hanzo.ai',
    ])

    // Refresh token & org live: re-posts hanzo:design:init.
    await renderPane({
      editorUrl: 'https://design.hanzo.ai',
      apiBase: 'https://api.hanzo.ai',
      org: 'org-b',
      token: 'tok-2',
      theme: 'light',
    })
    expect(posted[2]).toEqual([
      {
        type: 'hanzo:design:init',
        token: 'tok-2',
        apiBase: 'https://api.hanzo.ai',
        org: 'org-b',
        theme: 'light',
      },
      'https://design.hanzo.ai',
    ])

    // Sidebar commands forward cleanly via hanzo:design:command.
    await act(async () => {
      dispatchDesignCommand('open')
    })
    expect(posted[3]).toEqual([
      { type: 'hanzo:design:command', command: 'open' },
      'https://design.hanzo.ai',
    ])
  })

  it('saves hanzo:design:export-a2ui into a2uiLibrary and offers Open in Chat', async () => {
    const onOpenInChat = vi.fn()
    const frame = await renderPane({
      editorUrl: 'https://design.hanzo.ai',
      onOpenInChat,
    })
    const { win } = attachMockWindow(frame)

    // Spoofed export from another origin must not save anything.
    await emitMessage(
      { type: 'hanzo:design:export-a2ui', payload: SAMPLE_A2UI_PAYLOAD, title: 'Spoofed Card' },
      'https://evil.example',
      win,
    )
    expect(listSavedA2UI()).toHaveLength(0)

    // Verified export saves into a2uiLibrary and shows restrained toast/banner.
    await emitMessage(
      { type: 'hanzo:design:export-a2ui', payload: SAMPLE_A2UI_PAYLOAD, title: 'Hero Pricing Card' },
      'https://design.hanzo.ai',
      win,
    )

    const saved = listSavedA2UI()
    expect(saved).toHaveLength(1)
    expect(saved[0].name).toBe('Hero Pricing Card')
    expect(saved[0].surfaceId).toBe('hero-pricing-card')

    const banner = document.querySelector('[data-slot="design-export-banner"]')
    expect(banner).toBeTruthy()
    expect(banner?.textContent).toContain('Saved "Hero Pricing Card" to Components')

    const openBtn = document.querySelector<HTMLElement>('[data-slot="design-open-in-chat"]')
    expect(openBtn).toBeTruthy()
    await tap(openBtn!)
    expect(onOpenInChat).toHaveBeenCalledTimes(1)
    expect(onOpenInChat.mock.calls[0][0].id).toBe(saved[0].id)
    expect(document.querySelector('[data-slot="design-export-banner"]')).toBeNull()
  })

  it('renders calm fallback banner on unreachable/error state with Retry, Open in new tab, and Open Hanzo Studio', async () => {
    const onOpenStudio = vi.fn()
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null)
    const frame = await renderPane({
      editorUrl: 'https://design.hanzo.ai',
      onOpenStudio,
      loadTimeoutMs: 60_000,
    })

    // Trigger iframe error event.
    await act(async () => {
      frame.dispatchEvent(new Event('error'))
    })

    const fallback = document.querySelector('[data-slot="design-fallback"]')
    expect(fallback).toBeTruthy()
    expect(document.querySelector('[data-slot="design-loading"]')).toBeNull()

    const tabBtn = document.querySelector<HTMLElement>('[data-slot="design-open-tab"]')
    const studioBtn = document.querySelector<HTMLElement>('[data-slot="design-open-studio"]')
    const retryBtn = document.querySelector<HTMLElement>('[data-slot="design-retry"]')
    expect(tabBtn).toBeTruthy()
    expect(studioBtn).toBeTruthy()
    expect(retryBtn).toBeTruthy()

    await tap(tabBtn!)
    expect(openSpy).toHaveBeenCalledWith('https://design.hanzo.ai/', '_blank', 'noopener,noreferrer')

    await tap(studioBtn!)
    expect(onOpenStudio).toHaveBeenCalledTimes(1)

    await tap(retryBtn!)
    expect(document.querySelector('[data-slot="design-fallback"]')).toBeNull()
    expect(document.querySelector('[data-slot="design-loading"]')).toBeTruthy()

    // Confirm onLoad also clears loading skeleton cleanly.
    const nextFrame = document.querySelector<HTMLIFrameElement>('iframe[data-slot="design-frame"]')!
    await act(async () => {
      allowManualLoad = true
      nextFrame.dispatchEvent(new Event('load'))
      allowManualLoad = false
    })
    expect(document.querySelector('[data-slot="design-loading"]')).toBeNull()
  })

  it('transitions to calm fallback when editor load times out', async () => {
    await renderPane({
      editorUrl: 'https://design.hanzo.ai',
      loadTimeoutMs: 40,
    })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 80))
    })
    expect(document.querySelector('[data-slot="design-fallback"]')).toBeTruthy()
    expect(document.querySelector('[data-slot="design-loading"]')).toBeNull()
  })
})
