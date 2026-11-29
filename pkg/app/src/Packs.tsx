'use client'

// Settings › Customize › Starter packs: choose Personal or Business (HIP-1335
// "Packs, and Personal or Business"), see what the pack is made of and the
// true state of each app in it, and set up what it still needs.
//
// EVERY STATE IS AN ANSWER. Whether the reader may open an app is the rail's
// own answer (`useTierAnswer` for a place of this app, `useBetas` for a hosted
// app); whether an app on Base is set up is the org's Base
// (`GET /v1/base/modules`). Until an answer arrives the row says it is
// checking; an answer that failed says why. No row is ever marked ready that
// the workspace did not say is; an app the reader may open whose setup only an
// admin may read is `unchecked` (Open, and a line saying so), never kept from them.
//
// SETTING UP IS ONLY WHAT CAN BE SET UP TODAY, AND IT IS CONFIRMED. A pack's
// missing Base modules install with Base's own route, after a confirm that
// names each one; installing one that is already there changes nothing, so a
// second Set up installs nothing. Asking for an app in beta is Betas' one
// control (`Ask`). The one-operation plan and apply of a whole pack is
// HIP-1471's `/v1/workspace`, not built yet; see lib/packs.ts.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { phrase } from '@hanzo/i18n'
import { useI18n } from '@hanzo/i18n/react'
import { useIam } from '@hanzo/iam/react'
import { Check } from 'lucide-react'
import { Box, Button, Text, XStack, YStack } from '@hanzo/ui'
import { Ask, useBetas } from './Betas'
import { Confirm } from './Confirm'
import { BaseError, install, modules as readModules } from './lib/base'
import { hosted, visit } from './lib/host'
import { betaOf, missing, PACKS, stateOf, type Member, type Modules, type Opens, type Pack, type State } from './lib/packs'
import { tap } from './lib/tap'
import { useTierAnswer } from './lib/tiers'
import { option } from './ground'
import { useHost } from './host'
import { opensPlace, placeOf } from './Shell'

type T = ReturnType<typeof useI18n>['t']

const UNREAD = phrase('What your workspace has installed could not be read. Try again in a moment.')
const NOT_INSTALLED = phrase('Nothing was installed. Try again in a moment.')
const ACCESS_UNREAD = phrase('Whether this is open to you could not be read. Try again in a moment.')

/** A member's name, from the list that draws it: a place's label is authored English, a hosted app's name is a product's. */
function describe(member: Member): { name: string; product: boolean } | null {
  if ('place' in member.opens) {
    const place = placeOf(member.opens.place)
    return place ? { name: place.label, product: false } : null
  }
  const beta = betaOf(member.opens.beta)
  return beta ? { name: beta.name, product: true } : null
}

/** The pane. Signed out there is nothing to read, so it says so once rather than checking forever. */
export function Packs() {
  const { t } = useI18n()
  const { isAuthenticated, accessToken } = useIam()
  if (!(isAuthenticated && accessToken))
    return (
      <Text fontSize="$3" color="$soft">
        {t('Sign in to see the starter packs and what is ready in your workspace.')}
      </Text>
    )
  return <Chosen t={t} />
}

function Chosen({ t }: { t: T }) {
  const { router } = useHost()
  const tier = useTierAnswer()
  const betas = useBetas()
  const [chosen, setChosen] = useState<Pack['id']>('personal')
  const [modules, setModules] = useState<Modules>(null)
  const [turn, setTurn] = useState(0)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState<string[] | null>(null)
  const [said, setSaid] = useState<string | null>(null)

  const pack = PACKS.find((p) => p.id === chosen) ?? PACKS[0]
  const onBase = pack.members.some((m) => 'module' in m.opens && m.opens.module)

  // The org's Base is read only for a pack with an app on it, and again after
  // anything was installed, so the rows show what it now holds.
  useEffect(() => {
    if (!onBase) return
    let live = true
    setModules(null)
    readModules()
      .then((list) => live && setModules(list))
      .catch((e: unknown) => {
        if (!live) return
        const known = e instanceof BaseError
        setModules({ error: known ? e.message : UNREAD, admin: known && e.reason === 'admin' })
      })
    return () => {
      live = false
    }
  }, [onBase, turn])

  const opened = useCallback(
    (member: Member): Opens => {
      if ('place' in member.opens) {
        const place = placeOf(member.opens.place)
        if (!place) return false
        if (!place.tier) return true
        if (tier.answer === 'pending') return null
        if (tier.answer === 'failed') return { error: ACCESS_UNREAD }
        return opensPlace(place, tier.tiers)
      }
      return betas.ready ? betas.open(member.opens.beta) : null
    },
    [tier, betas],
  )

  const rows = useMemo(
    () =>
      pack.members.flatMap((member) => {
        const app = describe(member)
        return app ? [{ member, app, state: stateOf(member, opened(member), modules) }] : []
      }),
    [pack, opened, modules],
  )
  const todo = missing(rows.map((r) => r.state))

  const setUp = async (names: string[]) => {
    setBusy(true)
    setSaid(null)
    try {
      for (const name of names) await install(name)
    } catch (e) {
      setSaid(e instanceof BaseError ? e.message : NOT_INSTALLED)
    } finally {
      setBusy(false)
      setTurn((n) => n + 1)
    }
  }

  const go = (href: string) => (/^https?:/.test(href) ? void window.open(href, '_blank', 'noopener,noreferrer') : visit(router, href))

  const open = (member: Member) => {
    if ('place' in member.opens) {
      const place = placeOf(member.opens.place)
      if (place) visit(router, place.route)
      return
    }
    const beta = betaOf(member.opens.beta)
    if (!beta) return
    if (beta.embed) visit(router, hosted(beta.id))
    else if (beta.href) go(beta.href)
  }

  /** What a confirm names: each module's own title and description, as Base listed it. */
  const listed = (names: string[]) =>
    names.map((name) => (modules && !('error' in modules) ? modules.find((m) => m.name === name) : undefined) ?? { name, title: name, description: '' })

  return (
    <YStack gap="$4" data-slot="packs">
      <Text fontSize="$3" color="$soft">
        {t('A starter pack is a set of apps that work together. Choose one to see what it includes and what is ready in this workspace.')}
      </Text>

      {/* Two toggle buttons, one pressed: each its own tab stop, as a button is. */}
      <XStack gap="$2" role="group" aria-label={t('Starter pack')}>
        {PACKS.map((p) => {
          const active = p.id === chosen
          return (
            <Box
              key={p.id}
              // An install in flight, and what it says, belong to the pack it was asked from.
              render={<button type="button" disabled={busy} />}
              {...tap}
              aria-pressed={active}
              onClick={() => {
                if (busy) return
                setChosen(p.id)
                setSaid(null)
              }}
              {...option(active, busy)}
              py={6}
              px={12}
            >
              <XStack items="center" gap="$1.5">
                <Text fontSize="$2" fontWeight={active ? '600' : '400'} color={active ? '$ink' : '$soft'}>
                  {t(p.name)}
                </Text>
                {active ? <Check size={12} color="var(--primary)" aria-hidden /> : null}
              </XStack>
            </Box>
          )
        })}
      </XStack>

      <Text fontSize="$3" color="$ink">
        {t(pack.line)}
      </Text>

      <YStack gap="$2" role="list" aria-label={t(pack.name)}>
        {rows.map(({ member, app, state }) => (
          <XStack
            key={app.name}
            role="listitem"
            data-state={state.kind}
            items="center"
            justify="space-between"
            gap="$3"
            p="$3"
            borderWidth={1}
            borderColor="$edge"
            rounded="$4"
          >
            <YStack flex={1} minW={0} gap="$1">
              <Text fontSize="$3" fontWeight="500" color="$ink">
                {app.product ? app.name : t(app.name)}
              </Text>
              <Text fontSize="$2" color="$soft">
                {t('{role} · {state}', { role: t(member.role), state: words(state, t) })}
              </Text>
            </YStack>
            {action(state, member, { open, go, busy, confirm: setConfirming, t })}
          </XStack>
        ))}
      </YStack>

      {todo.length ? (
        <XStack>
          <Button size="sm" disabled={busy} onClick={() => setConfirming(todo)}>
            {busy ? t('Setting up…') : t('Set up what {pack} needs', { pack: t(pack.name) })}
          </Button>
        </XStack>
      ) : null}

      {said ? (
        <Text fontSize="$2" color="var(--state-error)" role="alert">
          {t(said)}
        </Text>
      ) : null}

      <Confirm
        open={confirming !== null}
        title={t('Set up {pack}?', { pack: t(pack.name) })}
        body={t('This adds these record collections to your organization’s Base. Nothing your organization already has is changed or removed, and they cannot be uninstalled.')}
        detail={
          <YStack gap="$2" data-slot="packs-confirm-list">
            {listed(confirming ?? []).map((m) => (
              <YStack key={m.name} gap="$0.5">
                <Text fontSize="$2" fontWeight="500" color="$ink">
                  {m.title || m.name}
                </Text>
                {m.description ? (
                  <Text fontSize="$2" color="$soft">
                    {m.description}
                  </Text>
                ) : null}
              </YStack>
            ))}
          </YStack>
        }
        yes={t('Set up')}
        onYes={() => {
          const names = confirming ?? []
          setConfirming(null)
          void setUp(names)
        }}
        onOpenChange={(o) => {
          if (!o) setConfirming(null)
        }}
      />
    </YStack>
  )
}

/** A row's state in words. */
function words(state: State, t: T): string {
  switch (state.kind) {
    case 'waiting':
      return t('Checking…')
    case 'ready':
      return t('Ready')
    case 'unchecked':
      return t(state.why)
    case 'install':
      return t('Needs setting up')
    case 'unavailable':
      return t(state.why)
    case 'locked':
      return t('Not open to you yet')
  }
}

/** A row's one action, where it has one. */
function action(
  state: State,
  member: Member,
  on: { open: (m: Member) => void; go: (href: string) => void; busy: boolean; confirm: (names: string[]) => void; t: T },
) {
  if (state.kind === 'ready' || state.kind === 'unchecked')
    return (
      <Button size="sm" variant="outline" onClick={() => on.open(member)}>
        {on.t('Open')}
      </Button>
    )
  if (state.kind === 'install')
    return (
      <Button size="sm" variant="outline" disabled={on.busy} onClick={() => on.confirm([state.module])}>
        {on.t('Install')}
      </Button>
    )
  // Asking for an app in beta is Betas' one control: Request access, Requested, or turning experimental on.
  if (state.kind === 'locked' && 'beta' in member.opens) {
    const beta = betaOf(member.opens.beta)
    return beta ? <Ask beta={beta} go={on.go} /> : null
  }
  return null
}
