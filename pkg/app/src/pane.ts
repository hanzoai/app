'use client'

// What a conversation is holding for its next message, PER CONVERSATION: the
// files on their way to the workspace and why any were refused. The panel's
// tabs are @hanzo/build's (`useDeck`), kept per conversation under the same key
// (`conversation`).
//
// The store lives outside React for the reason `open.ts` gives: the router
// mounts the apps, so anything kept inside one is destroyed by a route change.
// It is NOT written down: a file picked off the reader's own disk is an object
// URL, which the browser revokes with the document that minted it, so a kept
// row would come back as a name pointing at nothing.
//
// ONE WAY IN FOR A FILE. The composer's paperclip, a drop on the pane, a paste
// into the field and the Sources tab's `+` all call `hold`, so a file goes up by
// one road (`lib/files`: straight to the org's workspace, in parts when it is
// large), shows as a chip over the field and a row under Sources at once, and
// goes with the next message by reference. Sending spends what is held; from
// then on the turn itself is the record Sources reads.

import { useCallback, useSyncExternalStore } from 'react'
import { localRead } from './lib/local'
import { where } from './where'
import { DRAFTS, ORG, org, subject } from './lib/session'
import { chatKey, follow, pool, register, settled, upload, workspace, type Api, type WorkFile } from './lib/files'

/**
 * A file put into this conversation, on its way to the workspace or already
 * there, waiting to go with the next message.
 *
 * `href` is an object URL and is the reason this is never written down. A name
 * and a size are the file system's, or the workspace file's, never a guess.
 */
export interface Held {
  id: string
  name: string
  size: number
  /** The browser's type for it, or '' where it could not tell from the name. */
  type: string
  /** An object URL over the bytes on this machine; '' for a file taken from Drive. */
  href: string
  /** Sending its bytes, then the index's own word for how far it has got. */
  state: 'uploading' | WorkFile['status']
  /** The fraction of the bytes the store holds, while uploading. */
  sent: number
  /** The workspace file, once the upload landed and was registered. */
  file?: WorkFile
  /** Why it failed, in the reader's words. */
  error?: string
  /** Signed out on a host with its own engine: what was read from the file in this window (it is never uploaded). */
  read?: { text: string } | { image: string }
}

/** What carries a file: the client that reaches the platform, and the org whose workspace it lands in. */
export interface Via {
  api: Api
  org: string | null
}

/** What one conversation holds for its next message. */
export interface Pane {
  held: Held[]
  /** Why the last files offered were refused, in the reader's words, or null. */
  refused: string | null
}

/** A pane nobody has touched. Shared, and never mutated — see `EMPTY` in
 *  `open.ts` for why a fresh object per read is an infinite render. */
const BARE: Pane = { held: [], refused: null }

/**
 * The conversation a pane belongs to.
 *
 * THREE FIELDS AND NOT ONE, because `open.ts` already refuses to conflate them:
 * a channel is keyed by where it lives, a thread is a conversation the org has
 * recorded, and an agent is who you are talking to before a thread exists.
 * Prefixed so a channel called `x` and a thread called `x` cannot land on one
 * entry. `new` is a conversation nobody has spoken in yet.
 */
export function conversation(open: {
  channel: string | null
  thread: string | null
  agent: string | null
}): string {
  if (open.channel) return `channel:${open.channel}`
  if (open.thread) return `thread:${open.thread}`
  if (open.agent) return `agent:${open.agent}`
  return 'new'
}

const live = new Map<string, Pane>()

const listeners = new Set<() => void>()

function announce(): void {
  for (const l of listeners) l()
}

function subscribe(l: () => void): () => void {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

const read = (key: string): Pane => live.get(key) ?? BARE

/** What conversation `key` holds right now; `usePane` is the same read as a hook. */
export const paneOf = read

/** The server renders nothing held, so every pane starts bare there. */
const onServer = (): Pane => BARE

function write(key: string, next: Pane): void {
  live.set(key, next)
  announce()
}

/** Applies a change to one conversation's pane. */
function edit(key: string, change: (was: Pane) => Pane): void {
  write(key, change(read(key)))
}

let minted = 0
const mint = (prefix: string) => `${prefix}${Date.now().toString(36)}${(minted++).toString(36)}`

// THE WORKSPACE FILES THIS DOCUMENT HAS SEEN, by id, as the index last said.
// A chip over the field and a chip in a sent turn read one record, so a file
// that finishes indexing after the message went shows ready in both.
const files = new Map<string, WorkFile>()
const fileListeners = new Set<() => void>()

function know(f: WorkFile): void {
  files.set(f.id, f)
  for (const l of fileListeners) l()
}

/** The workspace file `id` as the index last said, or undefined until it has. */
export function useWorkFile(id: string | undefined): WorkFile | undefined {
  return useSyncExternalStore(
    (l) => {
      fileListeners.add(l)
      return () => {
        fileListeners.delete(l)
      }
    },
    () => (id ? files.get(id) : undefined),
    () => undefined,
  )
}

// THE BYTES ON THIS MACHINE, by the workspace file they became. `spend` leaves a
// held file's object URL standing, so a turn that carried a picture draws it
// from here with no request, for as long as this document lives. A reload ends
// it, and the turn reads the workspace's copy instead.
const local = new Map<string, string>()

/** The object URL over workspace file `id`'s bytes on this machine, or '' where this document never held them. */
export const localOf = (id: string): string => local.get(id) ?? ''

// Each held file's upload, by held id: what stops it, and what it settles to.
const carrying = new Map<string, { stop: AbortController; done: Promise<WorkFile | null> }>()

// The bytes each held file was picked from, by held id, so a failed upload can go up again.
const sources = new Map<string, File>()

/** How many files go up at once; each large one also sends several parts at once. */
const FILES_AT_ONCE = 3

function patch(key: string, id: string, fields: Partial<Held>): void {
  edit(key, (was) => {
    const at = was.held.findIndex((h) => h.id === id)
    if (at < 0) return was
    const held = was.held.slice()
    held[at] = { ...held[at], ...fields }
    return { ...was, held }
  })
}

const fromFile = (f: WorkFile): Partial<Held> => ({ state: f.status, sent: 1, file: f, error: f.status === 'failed' || f.status === 'stored' ? f.error : undefined })

/** Watches a workspace file until its ingest settles, keeping every chip that names it current. */
function watch(api: Api, f: WorkFile, key?: string, id?: string): void {
  know(f)
  if (settled(f)) return
  void follow(api, f.id, (seen) => {
    know(seen)
    if (key && id) patch(key, id, fromFile(seen))
  }).catch(() => {})
}

/**
 * Takes files into this conversation: each goes straight to the org's
 * workspace — in parts when it is large, several at once — is registered with
 * the index, and is followed through its stages. Nothing is refused for its
 * size or its kind: a file the index cannot read is still kept, and says why.
 */
export async function hold(key: string, list: readonly File[], via: Via): Promise<void> {
  if (!list.length) return
  // Signed out, a host with its own engine reads the files here; nothing goes up.
  const here = !via.org && Boolean(where().local)
  if (!via.org && !here) {
    edit(key, (was) => ({ ...was, refused: 'Sign in to attach files: they are kept in your workspace Drive.' }))
    return
  }
  const taken: Held[] = list.map((file) => ({
    id: mint('h'),
    name: file.name,
    size: file.size,
    type: file.type,
    href: URL.createObjectURL(file),
    state: 'uploading',
    sent: 0,
  }))
  edit(key, (was) => ({ ...was, held: [...was.held, ...taken], refused: null }))
  if (here) {
    taken.forEach((h, i) => reads.set(h.id, readHere(key, h, list[i])))
    return
  }
  const org = via.org
  if (!org) return
  taken.forEach((h, i) => sources.set(h.id, list[i]))
  const jobs = taken.map((h, i) => {
    const stop = new AbortController()
    let land!: (f: WorkFile | null) => void
    const done = new Promise<WorkFile | null>((r) => (land = r))
    carrying.set(h.id, { stop, done })
    return { h, file: list[i], stop, land }
  })
  await pool(jobs, FILES_AT_ONCE, async ({ h, file, stop, land }) => land(await transfer(key, h, file, org, via, stop)))
}

// The files read in this window, by held id: what a send waits on (`readLocal`).
const reads = new Map<string, Promise<Held['read']>>()

/** Reads one file in this window as a picture or as text; a file it cannot read fails in place, with why. */
async function readHere(key: string, h: Held, file: File): Promise<Held['read']> {
  const how = localRead(file)
  if (how !== 'image' && how !== 'text') return patch(key, h.id, { state: 'failed', error: how }), undefined
  try {
    const read =
      how === 'text'
        ? { text: await file.text() }
        : {
            image: await new Promise<string>((resolve, reject) => {
              const reader = new FileReader()
              reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
              reader.onerror = () => reject(new Error(`Could not read ${file.name}`))
              reader.readAsDataURL(file)
            }),
          }
    local.set(h.id, h.href)
    patch(key, h.id, { state: 'ready', sent: 1, read })
    return read
  } catch (e) {
    patch(key, h.id, { state: 'failed', error: (e as Error)?.message || `${file.name} could not be read.` })
    return undefined
  }
}

/** What was read from a file held here, once it has been; undefined when it could not be read. */
export function readLocal(h: Held): Promise<Held['read']> {
  return h.read ? Promise.resolve(h.read) : (reads.get(h.id) ?? Promise.resolve(undefined))
}

/**
 * One file's way to the workspace: upload, register, follow. It lands as the
 * workspace file, or fails in place with the reason on its chip (`Held.error`).
 */
async function transfer(key: string, h: Held, file: File, org: string, via: Via, stop: AbortController): Promise<WorkFile | null> {
  try {
    if (stop.signal.aborted) return null
    const bucket = await workspace(via.api, org)
    const objectKey = chatKey(file)
    await upload(via.api, bucket, objectKey, file, (sent) => patch(key, h.id, { sent }), stop.signal)
    const got = await register(via.api, bucket, objectKey)
    local.set(got.id, h.href)
    patch(key, h.id, fromFile(got))
    watch(via.api, got, key, h.id)
    return got
  } catch (e) {
    if (!stop.signal.aborted) patch(key, h.id, { state: 'failed', error: (e as Error)?.message || `${file.name} did not upload.` })
    return null
  }
}

/** Whether a failed file can go up again: its bytes are still on this machine. */
export const retryable = (id: string): boolean => sources.has(id)

/** Sends a failed file up again from the bytes the reader picked, in place on its chip. */
export async function retry(key: string, id: string, via: Via): Promise<void> {
  const file = sources.get(id)
  const was = read(key).held.find((h) => h.id === id)
  if (!file || !via.org || was?.state !== 'failed') return
  const stop = new AbortController()
  let land!: (f: WorkFile | null) => void
  const done = new Promise<WorkFile | null>((r) => (land = r))
  carrying.set(id, { stop, done })
  patch(key, id, { state: 'uploading', sent: 0, error: undefined })
  land(await transfer(key, was, file, via.org, via, stop))
}

/**
 * Puts files already in the workspace into this conversation — Drive's "Ask in
 * chat". Nothing is uploaded; each is followed if its ingest has not settled.
 */
export function attach(key: string, list: readonly WorkFile[], via: Via): void {
  const taken: Held[] = list.map((f) => ({ id: mint('h'), name: f.name, size: f.size, type: f.type, href: '', state: f.status, sent: 1, file: f }))
  edit(key, (was) => ({ ...was, held: [...was.held.filter((h) => !list.some((f) => f.id === h.file?.id)), ...taken], refused: null }))
  taken.forEach((h) => {
    carrying.set(h.id, { stop: new AbortController(), done: Promise.resolve(h.file ?? null) })
    if (h.file) watch(via.api, h.file, key, h.id)
  })
}

/** The workspace file a held file became, once its upload settles; null when it did not. */
export function landed(h: Held): Promise<WorkFile | null> {
  if (h.file) return Promise.resolve(h.file)
  return carrying.get(h.id)?.done ?? Promise.resolve(null)
}

/**
 * Asks for files and holds what is given.
 *
 * The picker is the browser's, minted and dropped per press rather than kept as
 * a hidden input in the markup: a menu row is not a form control, and an
 * `<input type=file>` parked in the tree is one more thing for a screen reader
 * to walk past.
 */
export function take(key: string, via: Via): void {
  if (typeof document === 'undefined') return
  const ask = document.createElement('input')
  ask.type = 'file'
  ask.multiple = true
  ask.onchange = () => void hold(key, Array.from(ask.files ?? []), via)
  ask.click()
}

/**
 * Hands over everything held to go with a message, and lets go of it.
 *
 * The turn carries each file by reference from here. The object URLs are left
 * standing, so a tab already open on one keeps showing it, and an upload still
 * running keeps running: the turn names the file it lands as.
 */
export function spend(key: string): Held[] {
  const was = read(key)
  if (!was.held.length && !was.refused) return []
  write(key, { ...was, held: [], refused: null })
  for (const h of was.held) (sources.delete(h.id), reads.delete(h.id))
  return was.held
}

/** Lets go of a file: stops its upload if it is still going, and drops the handle the browser minted. */
export function drop(key: string, id: string): void {
  edit(key, (was) => {
    const going = was.held.find((h) => h.id === id)
    if (!going) return was
    carrying.get(id)?.stop.abort()
    carrying.delete(id)
    reads.delete(id)
    sources.delete(id)
    if (going.href) {
      if (going.file) local.delete(going.file.id)
      URL.revokeObjectURL(going.href)
    }
    return { ...was, held: was.held.filter((h) => h.id !== id) }
  })
}

/** This conversation's pane, and it alone — a change to another redraws nothing
 *  here, because the snapshot returned is that key's own object. */
export function usePane(key: string): Pane {
  return useSyncExternalStore(
    subscribe,
    () => read(key),
    onServer,
  )
}

// WHAT IS TYPED AND NOT YET SENT, PER CONVERSATION, kept outside React for the
// reason the rest of this file is: the router mounts the apps, so a draft held in
// the composer's own state is destroyed when the reader goes to Dev and comes
// back. It has its own listeners so a keystroke redraws the field and nothing
// that only reads the held files.
//
// IT IS WRITTEN DOWN FOR THIS TAB, because switching workspace reloads the page
// (the org menus `pick`, then reload), and a draft held only here was lost on
// every switch. Each is the person's and the workspace's own — `DRAFTS` +
// subject:org:conversation — so another workspace never sees it and coming back
// finds it; `own` (lib/session) clears them when the person changes or signs
// out. sessionStorage, not localStorage: unsent words stay with the tab they were
// typed in. Until both the person and the workspace are known (signed out, or a
// reader of several organizations who has not picked one yet) a draft is kept
// here only, and is carried onto its shelf once they are.
/** Each draft by its shelf, so a switch that does not reload (OrgSwitcher) shows the new workspace's own. */
const drafts = new Map<string, string>()
const draftListeners = new Set<() => void>()

let lastWho: string | undefined

const tab = (): Storage | null => {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    return null
  }
}

/** Sweeps any earlier person's drafts even on a host that did not call `own()`. */
function sweepOther(who: string | undefined): void {
  if (!who || who === lastWho) return
  lastWho = who
  const mine = `${DRAFTS}${who}:`
  for (const k of drafts.keys()) if (k.startsWith(DRAFTS) && !k.startsWith(mine)) drafts.delete(k)
  try {
    const store = tab()
    if (!store) return
    for (const k of Object.keys(store)) if (k.startsWith(DRAFTS) && !k.startsWith(mine)) store.removeItem(k)
  } catch {
    /* A tab that cannot store kept nothing to remove. */
  }
}

/** Where conversation `key`'s draft is kept: written down once person and workspace are known. */
function shelf(key: string): { at: string; kept: boolean } {
  const who = subject()
  sweepOther(who)
  const space = org()
  return who && space ? { at: `${DRAFTS}${who}:${space}:${key}`, kept: true } : { at: `:${key}`, kept: false }
}

/** The draft typed into conversation `key`, or '' where there is none. */
export const draftOf = (key: string): string => {
  const { at, kept } = shelf(key)
  if (!drafts.has(at) && kept) {
    // Typed before the person and workspace settled: it moves onto its shelf now.
    const early = drafts.get(`:${key}`)
    const found = early ?? tab()?.getItem(at) ?? ''
    if (early) drafts.delete(`:${key}`)
    if (found) put(at, found, true)
  }
  return drafts.get(at) ?? ''
}

function put(at: string, next: string, kept: boolean): void {
  if (next) drafts.set(at, next)
  else drafts.delete(at)
  if (!kept) return
  try {
    if (next) tab()?.setItem(at, next)
    else tab()?.removeItem(at)
  } catch {
    /* A tab that cannot store keeps the draft in memory, as before. */
  }
}

/** Sets conversation `key`'s draft; an empty one is forgotten, here and in the tab. */
export function setDraft(key: string, next: string): void {
  if (next === draftOf(key)) return
  const { at, kept } = shelf(key)
  put(at, next, kept)
  for (const l of draftListeners) l()
}

/** A conversation's draft and the way to change it, as `useState` gives them. */
export function useDraft(key: string): [string, (next: string | ((was: string) => string)) => void] {
  const draft = useSyncExternalStore(
    (l) => {
      // A workspace picked without a reload shows that workspace's draft at once.
      draftListeners.add(l)
      window.addEventListener(ORG, l)
      return () => {
        draftListeners.delete(l)
        window.removeEventListener(ORG, l)
      }
    },
    () => draftOf(key),
    () => '',
  )
  const set = useCallback((next: string | ((was: string) => string)) => setDraft(key, typeof next === 'function' ? next(draftOf(key)) : next), [key])
  return [draft, set]
}
