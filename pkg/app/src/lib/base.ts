/**
 * THE ORG'S BASE, AS FAR AS ITS MODULES GO: which named collection sets it
 * offers, which are installed, and installing one.
 *
 * A module is a named set of collections an org grows into its own Base
 * (hanzoai/base `modules`; HIP-1104 for the hosted Base, HIP-1120 for the CRM,
 * which is the `crm` module). The routes are Base's own, relayed by the cloud
 * under `/v1/base` for the org the token acts in:
 *
 *   GET  /v1/base/modules          [{name, title, description, installed}]
 *   POST /v1/base/modules/{name}   {module, created, grown}
 *
 * Both are schema routes: a superuser's or the org admin's (403 for a member).
 * Installing is a grow, never a drop, so installing twice changes nothing the
 * second time and installing never removes what the org added. There is no
 * uninstall route, so this module offers none.
 *
 * A deployment that does not embed Base answers the module routes 404 (its
 * mount is health-only), which is said as "not running here", never as an
 * empty list.
 *
 * A refusal is said in words a person can act on, never as a status code: each
 * is authored English (`phrase`), so a caller draws it through `t`.
 */

import { phrase } from '@hanzo/i18n'
import { api } from './api'
import { scope } from './session'

/** One module as Base lists it. */
export interface Module {
  name: string
  title: string
  description: string
  installed: boolean
}

/** Why a module call did not answer: the caller draws `message` through `t`. */
export class BaseError extends Error {
  constructor(
    message: string,
    /** `admin`: only an org admin may; `absent`: Base is not running for this workspace. */
    readonly reason: 'signed-out' | 'admin' | 'absent' | 'offline' | 'failed',
  ) {
    super(message)
  }
}

const SAID = {
  'signed-out': phrase('Sign in to see what your workspace has installed.'),
  admin: phrase('Only an admin of this organization can see or install Base modules.'),
  absent: phrase('Base is not running for this workspace, so nothing can be installed into it yet.'),
} as const

/** What a call says, beyond the words every call shares. */
interface Words {
  offline: string
  failed: string
  /** A 404: by default, no Base runs for this workspace. */
  absent?: string
  /** A 403: by default, only an org admin may. */
  refused?: string
}

async function call(path: string, init: RequestInit | undefined, words: Words): Promise<unknown> {
  const { offline, failed, absent = SAID.absent, refused = SAID.admin } = words
  let res: Response
  try {
    res = await fetch(`${api()}${path}`, { ...init, headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...scope() } })
  } catch {
    throw new BaseError(offline, 'offline')
  }
  if (res.status === 401) throw new BaseError(SAID['signed-out'], 'signed-out')
  if (res.status === 403) throw new BaseError(refused, 'admin')
  if (res.status === 404) throw new BaseError(absent, 'absent')
  if (!res.ok) throw new BaseError(failed, 'failed')
  // A 200 that is not JSON (a relay's or a fallback's HTML page) is a failed
  // read, said in our words: the parser's own message is not a sentence to draw.
  try {
    return await res.json()
  } catch {
    throw new BaseError(failed, 'failed')
  }
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '')

/** The modules this workspace's Base offers, each saying whether it is installed. */
export async function modules(): Promise<Module[]> {
  const body = await call('/v1/base/modules', undefined, {
    offline: phrase('What your workspace has installed could not be read. Check your connection and try again.'),
    failed: phrase('What your workspace has installed could not be read. Try again in a moment.'),
  })
  if (!Array.isArray(body)) throw new BaseError(phrase('What your workspace has installed could not be read. Try again in a moment.'), 'failed')
  return body
    .filter((m): m is Record<string, unknown> => Boolean(m) && typeof m === 'object' && typeof (m as { name?: unknown }).name === 'string')
    .map((m) => ({ name: m.name as string, title: text(m.title), description: text(m.description), installed: m.installed === true }))
}

/** Install one module into this workspace's Base. Installing one already there changes nothing. */
export async function install(name: string): Promise<void> {
  await call(`/v1/base/modules/${encodeURIComponent(name)}`, { method: 'POST' }, {
    offline: phrase('Nothing was installed. Check your connection and try again.'),
    failed: phrase('Nothing was installed. Try again in a moment.'),
    // Install is offered only for a module the list named, so a 404 here is a
    // Base that no longer offers it, or no longer runs: either way, not here.
    absent: phrase('Nothing was installed: this workspace does not offer that module.'),
    // The list is an admin's read, so a reader who reached Install is one. A
    // refusal then is Base's own (`orgAdminMayGrow`): the module grows a
    // collection only a Hanzo administrator manages.
    refused: phrase('Nothing was installed: this module changes something only a Hanzo administrator can set up.'),
  })
}
