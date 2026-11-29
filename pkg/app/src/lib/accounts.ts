'use client'

/**
 * THE PEOPLE SIGNED IN ON THIS BROWSER, and the way to be any one of them.
 *
 * IAM's session cookie holds one session per person (GET /v1/iam/accounts lists
 * them, most recent first; it answers the browser that holds them and no other).
 * Being one of them is the ordinary sign-in with a `login_hint` naming the person:
 * IAM continues as that account and nobody types anything. Adding another is the
 * sign-in with `prompt=login`, which asks for credentials and keeps the sessions
 * already held. Neither ends a session. Signing OUT is IAM's: this site's Log out
 * ends every session the browser holds (internal/oidc/logout.go); IAM ends one
 * alone when told which (`logout_hint`), and `end` tells it.
 *
 * Being one goes through the page's own IAM client (`useClient`), so the authorize
 * address is the one this site signs in at, and both ways in write the page down
 * first (`rememberDestination`), so the sign-in returns here. Being one also makes
 * it the account IAM answers for when no one is named (PUT /v1/iam/accounts,
 * `put`), so a read made with the session cookie says the same person the tokens do.
 */

import { outward } from './outward'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useIam } from '@hanzo/iam/react'
import { rememberDestination } from './destination'
import { named } from './session'
import { here, OUT, PATIENCE, signingOut, useClient } from './signout'

/** One person signed in on this browser: enough to recognise them, and to name them in a `login_hint`. */
export interface Account {
  sub: string
  owner: string
  name: string
  displayName: string
  email: string
  avatar: string
}

const PATH = '/v1/iam/accounts'
const LOGOUT = '/v1/iam/oauth/logout'

/** How long the list is waited for before it is read as nobody: the page that asks first (the chooser) holds nothing else back longer. */
const WAIT = 4000

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** One row of IAM's answer, or nothing for a row that cannot be named. Only an https picture is kept. */
function clean(raw: unknown): Account | null {
  const r = (raw ?? {}) as Record<string, unknown>
  const sub = text(r.sub)
  const name = text(r.name)
  if (!sub || !name) return null
  const avatar = text(r.avatar)
  return {
    sub,
    owner: text(r.owner),
    name,
    displayName: text(r.displayName),
    email: text(r.email).toLowerCase(),
    avatar: avatar.startsWith('https://') ? avatar : '',
  }
}

/** The accounts IAM holds for this browser, read from `base`. An answer that is not a list, or none, is nobody. */
export async function read(base: string, signal?: AbortSignal): Promise<Account[]> {
  try {
    const res = await fetch(`${base.replace(/\/+$/, '')}${PATH}`, { credentials: 'include', headers: { Accept: 'application/json' }, signal })
    if (!res.ok) return []
    const body = (await res.json()) as unknown
    const rows = Array.isArray(body) ? body : (body as { data?: unknown } | null)?.data
    const seen = new Set<string>()
    return (Array.isArray(rows) ? rows : [])
      .map(clean)
      .filter((a): a is Account => a !== null && !seen.has(a.sub) && !!seen.add(a.sub))
  } catch {
    return []
  }
}

/** `a` made the account IAM answers for here when no one is named. Refused or unreachable is not the person's problem: the sign-in that follows names the account itself. */
export async function put(base: string, a: Account): Promise<void> {
  try {
    await fetch(`${base.replace(/\/+$/, '')}${PATH}`, {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ current: a.sub }),
    })
  } catch {
    // Nothing to undo: no account was signed in or out.
  }
}

/**
 * `a` signed out of this browser alone: IAM's end-session with `logout_hint`
 * ends that session and leaves every other signed in. `client` names the
 * application whose grant goes with it. Whether IAM ended it.
 */
export async function end(base: string, a: Account, client?: string): Promise<boolean> {
  try {
    const res = await fetch(`${base.replace(/\/+$/, '')}${LOGOUT}`, {
      method: 'POST',
      credentials: 'include',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ logout_hint: a.sub, ...(client ? { client_id: client } : {}) }).toString(),
      // Offline IAM may never answer: the sign-out that asked goes on without it (signout `PATIENCE`).
      signal: AbortSignal.timeout(PATIENCE),
    })
    return res.ok || res.type === 'opaqueredirect'
  } catch {
    return false
  }
}

/** What the page knows of the reader, to tell which account is theirs. */
export interface Who {
  email?: string
  name?: string
  sub?: string
}

/** Whether `account` is the reader: the same subject, else the same address, else the same username. */
export function is(account: Account, who: Who): boolean {
  if (who.sub && account.sub === who.sub) return true
  if (who.email && account.email && account.email === who.email.trim().toLowerCase()) return true
  return !who.email && !!who.name && account.name === who.name
}

/** The line a row says: the display name, else the username; and the address when it adds something. */
export function label(account: Account): { title: string; line: string } {
  const title = account.displayName || account.name
  return { title, line: account.email && account.email !== title ? account.email : '' }
}

/** What `useAccounts` answers: the list and who in it is the reader, and the ways to be another, add one and sign one out. */
export interface Accounts {
  accounts: Account[]
  current: Account | null
  switchTo: (a: Account) => Promise<void>
  add: () => Promise<void>
  /** `a` signed out alone. This tab's own account leaves for `to` (the sign-in page, which offers the rest); another's is taken off the list. Whether IAM ended it. */
  leave: (a: Account, to?: string) => Promise<boolean>
}

/**
 * The accounts signed in here, which is the reader's, and the ways to leave for
 * another: `switchTo` an account in the list, `add` one, and `leave` one. Signed
 * out it reads nothing, unless the page says to (`listing`: the account chooser asks
 * who is signed in on this browser before anyone is; false reads nothing at all).
 */
function iamBase(serverUrl?: string): string {
  if (!serverUrl) return ''
  try {
    const u = new URL(serverUrl)
    // Passive legacy allowlist: normalize legacy hanzo.id callers onto https://hanzo.ai.
    if (u.hostname === 'hanzo.id') return 'https://hanzo.ai'
  } catch {
    /* keep raw */
  }
  return serverUrl
}

export function useAccounts(listing?: boolean): Accounts {
  const { config, user, isAuthenticated } = useIam()
  const client = useClient()
  const [accounts, setAccounts] = useState<Account[]>([])
  const base = here() ? window.location.origin : iamBase((config as { serverUrl?: string }).serverUrl)
  const listed = listing ?? isAuthenticated

  useEffect(() => {
    if (!listed || !base) return
    const ctl = new AbortController()
    void read(base, AbortSignal.any([ctl.signal, AbortSignal.timeout(WAIT)])).then((list) => {
      if (!ctl.signal.aborted) setAccounts(list)
    })
    return () => ctl.abort()
  }, [base, listed])

  const claimed = named()
  const u = user as { email?: string; name?: string; sub?: string; id?: string } | null
  const who: Who = { sub: u?.sub ?? u?.id, email: u?.email || claimed?.email, name: u?.name || claimed?.name }
  const current = useMemo(() => accounts.find((a) => is(a, who)) ?? null, [accounts, who.sub, who.email, who.name]) // eslint-disable-line react-hooks/exhaustive-deps

  const go = useCallback(
    async (extra: Parameters<typeof client.getSigninUrl>[0]) => {
      rememberDestination()
      window.location.replace(await client.getSigninUrl(extra))
    },
    [client],
  )
  const switchTo = useCallback(
    async (a: Account) => {
      await put(base, a)
      await go({ additionalParams: { login_hint: a.sub } })
    },
    [base, go],
  )
  const add = useCallback(() => go({ additionalParams: { prompt: 'login' } }), [go])
  const leave = useCallback(
    async (a: Account, to: string = OUT) => {
      if (a.sub !== current?.sub) {
        if (!(await end(base, a, config.clientId))) return false
        setAccounts((list) => list.filter((x) => x.sub !== a.sub))
        return true
      }
      // The account in use leaves by the one sign-out (signout `signingOut`): the host's
      // leaving, then IAM's session, then the tab cleared and moved, whatever IAM answers.
      let ended = false
      await signingOut(async () => {
        ended = await end(base, a, config.clientId)
        client.clearTokens()
        outward(to)
      })
      return ended
    },
    [base, config.clientId, current, client],
  )
  return { accounts, current, switchTo, add, leave }
}
