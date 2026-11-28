// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HANZO_A2UI_CATALOG_ID } from '@hanzo/ui/a2ui'
import {
  a2uiLibraryStorageKey,
  deleteA2UIComponent,
  exportA2UILibrary,
  getSavedA2UI,
  importA2UILibrary,
  inferA2UISurfaceId,
  inferA2UITitle,
  listSavedA2UI,
  renameA2UIComponent,
  resetA2UILibraryCache,
  saveA2UIComponent,
  subscribeA2UILibrary,
} from './a2uiLibrary'

const SAMPLE_PAYLOAD = JSON.stringify({
  version: 'v1.0',
  createSurface: {
    surfaceId: 'research-compare',
    catalogId: HANZO_A2UI_CATALOG_ID,
    root: 'card',
    components: [
      { id: 'card', component: 'Card', title: 'Model Benchmark Comparison', children: ['summary'] },
      { id: 'summary', component: 'Text', text: 'Compare latency and accuracy across runs.' },
    ],
    dataModel: { threshold: 0.9 },
  },
})

const SECOND_PAYLOAD = JSON.stringify({
  version: 'v1.0',
  createSurface: {
    surfaceId: 'budget-slider',
    catalogId: HANZO_A2UI_CATALOG_ID,
    root: 'root',
    components: [
      { id: 'root', component: 'Column', children: ['heading'] },
      { id: 'heading', component: 'Text', text: 'GPU Budget Planner' },
    ],
    dataModel: { budget: 250 },
  },
})

describe('a2uiLibrary workspace store', () => {
  beforeEach(() => {
    localStorage.clear()
    resetA2UILibraryCache()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    resetA2UILibraryCache()
  })

  it('infers surfaceId and title from an A2UI 1.0 payload', () => {
    expect(inferA2UISurfaceId(SAMPLE_PAYLOAD)).toBe('research-compare')
    expect(inferA2UITitle(SAMPLE_PAYLOAD)).toBe('Model Benchmark Comparison')
    expect(inferA2UITitle(SECOND_PAYLOAD)).toBe('GPU Budget Planner')
  })

  it('saves, lists, fetches, updates, renames, and deletes components scoped by workspace', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeA2UILibrary(listener)

    const saved = saveA2UIComponent(
      { payload: SAMPLE_PAYLOAD, sourceConversationId: 'thread:abc' },
      'acme-org',
    )
    expect(saved.name).toBe('Model Benchmark Comparison')
    expect(saved.surfaceId).toBe('research-compare')
    expect(saved.sourceConversationId).toBe('thread:abc')
    expect(listener).toHaveBeenCalledTimes(1)

    // Scoped isolation: another org sees an empty list.
    expect(listSavedA2UI('other-org')).toEqual([])
    expect(listSavedA2UI('acme-org')).toHaveLength(1)
    expect(getSavedA2UI(saved.id, 'acme-org')?.payload).toBe(SAMPLE_PAYLOAD)

    // Update existing by id preserves id and bumps updatedAt.
    const updated = saveA2UIComponent(
      { id: saved.id, payload: SECOND_PAYLOAD },
      'acme-org',
    )
    expect(updated.id).toBe(saved.id)
    expect(updated.payload).toBe(SECOND_PAYLOAD)
    expect(updated.updatedAt).toBeGreaterThan(saved.updatedAt)
    expect(listSavedA2UI('acme-org')).toHaveLength(1)

    // Rename in place.
    const renamed = renameA2UIComponent(saved.id, 'GPU Spend Estimator', 'acme-org')
    expect(renamed?.name).toBe('GPU Spend Estimator')
    expect(getSavedA2UI(saved.id, 'acme-org')?.name).toBe('GPU Spend Estimator')

    // Delete removes the entry and returns false if already gone.
    expect(deleteA2UIComponent(saved.id, 'acme-org')).toBe(true)
    expect(deleteA2UIComponent(saved.id, 'acme-org')).toBe(false)
    expect(listSavedA2UI('acme-org')).toEqual([])

    unsubscribe()
  })

  it('exports and imports JSON bundles while skipping malformed entries', () => {
    const a = saveA2UIComponent({ name: 'Compare Runs', payload: SAMPLE_PAYLOAD }, 'org-a')
    const b = saveA2UIComponent({ name: 'Budget Planner', payload: SECOND_PAYLOAD }, 'org-a')

    const bundle = exportA2UILibrary('org-a')
    const result = importA2UILibrary(bundle, 'org-b')
    expect(result.imported).toBe(2)
    expect(result.skipped).toBe(0)
    expect(listSavedA2UI('org-b').map((c) => c.id).sort()).toEqual([a.id, b.id].sort())

    // Malformed JSON and non-A2UI entries are skipped gracefully.
    expect(importA2UILibrary('{not json', 'org-b')).toMatchObject({ imported: 0, skipped: 1 })
    const mixed = JSON.stringify({
      components: [
        { id: 'bad-empty', name: 'Empty', payload: '' },
        { id: 'bad-not-a2ui', name: 'Plain text', payload: 'hello world' },
        { name: 'Valid Imported', payload: SAMPLE_PAYLOAD },
      ],
    })
    const mixedResult = importA2UILibrary(mixed, 'org-c')
    expect(mixedResult.imported).toBe(1)
    expect(mixedResult.skipped).toBe(2)
    expect(listSavedA2UI('org-c')[0]?.name).toBe('Valid Imported')
  })

  it('survives corrupt localStorage values and storage exceptions without throwing', () => {
    const key = a2uiLibraryStorageKey('corrupt-org')
    localStorage.setItem(key, '{broken-json')
    expect(listSavedA2UI('corrupt-org')).toEqual([])

    localStorage.setItem(key, JSON.stringify({ notAnArray: true }))
    resetA2UILibraryCache()
    expect(listSavedA2UI('corrupt-org')).toEqual([])

    // Private browsing / quota errors on setItem still return the saved object safely.
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError')
    })
    expect(() =>
      saveA2UIComponent({ name: 'Resilient Card', payload: SAMPLE_PAYLOAD }, 'private-org'),
    ).not.toThrow()
  })
})
