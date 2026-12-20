import { expect, test } from 'vitest'
import { initial, panel, parseDashboard, parseScreen, replaceScreen } from './dashboard'

test('edits one screen without changing other screens or undo state', () => {
  const screen = { name: 'Zen 7', panels: [{ ...panel('history'), filter: 'zen7' }] }
  const edited = replaceScreen(initial, screen)
  expect(edited.screens[0]).toEqual(screen)
  expect(edited.screens[1]).toEqual(initial.screens[1])
  expect(initial.screens[0]?.name).toBe('Progress')
  expect(parseDashboard(JSON.parse(JSON.stringify(edited)))).toEqual(edited)
})
test('rejects executable, unknown, oversized and malformed layout proposals', () => {
  for (const change of [{ kind: 'constructor' }, { kind: 'script' }, { command: 'cancel' },
    { limit: 51 }, { limit: 0.5 }, { wide: 'true' }, { filter: 'x'.repeat(101) }]) {
    expect(() => parseScreen({ name: 'X', panels: [{ ...panel('agents'), ...change }] })).toThrow()
  }
  expect(() => parseDashboard({ ...initial, active: -1 })).toThrow()
  expect(() => parseScreen({ name: 'X', panels: Array(13).fill(panel('runs')) })).toThrow()
})

test('accepts numeric radar goals only within range', () => {
  const goal = (score: number) => parseScreen({ name: 'Goals', panels: [{ ...panel('radar'), targets: { gpqadiamond: score } }] })
  expect(goal(98).panels[0]?.targets?.gpqadiamond).toBe(98)
  expect(() => goal(101)).toThrow()
})
