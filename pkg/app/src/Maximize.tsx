'use client'

import { Maximize2 } from 'lucide-react'
import { Anchor } from '@hanzo/gui'
import { useI18n } from '@hanzo/i18n/react'
import { address, cueOf } from './tour'

/**
 * The corner of a framed tour: one control that carries the reader out of the
 * frame and into the app at the same exchange, the window theirs. It is a link
 * aimed at the top window, so a middle-click opens a tab and a click leaves
 * the framing page; the place is read when it is pressed, not when it was
 * drawn, because the tour has moved on since.
 */
export function Maximize() {
  const { t } = useI18n()
  const here = () => {
    const cue = typeof window !== 'undefined' ? cueOf(window.location.search) : null
    return cue ? address({ ...cue, embed: false }) : '/chat'
  }
  return (
    <Anchor
      href={here()}
      target="_top"
      rel="noreferrer"
      aria-label={t('Open in Hanzo')}
      data-slot="maximize"
      onPress={(e: { preventDefault?: () => void }) => {
        if (typeof window === 'undefined') return
        e.preventDefault?.()
        const to = `${window.location.origin}${here()}`
        ;(window.top ?? window).location.assign(to)
      }}
      position="fixed"
      t={10}
      r={10}
      display="flex"
      items="center"
      justify="center"
      width={34}
      height={34}
      rounded={9999}
      borderWidth={1}
      borderColor="$borderColor"
      bg="$panel"
      color="$ink"
      opacity={0.86}
      hoverStyle={{ opacity: 1 }}
      // Over a host's own title bar, whatever it stacks: the way out is never covered.
      $platform-web={{ zIndex: 'var(--z-toast)', backdropFilter: 'blur(16px)', textDecoration: 'none' }}
    >
      <Maximize2 size={15} aria-hidden />
    </Anchor>
  )
}
