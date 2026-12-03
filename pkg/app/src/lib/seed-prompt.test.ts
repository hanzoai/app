import { describe, expect, it } from 'vitest'
import {
  COMPOSER_DRAFT_STORAGE_KEY,
  COMPOSER_DRAFT_STORAGE_VERSION,
  HOME_DRAFT_KEY,
  extractUrlPrompt,
  isOidcPromptParam,
  seedPromptFromAddress,
  stripPromptParams,
  type StorageLike,
} from './seed-prompt'

function memStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>()
  return {
    store,
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v)
    },
  }
}

describe('seed-prompt', () => {
  it('extracts ?q= and ?prompt= while skipping OIDC prompt params', () => {
    expect(extractUrlPrompt('/chat?q=build%20a%20cli')).toBe('build a cli')
    expect(extractUrlPrompt('/dev?prompt=fix%20tests')).toBe('fix tests')
    expect(extractUrlPrompt('/login?prompt=login')).toBeNull()
    expect(extractUrlPrompt('/auth?client_id=abc&redirect_uri=https://hanzo.ai/cb&prompt=consent')).toBeNull()
    expect(isOidcPromptParam('/login', new URLSearchParams('prompt=select_account'))).toBe(true)
  })

  it('strips prompt params without dropping other query params or hash', () => {
    expect(stripPromptParams('/chat?q=hi&model=enso#top')).toBe('/chat?model=enso#top')
    expect(stripPromptParams('/login?prompt=login&next=/chat')).toBe('/login?prompt=login&next=/chat')
  })

  it('seeds both DevHome draft in localStorage and hz_prompt in sessionStorage', () => {
    const local = memStorage()
    const session = memStorage()
    const res = seedPromptFromAddress('/dev?prompt=ship%20oss&branch=main', { local, session })
    expect(res).toEqual({ prompt: 'ship oss', cleaned: '/dev?branch=main' })
    expect(session.store.get('hz_prompt')).toBe('ship oss')
    const saved = JSON.parse(local.store.get(COMPOSER_DRAFT_STORAGE_KEY) ?? '{}')
    expect(saved.version).toBe(COMPOSER_DRAFT_STORAGE_VERSION)
    expect(saved.state.draftsByThreadKey[HOME_DRAFT_KEY].prompt).toBe('ship oss')
  })
})
