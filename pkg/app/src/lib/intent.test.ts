// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { markMethod, signinMethod } from './intent'

describe('signinMethod', () => {
  afterEach(() => {
    window.sessionStorage.clear()
  })

  test('defaults to hanzo.ai when no method is stored', () => {
    expect(signinMethod()).toBe('hanzo.ai')
  })

  test('returns a stored sign-in method when present', () => {
    markMethod('google')
    expect(signinMethod()).toBe('google')
  })
})
