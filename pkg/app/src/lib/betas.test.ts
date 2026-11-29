import { describe, expect, it } from 'vitest'
import { BETAS, GROUPS, key, opens } from './betas'

describe('the apps in beta', () => {
  it('names each app once, by a lowercase one-word id', () => {
    const ids = BETAS.map((b) => b.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[a-z0-9][a-z0-9]*$/)
  })

  it('includes all 89 HIP-1418 catalog beta apps and Cyber Alpha', () => {
    const ids = new Set(BETAS.map((b) => b.id))
    const required = [
      'agents', 'models', 'memory', 'search', 'knowledge', 'voice', 'translate',
      'docs', 'sheets', 'slides', 'pdf', 'notes', 'whiteboard', 'forms', 'publish', 'reader',
      'mail', 'calendar', 'contacts', 'tasks', 'drive', 'browser', 'passwords', 'journal', 'budget',
      'image', 'photo', 'vector', 'draw', 'brand', 'fonts', 'assets',
      'film', 'effects', 'clips', 'sound', 'dj', 'animate', 'podcast', 'stream', 'transcribe',
      'editor', 'git', 'api', 'database', 'notebook', 'deploy', 'cloud',
      'auto', 'jobs', 'integrations', 'mods', 'builder', 'monitor', 'approvals', 'scheduler',
      'crm', 'commerce', 'pos', 'marketing', 'campaigns', 'social', 'support', 'booking', 'sales',
      'projects', 'hr', 'recruit', 'legal', 'sign', 'company', 'captable', 'fundraise',
      'accounting', 'finance', 'billing', 'payments', 'treasury', 'insights', 'erp', 'supply', 'data',
      'train', 'eval', '3d', 'cad', 'games', 'simulate', 'maps',
      'cyber',
    ]
    for (const id of required) expect(ids.has(id), `missing beta ${id}`).toBe(true)
  })

  it('puts every app in a group, and every group has one', () => {
    for (const b of BETAS) expect(GROUPS).toContain(b.group)
    for (const g of GROUPS) expect(BETAS.some((b) => b.group === g)).toBe(true)
  })

  it('lists the six creative models, and the next Zen as a preview with no href', () => {
    const creative = BETAS.filter((b) => b.group === 'Creative').map((b) => b.id)
    expect(creative).toEqual(['koma', 'iro', 'mori', 'oto', 'koe', 'uta'])
    const zen = BETAS.find((b) => b.id === 'zen7')
    expect(zen).toMatchObject({ name: 'Zen 7', group: 'Models' })
    expect(zen?.href).toBeUndefined()
  })

  it('has neither Studio nor Flow in BETAS: Design and Flow are primary apps open to every signed-in reader', () => {
    expect(BETAS.some((b) => b.id === 'studio')).toBe(false)
    expect(BETAS.some((b) => b.id === 'flow')).toBe(false)
  })

  it('holds Google Workspace as a private beta in Data, with no href', () => {
    const ws = BETAS.find((b) => b.id === 'workspace')
    expect(ws).toMatchObject({ name: 'Google Workspace', group: 'Data' })
    expect(ws?.href).toBeUndefined()
    expect(opens('workspace', {}, false)).toBe(false)
    expect(opens('workspace', { 'beta.workspace': true }, false)).toBe(true)
  })

  it('opens an app for its switch alone, and every app for a SuperAdmin', () => {
    expect(key('crm')).toBe('beta.crm')
    expect(opens('crm', {}, false)).toBe(false)
    expect(opens('crm', { 'beta.crm': true }, false)).toBe(true)
    expect(opens('erp', { 'beta.crm': true }, false)).toBe(false)
    expect(opens('crm', { beta: true }, false)).toBe(false)
    expect(opens('crm', { 'beta.crm': 'true' as unknown as boolean }, false)).toBe(false)
    expect(opens('crm', {}, true)).toBe(true)
  })

  it('opens a granted app where it lives, over https or an in-app route, and names eSign clearly', () => {
    for (const b of BETAS) if (b.href) expect(b.href).toMatch(/^(https:\/\/|\/)/)
    expect(BETAS.find((b) => b.id === 'sign')).toMatchObject({ name: 'eSign', href: 'https://esign.hanzo.ai' })
  })

  it('points console modules (erp, company, search, models, cloud) to live console.hanzo.ai URLs and tasks to /board', () => {
    const hrefOf = (id: string) => BETAS.find((b) => b.id === id)?.href
    expect(hrefOf('erp')).toBe('https://console.hanzo.ai/erp')
    expect(hrefOf('company')).toBe('https://console.hanzo.ai/company')
    expect(hrefOf('search')).toBe('https://console.hanzo.ai/search')
    expect(hrefOf('models')).toBe('https://console.hanzo.ai/models')
    expect(hrefOf('cloud')).toBe('https://console.hanzo.ai')
    expect(hrefOf('tasks')).toBe('/board')
  })
})
