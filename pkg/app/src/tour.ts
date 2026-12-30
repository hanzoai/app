/**
 * The tour: Chat playing itself, signed out, as a reader's first look at Hanzo.
 *
 * hanzo.ai's hero frames `/chat?tour=<scene>&embed=1` twice, a laptop and a
 * phone, and the SAME pane a reader gets after sign-in types a question into
 * its own composer, sends it and streams a scripted answer — nothing drawn
 * here is a picture of the app, it is the app. The scenes are accurate: a
 * proof, a physical explanation, a reading, a painting. The script reads the
 * scene and the exchange from the address (`cueOf`), writes its progress back
 * there (`address`) so the frame's Maximize carries the reader into hanzo.app
 * at the same exchange, and stops the moment the reader types or sends: from
 * there it is their conversation.
 */

import { useCallback, useEffect, useRef, useState } from 'react'

export interface Exchange {
  /** What is typed into the composer. */
  ask: string
  /** What streams back. Markdown, as `Prose` draws it. */
  say: string
}

export interface Scene {
  id: string
  title: string
  exchanges: readonly Exchange[]
}

/** The address parameter naming the scene. `?tour` alone plays the first. */
export const PARAM = 'tour'

export const SCENES: readonly Scene[] = [
  {
    id: 'math',
    title: 'Mathematics',
    exchanges: [
      {
        ask: 'Why are there infinitely many primes? Show me the cleanest proof.',
        say: [
          "Euclid's, from around 300 BC. Suppose there are only finitely many primes, p₁, p₂, …, pₙ. Form",
          '',
          '$$N = p₁ · p₂ · … · pₙ + 1$$',
          '',
          'N is bigger than 1, so some prime q divides it. If q were one of the pᵢ, it would divide both N and the product, hence their difference, 1 — impossible. So q is a prime outside the list, and the list was never complete.',
          '',
          'One subtlety: N itself need not be prime. 2·3·5·7·11·13 + 1 = 30031 = 59 × 509. The proof only needs that N has *some* new prime factor.',
        ].join('\n'),
      },
      {
        ask: 'Does that say anything about how dense the primes are?',
        say: [
          'Not by itself — it gives infinitely many, not how often. Euler did that in 1737: the sum of 1/p over the primes diverges, so primes are much denser than, say, the squares (whose reciprocals sum to π²/6).',
          '',
          'Mertens sharpened it in 1874:',
          '',
          '$$Σ (1/p) over p ≤ x  =  ln ln x + 0.2615… + o(1)$$',
          '',
          'ln ln x grows, but barely: for x = 10⁹ it is about 3. The prime number theorem is the precise statement — the count of primes up to x is about x / ln x.',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'science',
    title: 'Science',
    exchanges: [
      {
        ask: 'Why is the sky blue, but sunsets red?',
        say: [
          'Air molecules are far smaller than a wavelength of light, so they scatter it in the Rayleigh regime, where the scattered intensity goes as 1/λ⁴. Blue light near 450 nm against red near 700 nm:',
          '',
          '$$(700 / 450)⁴ ≈ 5.9$$',
          '',
          'so blue is scattered out of the direct beam about six times more than red, and arrives at your eye from every direction: the whole sky glows blue. Violet scatters even more, but the Sun emits less of it and our eyes are far less sensitive to it, so the mix reads as sky blue.',
          '',
          'At sunset the light reaches you through roughly forty times as much air as at noon. Most of the blue has been scattered sideways before it gets to you; what remains in the line of sight is orange and red.',
        ].join('\n'),
      },
      {
        ask: 'Then why are clouds white, not blue?',
        say: [
          'Cloud droplets are around 10 µm across — twenty times the wavelength, not a fiftieth of it. That is Mie scattering, which is nearly the same for every visible wavelength, so all colours are scattered equally and the cloud looks white.',
          '',
          'A thick cloud looks grey from below for the same reason: by the time light has bounced through hundreds of metres of droplets, most of it has been scattered back up or out the sides, and little of any colour reaches the base.',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'literature',
    title: 'Literature',
    exchanges: [
      {
        ask: "I just read Borges's 'The Library of Babel'. What is it really about?",
        say: [
          'A universe made of hexagonal galleries of books, every book 410 pages, each page 40 lines of about 80 characters, drawn from 25 symbols: 22 letters, the comma, the period and the space. The Library holds every possible such book — which means every truth, every falsehood, and almost entirely noise.',
          '',
          'The story (1941) is about what that does to the people inside it. There is a sect that burns books, a hope that somewhere a catalogue of catalogues exists, a search for the Man of the Book who has read it. The narrator ends in a quiet faith that the Library is *unlimited and cyclical*.',
          '',
          "Underneath is Borges's recurring idea: a finite alphabet generating an effectively infinite space, where total information and total meaninglessness are the same thing.",
        ].join('\n'),
      },
      {
        ask: 'How big is the Library, compared with the universe?',
        say: [
          'Count the books: 410 × 40 × 80 = 1,312,000 characters, each one of 25 symbols, so',
          '',
          '$$25^1,312,000 ≈ 10^1,834,097 books$$',
          '',
          'The observable universe has roughly 10⁸⁰ atoms. If every atom were itself a book, you would have written about one part in 10^1,834,017 of the Library. The story works because the number is finite — and finite is no help at all.',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'art',
    title: 'Art',
    exchanges: [
      {
        ask: "Why does the light in Vermeer's paintings feel so real?",
        say: [
          'Partly subject: a calm room, one window at the left, and about thirty-five surviving paintings that return to it. But mostly it is *how* he paints light — as behaviour rather than outline. Edges soften where the light falls off; highlights sit as small globular dots (the *pointillés* on the bread in *The Milkmaid*, c. 1657–58) that look like the circles of an unfocused lens.',
          '',
          "Those dots are the main evidence for the camera obscura theory — argued in detail by Philip Steadman in *Vermeer's Camera* (2001). No document proves he used one.",
          '',
          'Then the pigments: natural ultramarine ground from lapis lazuli, used lavishly even in shadows and underlayers, so his shadows stay cool and luminous instead of going brown; lead-tin yellow for the warm notes. The pearl in *Girl with a Pearl Earring* (c. 1665) is two strokes, a highlight and a reflection, with no contour at all. Your eye finishes it.',
        ].join('\n'),
      },
      {
        ask: 'If I stand in front of The Milkmaid, what should I look at first?',
        say: [
          'The wall. It is the largest thing in the picture and almost nothing happens on it, yet it carries nail holes, a patch where a nail was, and the gradient of the window light. Vermeer spent real effort on an empty wall so the figure could stay still.',
          '',
          'Then the bread: the *pointillés* up close dissolve into dots and reassemble as crust when you step back. Then the milk — a stream painted as a few touches of light. Last, the floor: a foot warmer, and behind it a row of Delft tiles, one of them with a Cupid, in the Rijksmuseum in Amsterdam.',
        ].join('\n'),
      },
    ],
  },
]

/** The scene named, the first when the name is empty or unknown. */
export function sceneOf(id: string | null | undefined): Scene {
  return SCENES.find((one) => one.id === id) ?? SCENES[0]
}

/** The scene after this one, round again at the end. */
export function after(scene: Scene): Scene {
  const i = SCENES.findIndex((one) => one.id === scene.id)
  return SCENES[(i + 1) % SCENES.length]
}

export interface Cue {
  scene: Scene
  /** The exchange to begin at: earlier ones stand in the transcript already. */
  at: number
  /** Framed by another page: Maximize is offered, and the scenes run on. */
  embed: boolean
}

/** What the address asks the tour to play, or null when it asks nothing. */
export function cueOf(search: string): Cue | null {
  const q = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
  if (!q.has(PARAM)) return null
  const scene = sceneOf(q.get(PARAM))
  const n = Number.parseInt(q.get('t') ?? '0', 10)
  const at = Number.isFinite(n) ? Math.min(Math.max(n, 0), scene.exchanges.length - 1) : 0
  return { scene, at, embed: q.get('embed') === '1' }
}

/** The address that resumes the tour here. */
export function address(cue: Cue, path = '/chat'): string {
  const q = new URLSearchParams()
  q.set(PARAM, cue.scene.id)
  if (cue.at > 0) q.set('t', String(cue.at))
  if (cue.embed) q.set('embed', '1')
  return `${path}?${q.toString()}`
}

/** One turn of the scripted transcript; the ids never collide with a real send's. */
export interface Turn {
  id: string
  role: 'user' | 'assistant'
  content: string
}

/** The pace, in milliseconds — close to a person typing and a model streaming. */
export const PACE = {
  /** Between typed characters. */
  key: 24,
  /** Between the question sent and the first words back. */
  think: 900,
  /** Between streamed chunks, and how many characters each carries. */
  tick: 32,
  chunk: 5,
  /** After the question is fully typed, before it is sent. */
  settle: 500,
  /** After an answer ends, before the next question is typed. */
  rest: 3600,
  /** After a scene ends, before the transcript is cleared for the next. */
  curtain: 2600,
}

/** What the tour moves on the pane. */
export interface Stage {
  /** The composer's draft. */
  type(text: string): void
  /** The transcript, replaced whole. */
  said(turns: Turn[]): void
  /** An answer is streaming (the caret shows, the composer offers Stop). */
  busy(on: boolean): void
  /** Exchange `at` of the scene has begun. */
  moved?(at: number): void
  /** The scene has played out. */
  ended?(): void
}

const turnsOf = (scene: Scene, through: number, partial?: string): Turn[] => {
  const out: Turn[] = []
  for (let i = 0; i <= through; i++) {
    const x = scene.exchanges[i]
    out.push({ id: `tour-${scene.id}-${i}-q`, role: 'user', content: x.ask })
    const whole = i < through || partial === undefined
    out.push({ id: `tour-${scene.id}-${i}-a`, role: 'assistant', content: whole ? x.say : partial })
  }
  return out
}

/** Sleep that resolves early, to nothing, once stopped. */
export type Wait = (ms: number) => Promise<void>

const sleeping: Wait = (ms) => new Promise((done) => setTimeout(done, ms))

/**
 * Play a scene from exchange `from` onto a stage. Returns the stop: after it,
 * nothing further is moved. `wait` is the clock, so a test can run it instantly.
 */
export function play(scene: Scene, from: number, stage: Stage, wait: Wait = sleeping): () => void {
  let on = true
  // The exchange whose answer is mid-stream: a stop completes it rather than leaving it torn.
  let streaming: number | null = null
  const pause = async (ms: number) => {
    if (!on) return
    await wait(ms)
    // A hidden tab does not type to nobody: hold until it is seen again.
    while (on && typeof document !== 'undefined' && document.visibilityState === 'hidden') await wait(250)
  }
  void (async () => {
    stage.type('')
    stage.said(from > 0 ? turnsOf(scene, from - 1) : [])
    for (let i = from; i < scene.exchanges.length && on; i++) {
      const x = scene.exchanges[i]
      stage.moved?.(i)
      await pause(i === from ? PACE.rest / 3 : PACE.rest)
      for (let c = 1; c <= x.ask.length && on; c++) {
        stage.type(x.ask.slice(0, c))
        await pause(PACE.key)
      }
      await pause(PACE.settle)
      if (!on) return
      stage.type('')
      stage.said(turnsOf(scene, i, '…'))
      stage.busy(true)
      streaming = i
      await pause(PACE.think)
      for (let c = PACE.chunk; c < x.say.length + PACE.chunk && on; c += PACE.chunk) {
        stage.said(turnsOf(scene, i, x.say.slice(0, c)))
        await pause(PACE.tick)
      }
      if (!on) return
      stage.said(turnsOf(scene, i))
      streaming = null
      stage.busy(false)
    }
    if (!on) return
    await pause(PACE.curtain)
    if (on) stage.ended?.()
  })()
  return () => {
    if (!on) return
    on = false
    if (streaming !== null) stage.said(turnsOf(scene, streaming))
    stage.busy(false)
  }
}

/** The tour's place, written into the address so a reload or Maximize resumes it. */
function note(cue: Cue) {
  if (typeof window === 'undefined') return
  const { pathname, hash } = window.location
  window.history.replaceState(null, '', `${address(cue, pathname)}${hash}`)
}

/** The frame's word to the page holding it. */
export const READY = 'hanzo:ready'

/**
 * Framed, the page that holds the frame is told the tour is up. The word carries
 * nothing, so any holder may hear it; a holder checks the frame it came from.
 * A window that is nobody's frame says nothing.
 */
export function announce(win: Pick<Window, 'parent'>): boolean {
  const to = win.parent as Pick<Window, 'postMessage'> | null
  if (!to || to === (win as unknown)) return false
  to.postMessage({ type: READY }, '*')
  return true
}

/**
 * The tour on a pane. `start` is read once from the address (`cueOf`); the
 * scenes play from there once `ready`, one after another while framed, and
 * once through when the reader has the whole window. `stop` is the reader
 * taking over: the composer is theirs, and nothing further is typed for them.
 */
export function useTour(start: Cue | null, ready: boolean, stage: Stage): { live: boolean; stop: () => void } {
  const [cue, setCue] = useState(start)
  const [live, setLive] = useState(Boolean(start))
  const held = useRef(stage)
  held.current = stage
  const halt = useRef<() => void>(() => {})
  useEffect(() => {
    if (cue?.embed && ready && typeof window !== 'undefined') announce(window)
  }, [cue?.embed, ready])
  useEffect(() => {
    if (!cue || !ready || !live) return
    const stop = play(cue.scene, cue.at, {
      type: (text) => held.current.type(text),
      said: (turns) => held.current.said(turns),
      busy: (on) => held.current.busy(on),
      moved: (at) => {
        note({ ...cue, at })
        held.current.moved?.(at)
      },
      ended: () => {
        held.current.ended?.()
        if (cue.embed) {
          const next = { scene: after(cue.scene), at: 0, embed: true }
          note(next)
          setCue(next)
        } else setLive(false)
      },
    })
    halt.current = stop
    return stop
  }, [cue, ready, live])
  const stop = useCallback(() => {
    halt.current()
    setLive(false)
  }, [])
  return { live, stop }
}
