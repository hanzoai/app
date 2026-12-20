import { api } from '../lib/api'
import { bearer } from '../lib/session'

export const types = {
  'cms.Post': 'Post', 'cms.Page': 'Page', 'cms.Article': 'Article',
  'marketing.Campaign': 'Campaign', 'marketing.Asset': 'Asset', 'marketing.SocialPost': 'Social post',
}
export type Kind = keyof typeof types
export const labels = {
  draft: 'Draft', in_review: 'In review', approved: 'Approved',
  queued: 'Queued', published: 'Published', archived: 'Archived',
}
export type State = keyof typeof labels
export type Graph = { states: State[]; initial: State; live: State; transitions: Record<State, State[]> }
export type Item = {
  doctype: Kind; name: string; title: string; project?: string; updatedAt: number
  status: State; scheduleAt?: string; publishedAt?: string
}
export type Doc = Record<string, unknown>
type Receipt = {
  name: string; doctype: Kind; from: State; to: State
  distribution?: { status: string; results?: { channel: string; status: string; error?: string }[] }
  storefront?: { status: string }
}
export const maxRows = 1000
export const cms = (kind: Kind) => kind.startsWith('cms.')
export const fieldOf = (kind: Kind) => cms(kind) ? 'body' : kind === 'marketing.Campaign' ? 'brief' : 'caption'

function segment(value: string) {
  if (!value || value === '.' || value === '..' || /[/\\]/.test(value)) throw Error('Invalid document name.')
  return encodeURIComponent(value)
}

async function request<T>(org: string, path: string, signal: AbortSignal, method = 'GET', body?: Doc): Promise<T> {
  const token = bearer()
  if (!org || !token) throw Error('Sign in and select a workspace to open the queue.')
  const res = await fetch(api() + '/v1/' + path, {
    method, signal, cache: 'no-store', redirect: 'error',
    headers: { Accept: 'application/json', Authorization: 'Bearer ' + token, 'X-Org-Id': org,
      ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const message = [data?.error?.message, data?.message, data?.detail, data?.error].find(x => typeof x === 'string' && x)
    throw Error(message || (res.status === 403 ? 'An editor role is required in this workspace.' : 'Content request failed (' + res.status + ').'))
  }
  if (!data || typeof data !== 'object') throw Error('Invalid content response. Refresh to check the saved state.')
  return data
}

export async function queue(org: string, signal: AbortSignal) {
  const [graph, { data }] = await Promise.all([
    request<Graph>(org, 'content/lifecycle', signal),
    request<{ data: Item[] }>(org, 'content/board?limit=' + maxRows, signal),
  ])
  if (!Array.isArray(graph.states) || graph.initial !== 'draft' || graph.live !== 'published'
    || !graph.states.every(s => Object.hasOwn(labels, s) && Array.isArray(graph.transitions?.[s])
      && graph.transitions[s].every(to => graph.states.includes(to)))
    || !Array.isArray(data) || data.some(r => !r || !Object.hasOwn(types, r.doctype) || typeof r.name !== 'string'
      || !r.name || !graph.states.includes(r.status) || !Number.isFinite(r.updatedAt))) {
    throw Error('The editorial board or its workflow is incomplete. Refresh to try again.')
  }
  return { graph, items: data }
}

export function stateOf(doc: Doc) {
  return doc.editorial_state || (doc.status === 'Published' ? 'published' : doc.status === 'Draft' ? 'draft' : doc.status)
}
export async function read(org: string, item: Item, signal: AbortSignal) {
  const doc = await request<Doc>(org, 'framework/' + item.doctype + '/' + segment(item.name), signal)
  if (doc.name !== item.name || doc.doctype !== item.doctype || stateOf(doc) !== item.status || doc.updatedAt !== item.updatedAt) {
    throw Error('This item has changed. Refresh the queue and reopen it.')
  }
  return doc
}

// Framework PUT replaces the complete document. Keep every unedited content field.
export function draftBody(doc: Doc, patch: Record<string, string>) {
  const copy = { ...doc }
  for (const key of ['name', 'doctype', 'docstatus', 'createdAt', 'updatedAt']) delete copy[key]
  return { ...copy, ...patch }
}

export async function save(org: string, kind: Kind, patch: Record<string, string>, signal: AbortSignal, item?: Item, original?: Doc) {
  if (!patch.title?.trim()) throw Error('Add a title before saving.')
  if (item) {
    if (kind !== item.doctype || item.status !== 'draft' || !original) throw Error('Only a draft can be edited.')
    await checkCurrent(org, item, original, signal)
  }
  const path = 'framework/' + kind + (item ? '/' + segment(item.name) : '')
  const body = item ? draftBody(original!, patch) : patch
  const result = await request<Doc>(org, path, signal, item ? 'PUT' : 'POST', body)
  if (result.doctype !== kind || !result.name || (item && result.name !== item.name) || stateOf(result) !== 'draft') {
    throw Error('Draft save was not confirmed. Refresh the queue to check.')
  }
  return result
}

async function checkCurrent(org: string, item: Item, original: Doc, signal: AbortSignal) {
  const current = await read(org, item, signal)
  if (JSON.stringify(current) !== JSON.stringify(original)) throw Error('Another editor changed this item. Refresh before continuing.')
}

export function due(item: Item, now = Date.now()) {
  return item.status === 'queued' && (!item.scheduleAt || Date.parse(item.scheduleAt) <= now)
}

export function schedule(local: string) {
  const date = new Date(local)
  if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) throw Error('Choose a future time or clear the date.')
  return date.toISOString()
}

export async function move(org: string, graph: Graph, item: Item, original: Doc, to: State, local: string, signal: AbortSignal) {
  if (!graph.transitions[item.status].includes(to)) throw Error('This change is unavailable.')
  if (item.status === 'queued' && to === graph.live && !due(item)) throw Error('The scheduled publication time has not arrived.')
  const body: Doc = { to }
  if (to === 'queued' && local) body.scheduleAt = schedule(local)
  await checkCurrent(org, item, original, signal)
  const result = await request<Receipt>(org, 'content/' + item.doctype + '/' + segment(item.name) + '/transition', signal, 'POST', body)
  if (result.name !== item.name || result.doctype !== item.doctype || result.to !== to) {
    throw Error('Transition was not confirmed. Refresh the queue before retrying.')
  }
  return result
}

export function outcome(r: Receipt) {
  const message = [r.from === r.to ? 'Already ' + labels[r.to].toLowerCase() : labels[r.to], r.name]
  if (r.distribution) {
    message.push('Distribution ' + r.distribution.status.replaceAll('_', ' '))
    for (const row of r.distribution.results || []) message.push([row.channel, row.status, row.error].filter(Boolean).join(' — '))
  }
  if (r.storefront) message.push('Storefront ' + r.storefront.status.replaceAll('_', ' '))
  return message.join(' · ')
}
