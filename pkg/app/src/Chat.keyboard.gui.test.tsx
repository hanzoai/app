// @vitest-environment happy-dom
// UX 027 (hanzo-inc/app issue 356): with a phone's keyboard up, the composer stays on the keyboard.
// App's window already stands in the visual viewport (view.ts `useView`), so it ends where the
// keyboard begins; the composer must not lift itself by the keyboard a second time, or it floats
// a keyboard's height above it and the transcript above it is squeezed to nothing.
import { createElement } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { type Mounted } from '../vitest.real'
import { drawChat, platform, settle, signIn } from '../vitest.chat'
import { Followed } from './view'

const KEYBOARD = 336
let at: Mounted | undefined

/** A phone's visual viewport with the keyboard up: the layout keeps its height, the view loses the keyboard's. */
function keyboardUp() {
  // A phone's width, where App's window stands in the visual viewport and Chat draws its phone layout.
  ;(window as unknown as { happyDOM: { setViewport(v: { width: number; height: number }): void } }).happyDOM.setViewport({ width: 390, height: 844 })
  const events = new EventTarget()
  const view = {
    width: innerWidth,
    height: innerHeight - KEYBOARD,
    offsetTop: 0,
    offsetLeft: 0,
    pageTop: 0,
    pageLeft: 0,
    scale: 1,
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
  }
  vi.stubGlobal('visualViewport', view)
}

/** The margin the composer stands on, px. */
const lift = () => {
  const shell = document.querySelector('[data-slot="composer-shell"]') as HTMLElement | null
  if (!shell) throw new Error('no composer')
  return parseFloat(getComputedStyle(shell).marginBottom || '0') || 0
}

beforeAll(async () => {
  signIn()
  platform()
  await (await drawChat()).done()
}, 60_000)
afterAll(() => new Promise((done) => setTimeout(done, 400)))
beforeEach(() => {
  localStorage.clear()
  signIn()
  platform()
  keyboardUp()
})
afterEach(async () => {
  await at?.done()
  at = undefined
  await new Promise((r) => setTimeout(r, 250))
  vi.unstubAllGlobals()
})

describe('the composer with the keyboard up', () => {
  test('in a window that follows the visual viewport, it is not lifted a second time', async () => {
    at = await drawChat((node) => createElement(Followed.Provider, { value: true }, node))
    await settle(60)
    expect(lift()).toBe(0)
  })

  test('where nothing follows the viewport (a page embedding Chat), it still lifts itself over the keyboard', async () => {
    at = await drawChat()
    await settle(60)
    expect(lift()).toBe(KEYBOARD)
  })
})
