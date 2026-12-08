import { describe, expect, test } from 'vitest'
import { LOCAL_ZEN7_MODEL_IDS, isZen7ModelId, modelName, orgDisplayName } from './models'

describe('Zen 7 Local Private AI model naming & registry helpers', () => {
  test('exposes all four Zen 7 variant ids and display names', () => {
    expect(LOCAL_ZEN7_MODEL_IDS).toEqual(['zen7', 'zen7-mini', 'zen7-coder', 'zen7-cyber'])
    expect(modelName({ id: 'zen7' })).toBe('Zen 7')
    expect(modelName({ id: 'zen7-mini' })).toBe('Zen 7 Mini')
    expect(modelName({ id: 'zen7-coder' })).toBe('Zen 7 Coder')
    expect(modelName({ id: 'zen7-cyber' })).toBe('Zen 7 Cyber')
    expect(modelName({ id: 'zenlm/zen7-coder' })).toBe('Zen 7 Coder')
  })

  test('identifies Zen 7 ids and org display names cleanly', () => {
    expect(isZen7ModelId('zen7')).toBe(true)
    expect(isZen7ModelId('zen7-cyber')).toBe(true)
    expect(isZen7ModelId('zenlm/zen7-mini')).toBe(true)
    expect(isZen7ModelId('openai/gpt-5')).toBe(false)
    expect(orgDisplayName('zenlm')).toBe('Hanzo Zen')
  })
})
