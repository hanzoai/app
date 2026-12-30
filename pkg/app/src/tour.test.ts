import { describe, expect, test } from 'vitest'
import { READY, SCENES, address, after, announce, cueOf, play, sceneOf, type Stage, type Turn } from './tour'

describe('the tour’s scenes', () => {
  test('four subjects, each a short conversation with distinct turn ids', () => {
    expect(SCENES.map((s) => s.id)).toEqual(['math', 'science', 'literature', 'art'])
    for (const scene of SCENES) {
      expect(scene.exchanges.length).toBeGreaterThanOrEqual(2)
      for (const x of scene.exchanges) {
        expect(x.ask.trim().length).toBeGreaterThan(10)
        expect(x.say.trim().length).toBeGreaterThan(100)
      }
    }
  })

  test('the arithmetic the scenes assert', () => {
    expect(2 * 3 * 5 * 7 * 11 * 13 + 1).toBe(30031)
    expect(59 * 509).toBe(30031)
    expect(Math.round((700 / 450) ** 4 * 10) / 10).toBe(5.9)
    expect(410 * 40 * 80).toBe(1_312_000)
    expect(Math.floor(1_312_000 * Math.log10(25))).toBe(1_834_097)
  })

  test('an unknown or empty name plays the first scene and the scenes go round', () => {
    expect(sceneOf('').id).toBe('math')
    expect(sceneOf('nope').id).toBe('math')
    expect(sceneOf('art').id).toBe('art')
    expect(after(sceneOf('art')).id).toBe('math')
    expect(after(sceneOf('math')).id).toBe('science')
  })
})

describe('the cue in the address', () => {
  test('nothing asked, nothing played', () => {
    expect(cueOf('')).toBeNull()
    expect(cueOf('?q=hello')).toBeNull()
  })

  test('scene, exchange and framing are read, and the exchange is held to the scene', () => {
    expect(cueOf('?tour')).toMatchObject({ at: 0, embed: false })
    expect(cueOf('?tour=science&t=1&embed=1')).toMatchObject({ scene: { id: 'science' }, at: 1, embed: true })
    expect(cueOf('?tour=science&t=9')?.at).toBe(1)
    expect(cueOf('?tour=science&t=-2')?.at).toBe(0)
    expect(cueOf('tour=art&t=x')?.at).toBe(0)
  })

  test('the address written back resumes the same place, and maximizing drops the frame', () => {
    const cue = cueOf('?tour=literature&t=1&embed=1')!
    expect(address(cue)).toBe('/chat?tour=literature&t=1&embed=1')
    expect(address({ ...cue, embed: false })).toBe('/chat?tour=literature&t=1')
    expect(address({ ...cue, at: 0, embed: false })).toBe('/chat?tour=literature')
    expect(cueOf(address(cue).slice('/chat'.length))).toEqual(cue)
  })
})

function stage() {
  const log: string[] = []
  let turns: Turn[] = []
  const s: Stage = {
    type: (t) => log.push(`type:${t}`),
    said: (t) => {
      turns = t
      log.push(`said:${t.length}`)
    },
    busy: (on) => log.push(`busy:${on}`),
    moved: (at) => log.push(`moved:${at}`),
    ended: () => log.push('ended'),
  }
  return { s, log, turns: () => turns }
}

const instantly = async () => {}

describe('playing a scene', () => {
  test('types each question into the composer, sends it, streams the answer, and ends', async () => {
    const { s, log, turns } = stage()
    const scene = sceneOf('math')
    play(scene, 0, s, instantly)
    await new Promise((r) => setTimeout(r, 20))
    expect(log[0]).toBe('type:')
    expect(log[1]).toBe('said:0')
    expect(log[2]).toBe('moved:0')
    const first = scene.exchanges[0]
    expect(log).toContain(`type:${first.ask.slice(0, 1)}`)
    expect(log).toContain(`type:${first.ask}`)
    expect(log.filter((l) => l === 'busy:true')).toHaveLength(scene.exchanges.length)
    expect(log.filter((l) => l === 'busy:false')).toHaveLength(scene.exchanges.length)
    expect(log).toContain(`moved:${scene.exchanges.length - 1}`)
    expect(log.at(-1)).toBe('ended')
    const last = turns()
    expect(last).toHaveLength(scene.exchanges.length * 2)
    expect(last[0]).toMatchObject({ role: 'user', content: first.ask, id: 'tour-math-0-q' })
    expect(last[1]).toMatchObject({ role: 'assistant', content: first.say, id: 'tour-math-0-a' })
    // The composer is empty once the question is sent, and the answer appears in pieces.
    const sent = log.indexOf(`type:${first.ask}`)
    expect(log.slice(sent + 1, sent + 3)).toEqual(['type:', 'said:2'])
  })

  test('from a later exchange, the earlier ones stand in the transcript at once', async () => {
    const { s, log, turns } = stage()
    const scene = sceneOf('art')
    play(scene, 1, s, instantly)
    await new Promise((r) => setTimeout(r, 20))
    expect(log[1]).toBe('said:2')
    expect(log[2]).toBe('moved:1')
    expect(log).not.toContain('moved:0')
    expect(turns()[1].content).toBe(scene.exchanges[0].say)
  })

  test('stopped, nothing more moves and the caret is put away', async () => {
    const { s, log } = stage()
    let gate: () => void = () => {}
    const held = new Promise<void>((r) => (gate = r))
    const stop = play(sceneOf('science'), 0, s, () => held)
    await new Promise((r) => setTimeout(r, 5))
    const before = log.length
    stop()
    gate()
    await new Promise((r) => setTimeout(r, 20))
    expect(log.slice(before)).toEqual(['busy:false'])
    expect(log).not.toContain('ended')
  })
})

describe('the word to the page holding the frame', () => {
  test('a framed tour says it is ready, once, with nothing else in the word', () => {
    const said: unknown[] = []
    const parent = { postMessage: (m: unknown, origin: string) => said.push([m, origin]) }
    expect(announce({ parent } as unknown as Window)).toBe(true)
    expect(said).toEqual([[{ type: READY }, '*']])
  })
  test('a window that is nobody’s frame says nothing', () => {
    const win = { parent: null as unknown } as { parent: unknown }
    win.parent = win
    expect(announce(win as unknown as Window)).toBe(false)
  })
})
