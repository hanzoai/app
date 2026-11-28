// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest'
import { HANZO_A2UI_CATALOG_ID } from '@hanzo/ui/a2ui'
import {
  A2UI_MIME,
  classifySourceOrigin,
  extractA2UIOutputs,
  extractCitations,
  isA2UIBlockName,
} from './RightPane'
import type { ChatMessage } from '@hanzo/ai/react'

describe('RightPane research source classification & citations', () => {
  it('distinguishes web search/crawl/fetch tools from connected workspace/MCP tools', () => {
    expect(classifySourceOrigin('web_search')).toBe('web')
    expect(classifySourceOrigin('websearch')).toBe('web')
    expect(classifySourceOrigin('search')).toBe('web')
    expect(classifySourceOrigin('crawl')).toBe('web')
    expect(classifySourceOrigin('fetch')).toBe('web')
    expect(classifySourceOrigin('open_url')).toBe('web')

    expect(classifySourceOrigin('github_list_prs')).toBe('connected')
    expect(classifySourceOrigin('linear_search_issues')).toBe('connected')
    expect(classifySourceOrigin('read_file')).toBe('connected')
    expect(classifySourceOrigin('slack_query')).toBe('connected')
  })

  it('extracts unique http/https citations from assistant turns only', () => {
    const messages: ChatMessage[] = [
      {
        id: 'u1',
        role: 'user',
        content: 'Check [User Link](https://ignored.example.com/user)',
      },
      {
        id: 'a1',
        role: 'assistant',
        content:
          'According to [Hanzo Docs](https://docs.hanzo.ai/guide) and [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110), also duplicate [Again](https://docs.hanzo.ai/guide) and unsafe [Bad](javascript:alert(1)).',
      },
    ]

    const citations = extractCitations(messages)
    expect(citations).toHaveLength(2)
    expect(citations[0]).toMatchObject({
      title: 'Hanzo Docs',
      url: 'https://docs.hanzo.ai/guide',
      host: 'docs.hanzo.ai',
    })
    expect(citations[1]).toMatchObject({
      title: 'RFC 9110',
      url: 'https://www.rfc-editor.org/rfc/rfc9110',
      host: 'rfc-editor.org',
    })
  })

  it('recognizes fenced a2ui and json+a2ui blocks as first-class interactive component outputs', () => {
    expect(isA2UIBlockName('a2ui block')).toBe(true)
    expect(isA2UIBlockName('json+a2ui block')).toBe(true)
    expect(isA2UIBlockName('application/json+a2ui block')).toBe(true)
    expect(isA2UIBlockName('panel.a2ui.jsonl')).toBe(true)
    expect(isA2UIBlockName('json block')).toBe(false)
    expect(isA2UIBlockName('ts block')).toBe(false)

    const surface = JSON.stringify({
      version: 'v1.0',
      createSurface: {
        surfaceId: 'research-tabs',
        catalogId: HANZO_A2UI_CATALOG_ID,
        root: 'card',
        components: [
          { id: 'card', component: 'Card', title: 'Benchmark Matrix', children: ['note'] },
          { id: 'note', component: 'Text', text: 'Accuracy vs Latency' },
        ],
      },
    })

    const messages: ChatMessage[] = [
      {
        id: 'a1',
        role: 'assistant',
        content: [
          'Compare results below:',
          '```a2ui',
          surface,
          '```',
          '',
          '```json',
          '{"plain": true}',
          '```',
        ].join('\n'),
      },
    ]

    const a2uiOutputs = extractA2UIOutputs(messages)
    expect(a2uiOutputs).toHaveLength(1)
    expect(a2uiOutputs[0]).toMatchObject({
      kind: 'a2ui',
      name: 'Benchmark Matrix',
      mime: A2UI_MIME,
    })
  })
})
