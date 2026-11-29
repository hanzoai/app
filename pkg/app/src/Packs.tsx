'use client'

// Settings › Customize › Starter packs: choose Personal or Business (HIP-1335
// "Packs, and Personal or Business"), see what the pack is made of and the
// true state of each app in it, and set up what it still needs.
//
// EVERY STATE IS AN ANSWER. Whether the reader may open an app is the rail's
// own answer (`useTiers` for a place of this app, `useBetas` for a hosted app);
// whether an app on Base is set up is the org's Base (`GET /v1/base/modules`).
// Until an answer arrives the row says it is checking; an answer that failed
// says why. No row is ever marked ready that the workspace did not say is.
//
// SETTING UP IS ONLY WHAT CAN BE SET UP TODAY. A pack's missing Base modules
// install with Base's own route, one by one, and installing one that is already
// there changes nothing — so pressing Set up twice installs nothing the second
// time. The one-operation plan and apply of a whole pack is HIP-1471's
// `/v1/workspace`, not built yet; see lib/packs.ts.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { useIam } from '@hanzo/iam/react'
import { Check } from 'lucide-react'
import { Box, Button, Text, XStack, YStack } from '@hanzo/ui'
import { useBetas } from './Betas'
import { install, modules as readModules } from './lib/base'
import { hosted, visit } from './lib/host'
import { betaOf, missing, PACKS, stateOf, type Member, type Modules, type Pack, type State } from './lib/packs'
import { tap } from './lib/tap'
import { useTiers } from './lib/tiers'
import { option } from './ground'
import { useHost } from './host'
import { opensPlace, placeOf } from './Shell'

/** A member's name, from the list that draws it: a place's label is authored English, a hosted app's name is a product's. */
function describe(member: Member): { name: string; product: boolean } | null {
  if ('place' in member.opens) {
    const place = placeOf(member.opens.place)
    return place ? { name: place.label, product: false } : null
  }
  const beta = betaOf(member.opens.beta)
  return beta ? { name: beta.name, product: true } : null
}

/** The pane. */
export function Packs() {
  const { t } = useI18n()
  const { router } = useHost()
  const { isAuthenticated, accessToken } = useIam()
  const signed = isAuthenticated && Boolean(accessToken)
  const tiers = useTiers()
  const betas = useBetas()
  const [chosen, setChosen] = useState<Pack['id']>('personal')
  const [modules, setModules] = useState<Modules>(null)
  const [turn, setTurn] = useState(0)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)

  const pack = PACKS.find((p) => p.id === chosen) ?? PACKS[0]
  const onBase = pack.members.some((m) => 'module' in m.opens && m.opens.module)

  // The org's Base is read only for a pack with an app on it, and again after
  // anything was installed, so the rows show what it now holds.
  useEffect(() => {
    if (!signed || !onBase) return
    let live = true
    setModules(null)
    readModules()
      .then((list) => live && setModules(list))
      .catch((e: unknown) => live && setModules({ error: e instanceof Error ? e.message : String(e) }))
    return () => {
      live = false
    }
  }, [signed, onBase, turn])

  const opened = useCallback(
    (member: Member): boolean | null => {
      if ('place' in member.opens) {
        const place = placeOf(member.opens.place)
        return place ? opensPlace(place, tiers) : false
      }
      return betas.ready ? betas.open(member.opens.beta) : null
    },
    [tiers, betas],
  )

  const rows = useMemo(
    () => pack.members.flatMap((member) => {
      const named = describe(member)
      return named ? [{ member, named, state: stateOf(member, opened(member), modules) }] : []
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
      setSaid(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
      setTurn((n) => n + 1)
    }
  }

  const go = (member: Member) => {
    if ('place' in member.opens) {
      const place = placeOf(member.opens.place)
      if (place) visit(router, place.route)
      return
    }
    const beta = betaOf(member.opens.beta)
    if (!beta) return
    if (beta.embed) visit(router, hosted(beta.id))
    else if (beta.href) window.open(beta.href, '_blank', 'noopener,noreferrer')
  }

  return (
    <YStack gap="$4" data-slot="packs">
      <Text fontSize="$3" color="$soft">
        {t('A starter pack is a set of apps that work together. Choose one to see what it includes and what is ready in this workspace.')}
      </Text>

      <XStack gap="$2" role="radiogroup" aria-label={t('Starter pack')}>
        {PACKS.map((p) => {
          const active = p.id === chosen
          return (
            <Box
              key={p.id}
              render={<button type="button" />}
              {...tap}
              role="radio"
              aria-checked={active}
              onClick={() => {
                setChosen(p.id)
                setSaid(null)
              }}
              {...option(active)}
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
        {rows.map(({ member, named, state }) => (
          <XStack
            key={named.name}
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
                {named.product ? named.name : t(named.name)}
              </Text>
              <Text fontSize="$2" color="$soft">
                {t('{role} · {state}', { role: t(member.role), state: words(state, member, betas.asked, t) })}
              </Text>
            </YStack>
            {action(state, member, { go, setUp, busy, request: betas.request, asked: betas.asked, t })}
          </XStack>
        ))}
      </YStack>

      {todo.length ? (
        <XStack>
          <Button size="sm" disabled={busy} onClick={() => void setUp(todo)}>
            {busy ? t('Setting up…') : t('Set up {pack}', { pack: t(pack.name) })}
          </Button>
        </XStack>
      ) : null}

      {said ? (
        <Text fontSize="$2" color="$soft" role="alert">
          {t(said)}
        </Text>
      ) : null}
    </YStack>
  )
}

type T = ReturnType<typeof useI18n>['t']

/** A row's state in words. */
function words(state: State, member: Member, asked: (id: string) => boolean, t: T): string {
  switch (state.kind) {
    case 'waiting':
      return t('Checking…')
    case 'ready':
      return t('Ready')
    case 'install':
      return t('Needs setting up')
    case 'unavailable':
      return t(state.why)
    case 'locked':
      return 'beta' in member.opens && asked(member.opens.beta) ? t('Access requested') : t('Not open to you yet')
  }
}

/** A row's one action, where it has one. */
function action(
  state: State,
  member: Member,
  on: { go: (m: Member) => void; setUp: (names: string[]) => Promise<void>; busy: boolean; request: (ids: string[]) => Promise<void>; asked: (id: string) => boolean; t: T },
) {
  if (state.kind === 'ready')
    return (
      <Button size="sm" variant="outline" onClick={() => on.go(member)}>
        {on.t('Open')}
      </Button>
    )
  if (state.kind === 'install')
    return (
      <Button size="sm" variant="outline" disabled={on.busy} onClick={() => void on.setUp([state.module])}>
        {on.t('Install')}
      </Button>
    )
  if (state.kind === 'locked' && 'beta' in member.opens && !on.asked(member.opens.beta)) {
    const id = member.opens.beta
    return (
      <Button size="sm" variant="outline" onClick={() => void on.request([id])}>
        {on.t('Ask for access')}
      </Button>
    )
  }
  return null
}
