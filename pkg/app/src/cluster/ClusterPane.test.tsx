import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import { isMod } from '@hanzo/mod'

const part = ({ children, 'data-slot': slot }: { children?: ReactNode; 'data-slot'?: string }) =>
  createElement('div', { 'data-slot': slot }, children)

vi.mock('@hanzo/gui', () => ({
  Input: part,
  XStack: part,
  YStack: part,
  Text: part,
}))

vi.mock('@hanzo/ui', () => ({
  Button: part,
  Text: part,
}))

vi.mock('@hanzo/iam/react', () => ({
  useIam: () => ({
    org: { id: 'org_test', name: 'Hanzo AI Team' },
    session: { token: 'tok_test' },
  }),
}))

vi.mock('@hanzo/ai/react', () => ({
  useAi: () => ({
    chat: vi.fn().mockResolvedValue('All nodes healthy.'),
  }),
}))

const { ClusterPane } = await import('./ClusterPane')
const { ClusterBar } = await import('./ClusterBar')
const { clusterMod } = await import('./mod')

describe('ClusterPane and ClusterBar components', () => {
  test('mod satisfies @hanzo/mod interface', () => {
    expect(isMod(clusterMod)).toBe(true)
    expect(clusterMod.id).toBe('cluster')
    expect(clusterMod.path).toBe('/cluster')
    expect(clusterMod.title).toBe('Cluster Status')
  })

  test('renders ClusterBar into top bar markup', () => {
    const html = renderToStaticMarkup(createElement(ClusterBar, { mod: clusterMod, path: '/cluster', at: '' }))
    expect(html).toContain('Cluster')
    expect(html).toContain('4/4 online')
  })

  test('renders ClusterPane view with metrics and nodes', () => {
    const html = renderToStaticMarkup(createElement(ClusterPane, { mod: clusterMod, path: '/cluster', at: '' }))
    expect(html).toContain('Nodes Online')
    expect(html).toContain('Active Agents')
    expect(html).toContain('Avg Latency')
    expect(html).toContain('Memory Usage')
  })
})
