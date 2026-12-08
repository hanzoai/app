// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { buildLocalZen7PickerEntries, openModelPicker } from './model-picker'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('openModelPicker', () => {
  it('presses Enter on the composer\'s model chip', () => {
    document.body.innerHTML = '<div data-slot="mind"><button data-slot="model-picker"></button></div>'
    const chip = document.querySelector('[data-slot="model-picker"]')!
    let key = ''
    chip.addEventListener('keydown', (e) => (key = (e as KeyboardEvent).key))
    expect(openModelPicker()).toBe(true)
    expect(key).toBe('Enter')
    expect(document.activeElement).toBe(chip)
  })

  it('says so when the page has no composer', () => {
    expect(openModelPicker()).toBe(false)
  })
})

describe('buildLocalZen7PickerEntries', () => {
  const GIB = 1024 * 1024 * 1024

  it('returns all four Zen 7 variants with badges, quant recommendations, and Cyber gate', () => {
    const entries = buildLocalZen7PickerEntries({
      memoryBytes: 32 * GIB,
      accelerator: 'metal',
      installedIds: new Set(['zen7', 'zen7-coder']),
      activeModelId: 'zen7-coder',
      authorizedCyber: false,
    })

    expect(entries.map((e) => e.id)).toEqual(['zen7', 'zen7-mini', 'zen7-coder', 'zen7-cyber'])
    const coder = entries.find((e) => e.id === 'zen7-coder')!
    expect(coder.installed).toBe(true)
    expect(coder.active).toBe(true)
    expect(coder.locked).toBe(false)
    expect(coder.recommendedQuant?.quantization).toBe('AFQ4')
    expect(coder.badges).toContain('Streaming Reasoning')
    expect(coder.badges).toContain('Tool Calling')
    expect(coder.badges).toContain('Neural Memory · ZMDB v2')
    expect(coder.badges).toContain('Adaptive MTP-2 · DFlash2 opt-in')
    expect(coder.badges).toContain('SHA-256 Rollback')

    const cyber = entries.find((e) => e.id === 'zen7-cyber')!
    expect(cyber.releaseStage).toBe('private-alpha')
    expect(cyber.authorizedOnly).toBe(true)
    expect(cyber.locked).toBe(true)
    expect(cyber.badges).toContain('Private Alpha')
    expect(cyber.badges).toContain('Kai/Nio Authorized')
  })
})
