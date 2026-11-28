// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HANZO_A2UI_CATALOG_ID } from '@hanzo/ui/a2ui'
import { mount, tap, type Mounted } from '../vitest.real'

vi.mock('./lib/local-fs', () => ({
  readLocalFile: vi.fn(),
  writeLocalFile: vi.fn(async () => {}),
}))

import { readLocalFile } from './lib/local-fs'
import { Editor } from './Editor'

let mounted: Mounted | null = null

afterEach(async () => {
  if (mounted) {
    await mounted.done()
    mounted = null
  }
  vi.clearAllMocks()
})

const SAMPLE_A2UI = JSON.stringify({
  version: 'v1.0',
  createSurface: {
    surfaceId: 'eval-card',
    catalogId: HANZO_A2UI_CATALOG_ID,
    root: 'card',
    dataModel: { temperature: 0.7 },
    components: [
      { id: 'card', component: 'Card', title: 'Eval Tuner', children: ['temp', 'run-btn'] },
      {
        id: 'temp',
        component: 'Slider',
        label: 'Temperature',
        min: 0,
        max: 1,
        step: 0.1,
        value: { '@path': '/temperature' },
      },
      {
        id: 'run-btn',
        component: 'Button',
        label: 'Run Eval',
        primary: true,
        action: { event: { name: 'run_eval', context: { temperature: { '@path': '/temperature' } } } },
      },
    ],
  },
})

function setTextareaValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  setter?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

describe('Editor A2UI split preview and TSX view', () => {
  it('shows Split Preview and TSX toggles for .a2ui.jsonl files and live-updates preview and TSX on edit', async () => {
    vi.mocked(readLocalFile).mockResolvedValue(SAMPLE_A2UI)
    mounted = await mount()
    await mounted.draw(<Editor filePath="/workspace/eval.a2ui.jsonl" onClose={vi.fn()} />)
    await act(async () => {
      await Promise.resolve()
    })

    const previewToggle = mounted.box.querySelector<HTMLButtonElement>('[data-slot="editor-a2ui-preview-toggle"]')
    const tsxToggle = mounted.box.querySelector<HTMLButtonElement>('[data-slot="editor-a2ui-tsx-toggle"]')
    expect(previewToggle).not.toBeNull()
    expect(tsxToggle).not.toBeNull()

    // Auto-opens Split Preview for .a2ui.jsonl
    expect(mounted.box.querySelector('[data-slot="editor-a2ui-pane"]')).not.toBeNull()
    expect(mounted.box.querySelector('[data-slot="a2ui-surface"]')).not.toBeNull()
    expect(mounted.box.textContent).toContain('Eval Tuner')

    // Trigger action in live preview -> displays action readout
    const runBtn = mounted.box.querySelector<HTMLButtonElement>('[data-slot="a2ui-button"]')
    expect(runBtn).not.toBeNull()
    await tap(runBtn!)
    expect(mounted.box.querySelector('[data-slot="editor-a2ui-last-action"]')?.textContent).toContain('run_eval')

    // Toggle to TSX view -> renders compiled @hanzo/ui TSX
    await tap(tsxToggle!)
    const tsxEl = mounted.box.querySelector('[data-slot="editor-a2ui-tsx-code"]')
    expect(tsxEl?.textContent).toContain("from '@hanzo/ui'")
    expect(tsxEl?.textContent).toContain('export function Eval(')
    expect(tsxEl?.textContent).toContain('Eval Tuner')

    // Live-edit the JSONL in the editor textarea -> TSX updates immediately
    const textarea = mounted.box.querySelector<HTMLTextAreaElement>('[data-slot="editor-textarea"]')
    expect(textarea).not.toBeNull()
    await act(async () => {
      setTextareaValue(textarea!, SAMPLE_A2UI.replace('Eval Tuner', 'Updated Eval Tuner'))
    })
    expect(mounted.box.querySelector('[data-slot="editor-a2ui-tsx-code"]')?.textContent).toContain(
      'Updated Eval Tuner',
    )
  })

  it('keeps non-A2UI files free of A2UI toggles', async () => {
    vi.mocked(readLocalFile).mockResolvedValue('export const answer = 42\n')
    mounted = await mount()
    await mounted.draw(<Editor filePath="/workspace/index.ts" onClose={vi.fn()} />)
    await act(async () => {
      await Promise.resolve()
    })

    expect(mounted.box.querySelector('[data-slot="editor-a2ui-toggles"]')).toBeNull()
    expect(mounted.box.querySelector('[data-slot="editor-a2ui-pane"]')).toBeNull()
  })
})
