import { expect, test } from 'vitest'
import { fetchPayouts, fetchResearchAllocation, type ApiCtx } from './benchmarks'

test('allocation and payouts are read under /v1/benchmarks', async () => {
  const urls: string[] = []
  const ctx: ApiCtx = {
    apiBase: 'https://api.hanzo.ai',
    token: 't',
    fetchImpl: async (url) => {
      urls.push(String(url))
      return new Response('{}')
    },
  }
  await fetchResearchAllocation(ctx)
  await fetchPayouts(ctx)
  expect(urls).toEqual(['https://api.hanzo.ai/v1/benchmarks/allocation', 'https://api.hanzo.ai/v1/benchmarks/payouts'])
})
