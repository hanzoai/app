import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({ cyberOpen: false, activeOrg: 'acme' as string | null }))

const part = ({ children, 'data-slot': slot }: { children?: ReactNode; 'data-slot'?: string }) =>
  createElement('div', { 'data-slot': slot }, children)

vi.mock('@hanzo/gui', () => ({ Input: part, XStack: part, YStack: part }))
vi.mock('@hanzo/ui', () => ({ Button: part, Text: part }))
vi.mock('../Betas', () => ({ useBetas: () => ({ open: (id: string) => id === 'cyber' && state.cyberOpen }) }))
vi.mock('../lib/session', () => ({
  bearer: () => 'tok_test',
  org: () => state.activeOrg,
  ORG: 'hanzo:org',
}))

const { CyberPane } = await import('./CyberPane')
const { CyberChat } = await import('./CyberChat')
const { CyberGraph } = await import('./CyberGraph')

describe('CyberPane alpha gate, org awareness, and Chat / Sandbox', () => {
  test('blocks unauthorized users behind the Alpha Gate', () => {
    state.cyberOpen = false
    const html = renderToStaticMarkup(createElement(CyberPane, { path: '/cyber' }))
    expect(html).toContain('data-slot="cyber-alpha-gate"')
    expect(html).toContain('ALPHA')
    expect(html).not.toContain('data-slot="cyber-pane"')
  })

  test('renders native Hanzo Cyber console with active IAM org, Approvals, Chat / Sandbox, and no Seed lab or Kai', () => {
    state.cyberOpen = true
    state.activeOrg = 'acme'
    const html = renderToStaticMarkup(createElement(CyberPane, { path: '/cyber/findings' }))
    expect(html).toContain('data-slot="cyber-pane"')
    expect(html).toContain('Hanzo Cyber')
    expect(html).toContain('ALPHA')
    expect(html).toContain('ORG: acme')
    expect(html).toContain('New Engagement')
    expect(html).toContain('Chat / Sandbox')
    expect(html).toContain('Approvals')
    expect(html).not.toContain('ORG: hanzo')
    expect(html).not.toContain('Kai Approvals')
    expect(html).not.toContain('Seed MDTF Lab')
    expect(html).not.toContain('Seed lab')
  })

  test('renders CyberChat sandbox controls and composer', () => {
    const html = renderToStaticMarkup(
      createElement(CyberChat, {
        engagement: {
          id: 'eng-1',
          name: 'Edge API Review',
          target: 'api.acme.test',
          scope: ['api.acme.test'],
          mode: 'enclave',
          status: 'active',
          createdAt: 1700000000000,
          updatedAt: 1700000000000,
        },
      }),
    )
    expect(html).toContain('data-slot="cyber-chat"')
    expect(html).toContain('Launch Sandbox')
    expect(html).toContain('api.acme.test')
    expect(html).toContain('data-slot="cyber-chat-composer"')
  })

  test('labels hint nodes as Approval gate instead of Kai gate', () => {
    const html = renderToStaticMarkup(
      createElement(CyberGraph, {
        nodes: [
          {
            id: 'n1',
            taskId: 't1',
            kind: 'hint',
            label: 'High-risk active scan',
            detail: 'Requires operator approval',
            status: 'pending',
            createdAt: 1700000000000,
          },
        ],
        selectedId: null,
        onSelect: () => {},
      }),
    )
    expect(html).toContain('Approval gate')
    expect(html).not.toContain('Kai gate')
  })
})
