'use client'

import { AppWindow } from 'lucide-react'
import { XStack } from '@hanzo/ui'
import { AppIcon, hasAppIcon } from '@hanzo/products/app-icons'

export interface CatalogAppIconProps {
  /** Canonical app slug (one of the 99 apps in `@hanzo/products/app-icons`) or a dynamic slug. */
  id: string
  /** Width and height in pixels (default: 32). */
  size?: number
  /** Render inside a rounded-square monochrome tile (default: true). */
  framed?: boolean
  /** Mark as decorative (`aria-hidden`) when paired with visible app text (default: true). */
  decorative?: boolean
  /** Accessible label when `decorative` is false. */
  label?: string
}

/**
 * Renders the canonical first-party SVG icon for any of the 99 Hanzo catalog
 * apps (`@hanzo/products/app-icons`), with a safe monochrome fallback only for
 * unknown dynamic slugs.
 */
export function CatalogAppIcon({
  id,
  size = 32,
  framed = true,
  decorative = true,
  label,
}: CatalogAppIconProps) {
  if (hasAppIcon(id)) {
    return (
      <XStack shrink={0} items="center" justify="center" width={size} height={size}>
        <AppIcon
          id={id}
          size={size}
          framed={framed}
          decorative={decorative}
          label={label}
        />
      </XStack>
    )
  }

  const glyphSize = framed ? Math.max(12, Math.round(size * 0.52)) : size
  if (!framed) {
    return (
      <XStack shrink={0} items="center" justify="center" width={size} height={size}>
        <AppWindow
          size={glyphSize}
          color="var(--foreground)"
          aria-hidden={decorative ? true : undefined}
          aria-label={decorative ? undefined : label}
        />
      </XStack>
    )
  }

  return (
    <XStack
      data-hanzo-app-icon-fallback={id}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : label}
      width={size}
      height={size}
      rounded={Math.round(size * 0.24)}
      bg="$raised"
      borderWidth={1}
      borderColor="$edge"
      items="center"
      justify="center"
      shrink={0}
    >
      <AppWindow size={glyphSize} color="var(--foreground)" aria-hidden />
    </XStack>
  )
}
