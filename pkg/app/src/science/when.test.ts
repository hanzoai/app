import { expect, test } from 'vitest'
import { ago, bytes, length, utc } from './when'

test('durations read as two units at most', () => {
  expect(length(420)).toBe('420 ms')
  expect(length(4196)).toBe('4.2 s')
  expect(length(45_000)).toBe('45 s')
  expect(length(65_000)).toBe('1 min 5 s')
  expect(length(3_540_000)).toBe('59 min')
  expect(length(11_520_000)).toBe('3 h 12 min')
  expect(length(2 * 86_400_000 + 4 * 3_600_000)).toBe('2 d 4 h')
  expect(length(-5)).toBe('')
})

test('relative times round to the largest sensible unit', () => {
  expect(ago(3000)).toBe('just now')
  expect(ago(5 * 60_000)).toBe('5 min ago')
  expect(ago(3 * 3_600_000)).toBe('3 h ago')
  expect(ago(3 * 86_400_000)).toBe('3 d ago')
  expect(ago(-8000)).toBe('in 8 s')
})

test('absolute times are UTC and sizes are plain', () => {
  expect(utc('2026-12-21T19:14:27Z')).toBe('2026-12-21 19:14:27 UTC')
  expect(utc(undefined)).toBe('')
  expect(utc('nonsense')).toBe('')
  expect(bytes(12)).toBe('12 bytes')
  expect(bytes(2048)).toBe('2.0 KB')
})
