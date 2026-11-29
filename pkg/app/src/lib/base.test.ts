// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { BaseError, install, modules } from './base'

vi.mock('./api', () => ({ api: () => 'https://api.test' }))
vi.mock('./session', () => ({ scope: () => ({ Authorization: 'Bearer t', 'X-Org-Id': 'acme' }) }))

const answer = (status: number, json: unknown = {}) => vi.fn().mockResolvedValue({ ok: status < 300, status, json: async () => json })

afterEach(() => vi.unstubAllGlobals())

const reason = async (p: Promise<unknown>) => {
  try {
    await p
  } catch (e) {
    return e instanceof BaseError ? e.reason : 'not a BaseError'
  }
  return 'resolved'
}

describe('the Base modules client', () => {
  test('lists the modules the org Base offers, scoped to the reader, keeping only well-formed rows', async () => {
    const fetcher = answer(200, [
      { name: 'crm', title: 'CRM', description: 'Companies, people and deals', installed: false },
      { name: 'later', installed: 'yes' },
      { title: 'no name' },
      null,
    ])
    vi.stubGlobal('fetch', fetcher)
    expect(await modules()).toEqual([
      { name: 'crm', title: 'CRM', description: 'Companies, people and deals', installed: false },
      { name: 'later', title: '', description: '', installed: false },
    ])
    const [url, init] = fetcher.mock.calls[0]
    expect(url).toBe('https://api.test/v1/base/modules')
    expect(init.method).toBeUndefined()
    expect(init.headers).toMatchObject({ Authorization: 'Bearer t', 'X-Org-Id': 'acme' })
  })

  test('installs by POST to the module address, and nothing else', async () => {
    const fetcher = answer(200, { module: 'crm', created: ['companies'], grown: [] })
    vi.stubGlobal('fetch', fetcher)
    await install('crm')
    const [url, init] = fetcher.mock.calls[0]
    expect(url).toBe('https://api.test/v1/base/modules/crm')
    expect(init.method).toBe('POST')
    expect(init.body).toBeUndefined()
  })

  test('a name is one path segment, never a path', async () => {
    const fetcher = answer(200, {})
    vi.stubGlobal('fetch', fetcher)
    await install('../schema')
    expect(fetcher.mock.calls[0][0]).toBe('https://api.test/v1/base/modules/..%2Fschema')
  })

  test('each refusal is said by its reason, never as an empty list', async () => {
    vi.stubGlobal('fetch', answer(401))
    expect(await reason(modules())).toBe('signed-out')
    vi.stubGlobal('fetch', answer(403))
    expect(await reason(modules())).toBe('admin')
    vi.stubGlobal('fetch', answer(404))
    expect(await reason(modules())).toBe('absent')
    vi.stubGlobal('fetch', answer(500))
    expect(await reason(modules())).toBe('failed')
    vi.stubGlobal('fetch', answer(200, { not: 'a list' }))
    expect(await reason(modules())).toBe('failed')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network')))
    expect(await reason(modules())).toBe('offline')
    vi.stubGlobal('fetch', answer(403))
    expect(await reason(install('crm'))).toBe('admin')
  })

  test('an install Base refuses says the module needs a Hanzo administrator, not that the reader is no admin', async () => {
    vi.stubGlobal('fetch', answer(403))
    await expect(install('crm')).rejects.toThrow('Nothing was installed: this module changes something only a Hanzo administrator can set up.')
    await expect(modules()).rejects.toThrow('Only an admin of this organization can see or install Base modules.')
  })

  test('a 200 that is not JSON is a failed read in our words, never the parser’s', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => JSON.parse('<!doctype html>') }))
    await expect(modules()).rejects.toThrow('What your workspace has installed could not be read. Try again in a moment.')
    expect(await reason(modules())).toBe('failed')
  })
})
