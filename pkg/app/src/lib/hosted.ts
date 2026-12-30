/**
 * The apps that draw inside the Hanzo app: one table, derived from the apps in
 * beta (lib/betas) that name an `embed`, so an app is listed once.
 *
 * Frame apps (`embed: 'frame'`) stay standalone apps on a host of their own and
 * deploy independently (`?embed=1`). Mounted App Mods (`embed: { mount: '<id>' }`)
 * render directly inside `HostedPane` via the `@hanzo/mod` registry.
 *
 * Whether a reader may open one is `opens` (lib/betas), the one predicate; this
 * table says only what there is to open and where.
 */

import { Activity, ChartColumn, ContactRound, Newspaper, ShoppingCart, Sparkles, Telescope, type LucideIcon } from 'lucide-react'
import { BETAS, key, type Embed } from './betas'

export interface Hosted {
  /** The app's id: `beta.<id>` is its switch, and /apps/<id> its address. */
  id: string
  name: string
  /** Its standalone host (`crm.hanzo.ai`), or `@hanzo/mod` for an in-app mounted mod. */
  host: string
  /** Where it opens on its own: the standalone URL, or `/apps/<id>` for a mounted mod. */
  href: string
  icon: LucideIcon
  /** The principal switch, `beta.<id>`. */
  flag: string
  /** How it is drawn: a frame of its live host, or a mounted `@hanzo/mod` App Mod. */
  embed: Embed
}

const ICON: Record<string, LucideIcon> = {
  crm: ContactRound,
  commerce: ShoppingCart,
  cms: Newspaper,
  analytics: ChartColumn,
  insights: Telescope,
  cluster: Activity,
}

/** Whether a hosted entry renders an in-app mounted `@hanzo/mod` component rather than an iframe. */
export const isMountedMod = (app: Pick<Hosted, 'embed'>): app is { embed: { mount: string } } =>
  typeof app.embed === 'object' && app.embed !== null && 'mount' in app.embed

/** The apps that draw inside the app, in the order the list holds them. */
export const HOSTED_APPS: readonly Hosted[] = BETAS.flatMap<Hosted>((b) => {
  if (b.embed === undefined) return []
  if (typeof b.embed === 'object' && 'mount' in b.embed) {
    return [{
      id: b.id,
      name: b.name,
      host: '@hanzo/mod',
      href: b.href ?? `/apps/${b.id}`,
      icon: ICON[b.id] ?? Sparkles,
      flag: key(b.id),
      embed: b.embed,
    }]
  }
  if (!b.href) return []
  return [{
    id: b.id,
    name: b.name,
    host: new URL(b.href).host,
    href: b.href,
    icon: ICON[b.id] ?? Sparkles,
    flag: key(b.id),
    embed: b.embed,
  }]
})

/** One hosted app by id. */
export const hostedApp = (id: string): Hosted | undefined => HOSTED_APPS.find((a) => a.id === id)

/** The origin of an app's host, the only one a frame of it speaks to and hears from. */
export const origin = (app: Hosted): string => new URL(app.href).origin

/**
 * The address the frame loads: the app's own page (`app.href`), or `at`, a path
 * on the same host the reader was last on, with `embed=1` on it. A path that
 * names another host or is not a path is the start page.
 */
export function frameUrl(app: Hosted, at?: string | null): string {
  const base = new URL(app.href)
  if (at && at.startsWith('/') && !at.startsWith('//')) {
    const to = new URL(at, base.origin)
    if (to.origin === base.origin) return withEmbed(to)
  }
  return withEmbed(base)
}

function withEmbed(url: URL): string {
  url.searchParams.set('embed', '1')
  return url.toString()
}

/** The path and query of an address on the app's own host, without `embed`, or null when it is on another. */
export function pathOn(app: Hosted, href: string): string | null {
  try {
    const to = new URL(href, origin(app))
    if (to.origin !== origin(app)) return null
    to.searchParams.delete('embed')
    return `${to.pathname}${to.search}`
  } catch {
    return null
  }
}
