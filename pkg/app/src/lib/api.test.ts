import { afterEach, describe, expect, test } from 'vitest'
import { API_DEV, IAM_DEV, api, iam } from './api'
import { answers, devnet, visits } from './host'
import { billing, payUrl } from './pay'
import { term } from './plans'
import { configure, where } from '../where'

/** The world a page is open in, until `afterEach` takes it away. */
function at(hostname: string): void {
  ;(globalThis as { window?: unknown }).window = { location: { hostname, origin: `https://${hostname}` } }
}

const stated = { api: where().api, iam: where().iam }

afterEach(() => {
  delete (globalThis as { window?: unknown }).window
  configure(stated)
})

describe('a devnet host is one label under hanzo.ai ending in -dev', () => {
  test('app-dev, api-dev and id-dev are the devnet, written fully qualified or not', () => {
    for (const host of ['app-dev.hanzo.ai', 'api-dev.hanzo.ai', 'id-dev.hanzo.ai', 'app-dev.hanzo.ai.']) expect(devnet(host), host).toBe(true)
  })

  test('production hosts, deeper names and lookalikes are not', () => {
    for (const host of [
      'hanzo.ai',
      'www.hanzo.ai',
      'api.hanzo.ai',
      'dev.hanzo.ai',
      'a.dev.hanzo.ai',
      'dev.hanzo.ai.evil.com',
      'a.b-dev.hanzo.ai',
      '-dev.hanzo.ai',
      'app-dev.hanzo.ai.evil.com',
      'app-devhanzo.ai',
      'app-dev.hanzo.app',
    ])
      expect(devnet(host), host).toBe(false)
  })
})

describe('a page on a devnet host talks to the devnet only', () => {
  test('app-dev, api-dev and id-dev reach api-dev and id-dev', () => {
    for (const host of ['app-dev.hanzo.ai', 'api-dev.hanzo.ai', 'id-dev.hanzo.ai']) {
      at(host)
      expect(api(), host).toBe(API_DEV)
      expect(iam(), host).toBe(IAM_DEV)
    }
    expect(API_DEV).toBe('https://api-dev.hanzo.ai')
    expect(IAM_DEV).toBe('https://id-dev.hanzo.ai')
  })

  test('a production address the build stated does not reach a devnet page, and legacy hanzo.id normalizes to hanzo.ai', () => {
    configure({ api: 'https://api.hanzo.ai', iam: 'https://hanzo.ai' })
    at('app-dev.hanzo.ai')
    expect(api()).toBe(API_DEV)
    expect(iam()).toBe(IAM_DEV)
    at('hanzo.bot')
    configure({ api: 'https://api.hanzo.ai', iam: 'https://hanzo.id' })
    expect(iam()).toBe('https://hanzo.ai')
  })
})

describe('every other host answers as it did', () => {
  test('the apex, www, dev.hanzo.ai and a deeper -dev name reach production', () => {
    configure({ api: undefined, iam: undefined })
    for (const host of ['hanzo.ai', 'www.hanzo.ai', 'dev.hanzo.ai', 'a.b-dev.hanzo.ai']) {
      at(host)
      expect(api(), host).toBe('https://api.hanzo.ai')
      expect(iam(), host).toBe(`https://${host}`) // sign-in starts on the site itself: no literal host
    }
  })

  test('a lookalike keeps its own origin for sign-in too', () => {
    configure({ api: undefined, iam: undefined })
    at('app-dev.hanzo.ai.evil.com')
    expect(api()).toBe('https://app-dev.hanzo.ai.evil.com')
    expect(iam()).toBe('https://app-dev.hanzo.ai.evil.com')
  })

  test('the prerender has no window and answers production, with no IAM origin to name', () => {
    configure({ api: undefined, iam: undefined })
    expect(api()).toBe('https://api.hanzo.ai')
    expect(iam()).toBe('')
  })
})

describe('the hosts that answer IAM on their own origin', () => {
  test('hanzo.ai, where Hanzo signs in, hanzo.app, testnet and every devnet host', () => {
    for (const host of ['hanzo.ai', 'www.hanzo.ai', 'hanzo.app', 'test.hanzo.ai', 'app-dev.hanzo.ai', 'id-dev.hanzo.ai'])
      expect(answers(host), host).toBe(true)
  })

  test('the hosts that sign in on hanzo.ai, dev.hanzo.ai, a lookalike and a customer site do not', () => {
    for (const host of ['cloud.hanzo.ai', 'hanzo.bot', 'bot.hanzo.ai', 'dev.hanzo.ai', 'app-dev.hanzo.ai.evil.com', 'a.b-dev.hanzo.ai', 'acme.hanzo.app'])
      expect(answers(host), host).toBe(false)
  })
})

describe('the hosts that sign in on hanzo.ai with their own request', () => {
  test('hanzo.app, the app\'s host, cloud.hanzo.ai, hanzo.bot and bot.hanzo.ai', () => {
    for (const host of ['hanzo.app', 'cloud.hanzo.ai', 'hanzo.bot', 'bot.hanzo.ai']) expect(visits(host), host).toBe(true)
  })

  test('not hanzo.ai itself, a separate IAM, or a host that signs nobody in', () => {
    for (const host of ['hanzo.ai', 'www.hanzo.ai', 'test.hanzo.ai', 'app-dev.hanzo.ai', 'acme.hanzo.app', 'hanzo.chat', 'hanzo.bot.evil.com'])
      expect(visits(host), host).toBe(false)
  })
})

describe('the checkout a page sends a buyer to', () => {
  test('hanzo.ai/pay on every production host, the devnet’s on a devnet host', () => {
    for (const host of ['hanzo.app', 'hanzo.ai', 'www.hanzo.ai', 'cloud.hanzo.ai', 'hanzo.bot', 'dev.hanzo.ai']) {
      at(host)
      expect(billing(), host).toBe('https://hanzo.ai/pay')
      expect(payUrl('/cart', { plan: 'pro' }), host).toBe('https://hanzo.ai/pay/cart?plan=pro')
    }
    at('app-dev.hanzo.ai')
    expect(billing()).toBe('https://app-dev.hanzo.ai/pay')
    expect(payUrl('/', {})).toBe('https://app-dev.hanzo.ai/pay')
    expect(payUrl('/cart', { plan: 'pro' })).toBe('https://app-dev.hanzo.ai/pay/cart?plan=pro')
    expect(term(payUrl('/cart', { plan: 'pro' }), 'year')).toBe('https://app-dev.hanzo.ai/pay/cart?plan=pro&interval=year')
  })

  test('the prerender has no window and answers production', () => {
    expect(billing()).toBe('https://hanzo.ai/pay')
  })
})
