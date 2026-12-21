import { useI18n } from '@hanzo/i18n/react'
import { XStack, YStack } from '@hanzo/gui'
import { Text } from '@hanzo/ui'
import { Ban, CircleAlert, Hourglass, ServerOff } from 'lucide-react'
import type { Attention, AttentionKind } from './jobrows'
import { FOCUS } from './queueparts'

const ICON = { never: Ban, machine: ServerOff, memory: CircleAlert, stuck: Hourglass } as const

export function Needs({ items, onOpen }: { items: readonly Attention[]; onOpen: (id: string) => void }) {
  const { t } = useI18n()
  const name: Record<AttentionKind, string> = {
    never: t('Cannot be admitted'),
    machine: t('Machine not taking work'),
    memory: t('Blocked on memory'),
    stuck: t('Stuck'),
  }
  return (
    <YStack data-slot="queue-attention" gap="$2" role="region" aria-label={t('Needs attention')}>
      <XStack items="baseline" gap="$2" flexWrap="wrap">
        <Text fontSize="$4" fontWeight="600" color="$ink">{t('Needs attention')}</Text>
        <Text fontSize="$1" color="$quiet">{items.length}</Text>
      </XStack>
      {items.length === 0 ? (
        <XStack p="$3" rounded="$3" borderWidth={1} borderColor="$edge" bg="$sunken">
          <Text fontSize="$2" color="$soft">{t('Nothing needs attention: no job looks stuck and none is asking for more than its machine can give.')}</Text>
        </XStack>
      ) : (
        <XStack display="grid" gridTemplateColumns="repeat(auto-fill, minmax(min(100%, 340px), 1fr))" gap="$3" role="list">
          {items.map((a) => {
            const Icon = ICON[a.kind]
            return (
              <YStack
                key={a.row.id}
                role="listitem"
                data-slot={`attention-${a.row.id}`}
                gap="$1.5"
                p="$3"
                rounded="$3"
                borderWidth={1}
                borderColor={a.kind === 'never' || a.kind === 'machine' ? '$bad' : '$edge'}
                bg="$panel"
                minW={0}
              >
                <XStack items="center" gap="$1.5">
                  <Icon size={14} aria-hidden />
                  <Text fontSize="$2" fontWeight="600" color={a.kind === 'never' || a.kind === 'machine' ? '$bad' : '$ink'}>{name[a.kind]}</Text>
                </XStack>
                <XStack
                  render="button"
                  self="flex-start"
                  gap="$2"
                  items="baseline"
                  onClick={() => onOpen(a.row.id)}
                  aria-label={`${t('Open')} ${a.row.title} ${a.row.id}`}
                  focusVisibleStyle={FOCUS}
                  cursor="pointer"
                  maxW="100%"
                >
                  <Text text="left" fontSize="$2" fontWeight="600" color="$ink" numberOfLines={1}>{a.row.title}</Text>
                  <Text fontSize="$1" color="$quiet" fontFamily="$mono">{a.row.id}</Text>
                </XStack>
                <Text fontSize="$2" color="$ink">{a.why}</Text>
                <Text fontSize="$2" color="$soft">
                  <Text fontSize="$2" fontWeight="600" color="$soft">{t('Change:')} </Text>
                  {a.fix}
                </Text>
              </YStack>
            )
          })}
        </XStack>
      )}
    </YStack>
  )
}
