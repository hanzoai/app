'use client'

import { useState } from 'react'
import { Avatar, Button, Input, Text, XStack, YStack } from '@hanzo/ui'
import { TEAM } from '../team'
import type { BotLookPrefs } from './BotSettingsModal'

// The roster is the team @hanzo/personas publishes, read through @hanzo/app:
// the twelve leads open the grid and the rest are named under it. A signed-out
// visitor has no bots running, so nothing here claims one is.
const LEADS = TEAM.filter((m) => m.lead)
const REST = TEAM.filter((m) => !m.lead)
const face = (id: string) => `/agents/${id}.png`

export function BotWorkspacePreview({
  prefs,
  onOpenSettings,
  onRequireAuth,
}: {
  prefs: BotLookPrefs
  onOpenSettings: () => void
  onRequireAuth: () => void
}) {
  const [selectedId, setSelectedId] = useState<string>('dev')
  const [draft, setDraft] = useState('')

  const persona = TEAM.find((m) => m.id === selectedId) ?? LEADS[0]

  return (
    <XStack
      aria-label="Hanzo Bot Workspace Preview"
      data-slot="bot-workspace-preview"
      width="100%"
      maxW={1220}
      minH={610}
      rounded="$5"
      borderWidth={1}
      borderColor="$borderColor"
      bg="$background"
      overflow="hidden"
    >
      <YStack
        width={236}
        shrink={0}
        borderRightWidth={1}
        borderColor="$borderColor"
        bg="$panel"
        p="$3"
        justify="space-between"
        gap="$3"
      >
        <YStack gap="$3">
          <XStack items="center" justify="space-between" px="$1">
            <Text fontSize="$1" fontWeight="600" color="$soft">
              {`Team · ${TEAM.length} agents`}
            </Text>
            <Button size="sm" variant="outline" title="Create custom bot" onClick={onRequireAuth}>
              +
            </Button>
          </XStack>

          <XStack flexWrap="wrap" gap="$2">
            {LEADS.map((p) => {
              const active = p.id === persona.id
              return (
                <Button
                  key={p.id}
                  size="sm"
                  variant={active ? 'default' : 'ghost'}
                  onClick={() => setSelectedId(p.id)}
                >
                  <XStack items="center" gap="$1.5">
                    <Avatar src={face(p.id)} name={p.name} size={22} />
                    <Text fontSize="$2" fontWeight={active ? '600' : '400'} color="$ink">
                      {p.name}
                    </Text>
                  </XStack>
                </Button>
              )
            })}
          </XStack>

          <XStack data-slot="bot-preview-rest" flexWrap="wrap" gap="$1.5" px="$1">
            {REST.map((m) => {
              const active = m.id === persona.id
              return (
                <Button
                  key={m.id}
                  size="sm"
                  variant={active ? 'outline' : 'ghost'}
                  title={`${m.name} · ${m.role}`}
                  aria-label={`${m.name}, ${m.role}`}
                  onClick={() => setSelectedId(m.id)}
                >
                  <Avatar src={face(m.id)} name={m.name} size={20} />
                </Button>
              )
            })}
          </XStack>
        </YStack>

        <XStack borderTopWidth={1} borderColor="$borderColor" pt="$2.5" items="center" justify="space-between" gap="$2">
          <Text fontSize="$1" color="$soft" numberOfLines={1}>
            {`Workspace · ${prefs.defaultModel}`}
          </Text>
          <Button size="sm" variant="outline" data-slot="open-bot-settings" onClick={onOpenSettings}>
            Settings
          </Button>
        </XStack>
      </YStack>

      <YStack flex={1} minW={0} justify="space-between" bg="$background">
        <XStack height={54} px="$4" borderBottomWidth={1} borderColor="$borderColor" items="center" justify="space-between" gap="$2">
          <XStack items="center" gap="$2" px="$2.5" py="$1" rounded={999} borderWidth={1} borderColor="$borderColor" bg="$panel">
            <Avatar src={face(persona.id)} name={persona.name} size={22} />
            <Text fontSize="$2" fontWeight="600" color="$ink">
              {persona.name}
            </Text>
            <Text fontSize="$1" color="$soft">
              {`· ${persona.role}`}
            </Text>
          </XStack>

          <XStack items="center" gap="$2">
            <XStack data-slot="bot-preview-status" px="$2" py="$0.5" rounded={999} borderWidth={1} borderColor="$borderColor" bg="$panel">
              <Text fontSize="$1" color="$soft">
                Preview · Sign in or connect local engine
              </Text>
            </XStack>
            <XStack px="$2" py="$0.5" rounded="$2" borderWidth={1} borderColor="$borderColor" bg="$panel">
              <Text fontSize="$1" fontFamily="$mono" color="$soft">
                {`model: ${prefs.defaultModel}`}
              </Text>
            </XStack>
          </XStack>
        </XStack>

        <YStack
          flex={1}
          p="$5"
          gap="$3.5"
          maxW={prefs.chatWidth === 'compact' ? 560 : prefs.chatWidth === 'wide' ? 880 : 680}
          width="100%"
          mx="auto"
        >
          <YStack data-slot="bot-preview-greeting" p="$4" rounded="$4" borderWidth={1} borderColor="$borderColor" bg="$panel">
            <Text fontSize="$3" color="$ink">
              {persona.greeting}
            </Text>
          </YStack>
          <Text fontSize="$2" color="$soft" px="$1">
            {`${persona.group} · owns ${persona.owns}`}
          </Text>

          <XStack
            role="status"
            data-slot="bot-preview-provider-required"
            p="$3"
            rounded="$3"
            borderWidth={1}
            borderColor="$borderColor"
            bg="$panel"
            items="center"
            justify="space-between"
            gap="$3"
          >
            <Text fontSize="$2" color="$soft" flex={1}>
              {`Sign in or connect a local model provider to talk to ${persona.name}. Nothing runs in this preview.`}
            </Text>
            <Button size="sm" variant="primary" onClick={onRequireAuth}>
              Sign in
            </Button>
          </XStack>
        </YStack>

        <XStack p="$4" gap="$2" items="center">
          <Input
            size="sm"
            flex={1}
            value={draft}
            onChangeText={setDraft}
            placeholder={`Message ${persona.name}, or talk about something…`}
            aria-label={`Message ${persona.name}`}
          />
          <Button size="sm" variant="primary" onClick={onRequireAuth}>
            Send
          </Button>
        </XStack>
      </YStack>

      {prefs.inspectorOpen ? (
        <YStack
          width={270}
          shrink={0}
          borderLeftWidth={1}
          borderColor="$borderColor"
          bg="$panel"
          p="$4"
          gap="$4"
        >
          <YStack items="center" gap="$1.5" pt="$1">
            <Avatar src={face(persona.id)} name={persona.name} size={64} />
            <Text fontSize="$4" fontWeight="600" color="$ink">
              {persona.name}
            </Text>
            <Text fontSize="$2" color="$soft">
              {persona.role}
            </Text>
            <Button size="sm" variant="outline" onClick={onOpenSettings}>
              Settings
            </Button>
          </YStack>

          <YStack gap="$1.5">
            <Text fontSize="$1" fontWeight="600" color="$soft">
              Scheduled tasks
            </Text>
            <YStack data-slot="bot-preview-schedules-signed-out" p="$3" rounded="$3" borderWidth={1} borderColor="$borderColor" bg="$background">
              <Text fontSize="$2" color="$soft">
                {`Sign in to see ${persona.name}’s scheduled tasks.`}
              </Text>
            </YStack>
          </YStack>

          <YStack gap="$1.5" mt="auto">
            <Text fontSize="$1" fontWeight="600" color="$soft">
              Computer
            </Text>
            <YStack data-slot="bot-preview-computer-signed-out" p="$3" rounded="$3" borderWidth={1} borderColor="$borderColor" bg="$background">
              <Text fontSize="$2" color="$soft">
                {`Sign in to start ${persona.name}’s computer.`}
              </Text>
            </YStack>
          </YStack>
        </YStack>
      ) : null}
    </XStack>
  )
}
