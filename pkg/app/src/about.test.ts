import { describe, expect, test } from 'vitest'
import { ABOUT, about } from './about'
import { TEAM } from './team'

const text = about('Hanzo', TEAM)

describe('what Chat tells the model about the app', () => {
  test('names every agent with its role and what it owns, the leads apart from the rest (issue 441)', () => {
    for (const one of TEAM) expect(text).toContain(`- ${one.name} (${one.role}): ${one.owns}`)
    const leads = text.indexOf('These lead the team')
    const rest = text.indexOf('These can also run on their own')
    expect(leads).toBeGreaterThan(0)
    expect(rest).toBeGreaterThan(leads)
    for (const one of TEAM) {
      const at = text.indexOf(`- ${one.name} (`)
      expect(one.lead ? at > leads && at < rest : at > rest).toBe(true)
    }
    // The ones zeekay asked about, by name.
    for (const name of ['Dev', 'Des', 'Vi']) expect(text).toContain(`- ${name} (`)
  })

  test('answers the product question rather than refusing it (issue 441)', () => {
    expect(text).toMatch(/^You are answering in Hanzo Chat\./)
    expect(text).toContain('never say you have no access to it')
  })

  test('calls the place a page opens the Preview, and nothing else (issue 443)', () => {
    expect(text).toContain('Call that place "the Preview"')
    expect(text).toContain('Never send the person to a panel, tab or button by any other name')
    expect(text).not.toMatch(/Output panel/)
  })

  test('asks before a large build nobody described (issue 442)', () => {
    expect(text).toContain('Ask one or two short questions first')
    expect(text).toMatch(/what it is for, who it is for, or what it should contain/)
  })

  test('speaks of the host by its own name', () => {
    expect(about('Hanzo Team', TEAM)).toMatch(/^You are answering in Hanzo Team Chat\./)
    expect(ABOUT).toBe('about')
  })

  test('teaches Chat and Research to emit on-demand A2UI 1.0 surfaces with the 19 @hanzo/ui catalog components', () => {
    expect(text).toContain('INTERACTIVE UI (A2UI).')
    expect(text).toContain('```a2ui')
    expect(text).toContain('"version":"v1.0"')
    expect(text).toContain('createSurface')
    expect(text).toContain('https://hanzo.ai/a2ui/catalog/v1')
    expect(text).toContain('"@path"')
    expect(text).toContain('action: { event: { name, context } }')
    expect(text).toContain('Do not emit A2UI for trivial one-line answers')
    expect(text).toContain('in the Preview')
    for (const component of [
      'Card',
      'Column',
      'Row',
      'List',
      'Tabs',
      'Modal',
      'Divider',
      'Text',
      'Image',
      'Icon',
      'Badge',
      'Progress',
      'Button',
      'TextField',
      'DateTimeInput',
      'CheckBox',
      'Switch',
      'ChoicePicker',
      'Slider',
    ]) {
      expect(text).toContain(component)
    }
  })
})
