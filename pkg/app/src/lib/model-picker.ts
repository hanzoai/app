import {
  canAccessZen7Variant,
  recommendLocalQuant,
  ZEN7_LOCAL_CATALOG,
  type LocalAccelerator,
  type LocalQuantTier,
  type LocalZen7Variant,
  type Zen7VariantId,
} from './local'

export interface LocalModelPickerEntry {
  id: Zen7VariantId
  name: string
  repo: string
  releaseStage: LocalZen7Variant['releaseStage']
  authorizedOnly: boolean
  locked: boolean
  installed: boolean
  active: boolean
  fits: boolean
  recommendedQuant: LocalQuantTier | null
  badges: readonly string[]
  variant: LocalZen7Variant
}

export interface LocalPickerOptions {
  memoryBytes?: number
  accelerator?: LocalAccelerator
  installedIds?: ReadonlySet<string>
  activeModelId?: string | null
  includePrivateAlpha?: boolean
  authorizedCyber?: boolean
}

/** Build unified Local Private AI picker entries for the 4 Zen 7 variants. */
export function buildLocalZen7PickerEntries(opts: LocalPickerOptions = {}): LocalModelPickerEntry[] {
  const memoryBytes = opts.memoryBytes ?? 0
  const accelerator = opts.accelerator ?? 'metal'
  const installedIds = opts.installedIds ?? new Set<string>()
  const activeId = opts.activeModelId?.trim().toLowerCase() ?? null
  const includePrivateAlpha = opts.includePrivateAlpha ?? true
  const authorizedCyber = opts.authorizedCyber ?? false

  return ZEN7_LOCAL_CATALOG.filter((v) => includePrivateAlpha || v.releaseStage !== 'private-alpha').map((variant) => {
    const recommendedQuant = memoryBytes > 0 ? recommendLocalQuant(variant, memoryBytes, accelerator) : null
    const accessible = canAccessZen7Variant(variant, authorizedCyber)
    const installed = installedIds.has(variant.id) || installedIds.has(variant.repo)
    const active = activeId === variant.id || activeId === variant.repo
    const badges: string[] = []
    if (variant.releaseStage === 'private-alpha') badges.push('Private Alpha')
    if (variant.authorizedOnly) badges.push('Kai/Nio Authorized')
    if (variant.capabilities.streamingReasoning) badges.push('Streaming Reasoning')
    if (variant.capabilities.toolCalling) badges.push('Tool Calling')
    if (variant.neuralMemory.persistent) badges.push(variant.neuralMemory.indicatorLabel)
    badges.push(variant.speculative.statusLabel)
    if (variant.rollout.atomicUpgrade && variant.rollout.rollbackSupported) badges.push('SHA-256 Rollback')

    return {
      id: variant.id,
      name: variant.name,
      repo: variant.repo,
      releaseStage: variant.releaseStage,
      authorizedOnly: variant.authorizedOnly,
      locked: !accessible,
      installed,
      active,
      fits: recommendedQuant !== null,
      recommendedQuant,
      badges,
      variant,
    }
  })
}

/** Opens the composer's model menu the way a press would. False when the page has no composer to open it on. */
export function openModelPicker(): boolean {
  if (typeof document === 'undefined') return false
  const chip = document.querySelector<HTMLElement>('[data-slot="mind"] [data-slot="model-picker"]')
  if (!chip) return false
  chip.focus()
  // The picker opens on a key or a real press, not a synthetic click().
  chip.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  return true
}
