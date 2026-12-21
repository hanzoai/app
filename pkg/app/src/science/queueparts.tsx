import { XStack } from '@hanzo/gui'
import { Text } from '@hanzo/ui'
import { Ban, Check, CircleDashed, CircleX, Clock, Play } from 'lucide-react'
import type { JobState } from './jobrows'
import { ago, utc } from './when'

const ICONS = { waiting: Clock, running: Play, completed: Check, failed: CircleX, cancelled: Ban, unknown: CircleDashed } as const

/** State is an icon and a word, never a colour alone. */
export function StateBadge({ state, label }: { state: JobState; label: string }) {
  const Icon = ICONS[state]
  return (
    <XStack items="center" gap="$1.5" shrink={0}>
      <Icon size={14} aria-hidden />
      <Text fontSize="$2" fontWeight="600" color={state === 'failed' ? '$bad' : '$ink'}>
        {label}
      </Text>
    </XStack>
  )
}

/** A relative time; the absolute UTC time is on hover. */
export function Stamp({ at, now, lead = '', color = '$quiet' }: { at: number | null; now: number; lead?: string; color?: '$quiet' | '$soft' | '$ink' }) {
  if (at === null) return null
  return (
    <Text fontSize="$1" color={color} fontFamily="$mono" {...{ title: utc(at) }}>
      {lead}
      {ago(now - at)}
    </Text>
  )
}

/** A small fixed fact: class, memory, backend. */
export function Tag({ children, title }: { children: string; title?: string }) {
  return (
    <XStack px="$1.5" py="$0.5" rounded="$xs" bg="$hover" shrink={0} {...{ title }}>
      <Text fontSize="$1" fontWeight="600" color="$ink" fontFamily="$mono">
        {children}
      </Text>
    </XStack>
  )
}

export const BACKEND_NAME: Record<string, string> = { CUDA: 'CUDA', ROCM: 'ROCm', METAL: 'Metal', VULKAN: 'Vulkan', CPU: 'CPU' }

export const FOCUS = { outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--ring)' } as const

/** Enter or Space on a focused row does what a press does: gui views take the handler on the element they render as. */
export function onKeys(run: () => void) {
  return {
    render: (
      <div
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            run()
          }
        }}
      />
    ),
  } as object
}
