/**
 * STARTER PACKS: Personal and Business, the two first choices HIP-1335 ("Packs,
 * and Personal or Business") names, and what each one is made of.
 *
 * A pack names apps that already exist and says nothing else about them: a
 * built-in app of this package is its rail place (Shell.tsx `PLACES`), a hosted
 * app is its row in `BETAS`, and an app whose records live in the org's Base
 * names the Base module that holds them (HIP-1120: the CRM is the `crm`
 * module). Names, lines and addresses are read from those lists, so a pack can
 * never describe an app differently from the place that draws it, and there is
 * no second CRM or people store: the CRM's records are the org's Base, and
 * Contacts stays the one directory of people.
 *
 * WHAT A MEMBER'S STATE IS, AND NOTHING MORE. `stateOf` turns three answers the
 * app already reads into one state: whether this reader may open the app (a
 * tier or a beta switch), and, for an app on Base, whether the org's Base has
 * its module. Nothing here invents a figure: a state is `waiting` until the
 * answer it needs has arrived, and an answer that failed is said as it failed.
 *
 * WHAT IS NOT HERE YET. HIP-1471 (hips#33) makes a pack a WorkspaceBlueprint,
 * planned and applied as one operation by `/v1/workspace`. That service is
 * specified and not yet built, and no pack listing is published with a digest,
 * so a pack here sets up what can be set up today — the Base modules its apps
 * need — one module at a time, and says so. When `/v1/workspace` serves, this
 * list becomes the blueprints' and Apply becomes its plan.
 */

import { phrase } from '@hanzo/i18n'
import { BETAS, type Beta } from './betas'
import type { Module } from './base'

/** A rail place of this package that a pack can name (Shell.tsx `Mode`). */
export type PlaceId = 'cal' | 'tasks' | 'drive'

/** How a member opens: a place of this app, or a hosted app, maybe needing a Base module. */
export type Opening = { place: PlaceId } | { beta: string; module?: string }

export interface Member {
  /** What it does in this pack, in a few words: authored English, drawn through `t`. */
  role: string
  opens: Opening
}

export interface Pack {
  id: 'personal' | 'business'
  /** Authored English, drawn through `t`. */
  name: string
  /** Authored English, drawn through `t`. */
  line: string
  members: readonly Member[]
}

export const PACKS: readonly Pack[] = [
  {
    id: 'personal',
    name: phrase('Personal'),
    line: phrase('Your own calendar, tasks and documents.'),
    members: [
      { role: phrase('Your schedule'), opens: { place: 'cal' } },
      { role: phrase('Your tasks'), opens: { place: 'tasks' } },
      { role: phrase('Your documents'), opens: { place: 'drive' } },
    ],
  },
  {
    id: 'business',
    name: phrase('Business'),
    line: phrase('Customers, content, analytics and operations for your organization.'),
    members: [
      { role: phrase('Customers and deals'), opens: { beta: 'crm', module: 'crm' } },
      { role: phrase('Content'), opens: { beta: 'cms' } },
      { role: phrase('Visitors and usage'), opens: { beta: 'analytics' } },
      { role: phrase('Operations'), opens: { beta: 'erp' } },
    ],
  },
]

/** The hosted app a member names, from the one list of them. */
export const betaOf = (id: string): Beta | undefined => BETAS.find((b) => b.id === id)

/** The Base module a member needs, if any. */
export const moduleOf = (member: Member): string | undefined => ('module' in member.opens ? member.opens.module : undefined)

/**
 * What the org's Base answered about its modules: not yet, the list, or why
 * not — a message drawn through `t`, and whether the refusal was that only an
 * org admin may read them (`admin`), which says nothing about the app itself.
 */
export type Modules = null | readonly Module[] | { error: string; admin?: boolean }

/** Whether this reader may open an app: not yet known, yes or no, or why it could not be read. */
export type Opens = null | boolean | { error: string }

export type State =
  /** The answer this member needs has not arrived. */
  | { kind: 'waiting' }
  /** It can be opened now, and the workspace said it is set up. */
  | { kind: 'ready' }
  /** It can be opened, but whether it is set up could not be checked by this reader: `why` is drawn through `t`. */
  | { kind: 'unchecked'; why: string }
  /** The reader may not open it: a tier or a beta they do not have. */
  | { kind: 'locked' }
  /** Its Base module is offered and not installed. */
  | { kind: 'install'; module: string }
  /** Its Base module cannot be read or is not offered, or access could not be read: `why` is drawn through `t`. */
  | { kind: 'unavailable'; why: string }

const NOT_OFFERED = phrase('This workspace does not offer what this app needs.')
const ADMIN_CHECKS = phrase('Only an admin of this organization can check whether it is set up.')

/**
 * One member's state. `open` is whether this reader may open the app (its
 * tier, or its beta switch); `modules` is what the org's Base answered, and
 * matters only to a member on Base.
 *
 * A member is not an org admin's to set up, so Base refusing a member its
 * module list is not a reason to keep them out of an app they may open: they
 * get Open on an `unchecked` row, which says only an admin can check it.
 */
export function stateOf(member: Member, open: Opens, modules: Modules): State {
  if (open === null) return { kind: 'waiting' }
  if (typeof open === 'object') return { kind: 'unavailable', why: open.error }
  if (!open) return { kind: 'locked' }
  const module = moduleOf(member)
  if (!module) return { kind: 'ready' }
  if (modules === null) return { kind: 'waiting' }
  if ('error' in modules) return modules.admin ? { kind: 'unchecked', why: ADMIN_CHECKS } : { kind: 'unavailable', why: modules.error }
  const found = modules.find((m) => m.name === module)
  if (!found) return { kind: 'unavailable', why: NOT_OFFERED }
  return found.installed ? { kind: 'ready' } : { kind: 'install', module }
}

/** The modules a pack still needs installed, once each, in the pack's order. */
export const missing = (states: readonly State[]): string[] => [
  ...new Set(states.flatMap((s) => (s.kind === 'install' ? [s.module] : []))),
]
