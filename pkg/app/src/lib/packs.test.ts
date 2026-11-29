import { describe, expect, test } from 'vitest'
import { BETAS } from './betas'
import { betaOf, missing, moduleOf, PACKS, stateOf, type Member } from './packs'

const crm: Member = { role: 'Customers and deals', opens: { beta: 'crm', module: 'crm' } }
const cms: Member = { role: 'Content', opens: { beta: 'cms' } }
const cal: Member = { role: 'Your schedule', opens: { place: 'cal' } }

describe('the starter packs', () => {
  test('are Personal (calendar, tasks, documents) then Business (CRM, content, analytics, operations)', () => {
    expect(PACKS.map((p) => p.id)).toEqual(['personal', 'business'])
    expect(PACKS[0].members.map((m) => m.opens)).toEqual([{ place: 'cal' }, { place: 'tasks' }, { place: 'drive' }])
    expect(PACKS[1].members.map((m) => ('beta' in m.opens ? m.opens.beta : null))).toEqual(['crm', 'cms', 'analytics', 'erp'])
  })

  test('name only apps that exist: every hosted member is a row of BETAS', () => {
    for (const pack of PACKS)
      for (const m of pack.members)
        if ('beta' in m.opens) {
          const id = m.opens.beta
          expect(BETAS.some((b) => b.id === id), id).toBe(true)
          expect(betaOf(id)?.id, id).toBe(id)
        }
    expect(betaOf('nothing')).toBeUndefined()
  })

  test('the CRM is the org Base crm module (HIP-1120), not a store of its own', () => {
    expect(moduleOf(crm)).toBe('crm')
    expect(moduleOf(cms)).toBeUndefined()
    expect(moduleOf(cal)).toBeUndefined()
  })
})

describe('a member state', () => {
  const offered = [{ name: 'crm', title: 'CRM', description: '', installed: false }]
  const installed = [{ name: 'crm', title: 'CRM', description: '', installed: true }]

  test('waits for the answer it needs rather than guessing', () => {
    expect(stateOf(cal, null, null)).toEqual({ kind: 'waiting' })
    expect(stateOf(crm, true, null)).toEqual({ kind: 'waiting' })
  })

  test('an app with nothing to install is ready once the reader may open it, and locked when not', () => {
    expect(stateOf(cal, true, null)).toEqual({ kind: 'ready' })
    expect(stateOf(cms, true, { error: 'unused' })).toEqual({ kind: 'ready' })
    expect(stateOf(cal, false, null)).toEqual({ kind: 'locked' })
  })

  test('an app on Base is installable while its module is offered and absent, ready once installed', () => {
    expect(stateOf(crm, true, offered)).toEqual({ kind: 'install', module: 'crm' })
    expect(stateOf(crm, true, installed)).toEqual({ kind: 'ready' })
  })

  test('a locked app on Base is locked whatever its module says', () => {
    expect(stateOf(crm, false, installed)).toEqual({ kind: 'locked' })
  })

  test('a Base that failed or does not offer the module says why, never ready', () => {
    expect(stateOf(crm, true, { error: 'Base is not running…' })).toEqual({ kind: 'unavailable', why: 'Base is not running…' })
    expect(stateOf(crm, true, []).kind).toBe('unavailable')
  })

  test('a member Base refuses the module list can still open an app they may open, told only an admin can check it', () => {
    const state = stateOf(crm, true, { error: 'Only an admin…', admin: true })
    expect(state.kind).toBe('ready')
    expect(state.kind === 'ready' && state.unchecked).toBe('Only an admin of this organization can check whether it is set up.')
    // …and an app they may not open stays locked.
    expect(stateOf(crm, false, { error: 'Only an admin…', admin: true })).toEqual({ kind: 'locked' })
  })

  test('access that could not be read says so, never locked or ready', () => {
    expect(stateOf(cal, { error: 'Could not be read.' }, null)).toEqual({ kind: 'unavailable', why: 'Could not be read.' })
  })

  test('what a pack still needs is each missing module once, so setting it up twice installs nothing', () => {
    const before = [stateOf(crm, true, offered), stateOf(crm, true, offered), stateOf(cms, true, offered)]
    expect(missing(before)).toEqual(['crm'])
    expect(missing([stateOf(crm, true, installed), stateOf(cms, true, installed)])).toEqual([])
  })
})
