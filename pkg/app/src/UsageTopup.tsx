'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { useIam, useIamIdentity } from '@hanzo/iam/react'
import { label } from '@hanzo/build/plan'
import { Anchor, Box, Input, Separator, Text, XStack, YStack } from '@hanzo/ui'
import { ArrowLeft, Check, ChevronDown, CreditCard, Info } from 'lucide-react'
import { api } from './lib/api'
import { setCreditsAfterAllowance } from './lib/limits'
import { list } from './lib/list'
import { BAD } from './lib/mix'
import { dollars, payUrl } from './lib/pay'
import { bearer, org, scope } from './lib/session'
import { useTier } from './lib/tier'
import { site } from './where'

export interface TopupPreset {
  id: '100' | '250' | '1000' | 'other'
  creditsCents: number | null
  discountPct: number
}

export const TOPUP_PRESETS: readonly TopupPreset[] = [
  { id: '100', creditsCents: 10_000, discountPct: 10 },
  { id: '250', creditsCents: 25_000, discountPct: 20 },
  { id: '1000', creditsCents: 100_000, discountPct: 30 },
  { id: 'other', creditsCents: null, discountPct: 0 },
] as const

export interface SavedPaymentMethod {
  id: string
  brand: string
  last4: string
  expMonth?: number
  expYear?: number
  isDefault?: boolean
  provider?: string
}

export interface TopupQuote {
  creditsCents: number
  discountPct: number
  discountCents: number
  totalDueCents: number
}

/** Discount tier applied to any credit purchase amount (including custom `Other` entries). */
export function discountPercentForCredits(creditsCents: number): number {
  if (creditsCents >= 100_000) return 30
  if (creditsCents >= 25_000) return 20
  if (creditsCents >= 10_000) return 10
  return 0
}

/** Pure quote calculation for the inline summary breakdown (`Usage credits`, `Discount`, `Total due`). */
export function calculateTopupQuote(presetId: TopupPreset['id'], customDollars: string): TopupQuote {
  const preset = TOPUP_PRESETS.find((p) => p.id === presetId) ?? TOPUP_PRESETS[0]
  if (preset.creditsCents !== null) {
    const discountCents = Math.round((preset.creditsCents * preset.discountPct) / 100)
    return {
      creditsCents: preset.creditsCents,
      discountPct: preset.discountPct,
      discountCents,
      totalDueCents: preset.creditsCents - discountCents,
    }
  }
  const parsed = Number.parseFloat(customDollars.replace(/[^0-9.]/g, ''))
  const validDollars = Number.isFinite(parsed) && parsed > 0 ? Math.min(50_000, Math.max(5, Math.round(parsed * 100) / 100)) : 0
  const creditsCents = Math.round(validDollars * 100)
  const discountPct = discountPercentForCredits(creditsCents)
  const discountCents = Math.round((creditsCents * discountPct) / 100)
  return {
    creditsCents,
    discountPct,
    discountCents,
    totalDueCents: creditsCents - discountCents,
  }
}

/** Normalize raw payment method rows returned by `/v1/billing/methods` or `/v1/billing/portal/methods`. */
export function parsePaymentMethods(payload: unknown): SavedPaymentMethod[] {
  const container = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
  const rawRows = Array.isArray(payload)
    ? payload
    : list<Record<string, unknown>>(container.methods ?? container.paymentMethods ?? container.data)
  const out: SavedPaymentMethod[] = []
  for (const row of rawRows) {
    if (!row || typeof row !== 'object') continue
    const card = row.card && typeof row.card === 'object' ? (row.card as Record<string, unknown>) : row
    const id = String(row.id ?? row.paymentMethodId ?? '').trim()
    const last4 = String(card.last4 ?? row.last4 ?? '').trim()
    if (!id || !last4) continue
    const rawBrand = String(card.brand ?? row.brand ?? row.network ?? 'Card').trim()
    const brand = rawBrand ? rawBrand.charAt(0).toUpperCase() + rawBrand.slice(1) : 'Card'
    out.push({
      id,
      brand,
      last4,
      expMonth: typeof card.expMonth === 'number' ? card.expMonth : typeof card.exp_month === 'number' ? card.exp_month : undefined,
      expYear: typeof card.expYear === 'number' ? card.expYear : typeof card.exp_year === 'number' ? card.exp_year : undefined,
      isDefault: Boolean(row.isDefault ?? row.default),
      provider: typeof row.provider === 'string' ? row.provider : undefined,
    })
  }
  return out.sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)))
}

function CardBrandBadge({ brand }: { brand: string }) {
  const upper = brand.toUpperCase()
  const short = upper.includes('VISA')
    ? 'VISA'
    : upper.includes('MASTER')
      ? 'MC'
      : upper.includes('AMEX') || upper.includes('AMERICAN')
        ? 'AMEX'
        : null

  if (!short) {
    return (
      <XStack
        width={28}
        height={18}
        rounded={4}
        items="center"
        justify="center"
        bg="var(--secondary)"
        borderWidth={1}
        borderColor="var(--border)"
      >
        <CreditCard size={12} color="var(--foreground)" aria-hidden />
      </XStack>
    )
  }

  return (
    <XStack
      minW={28}
      height={18}
      px={4}
      rounded={4}
      items="center"
      justify="center"
      bg="var(--primary)"
    >
      <Text fontSize={9.5} lineHeight={12} fontWeight="700" color="var(--primary-foreground)" letterSpacing={0.3}>
        {short}
      </Text>
    </XStack>
  )
}

export interface UsageTopupProps {
  onBack?: () => void
  onCompleted?: () => void
  planLabel?: string | null
  accountEmail?: string | null
  initialMethods?: SavedPaymentMethod[]
  methodsLoading?: boolean
}

/**
 * Inline credit top-up flow inside `Settings -> Usage` (`showSettings('usage:topup')`).
 *
 * Converges to the 9-region screen topology contract (`ui-port`):
 *   1. `<- Usage` back navigation
 *   2. `Need more usage?` title + subtitle
 *   3. `Credits go to your {Plan} plan · {email}` pill
 *   4. 4-card amount preset selector (`$100`, `$250`, `$1,000`, `Other`) with volume discount pills
 *   5. 12-month credit expiration notice banner
 *   6. Line-item summary (`Usage credits`, `Discount`, `Total due`)
 *   7. Saved payment method picker (`GET /v1/billing/methods`) with add-card fallback
 *   8. Consumer credit terms disclosure
 *   9. Primary `Pay $X.XX now` button charging `/v1/billing/topup` + turning on usage credits in-place
 */
export function UsageTopup({
  onBack,
  onCompleted,
  planLabel: planLabelProp,
  accountEmail: accountEmailProp,
  initialMethods,
  methodsLoading: methodsLoadingProp,
}: UsageTopupProps) {
  const { t } = useI18n()
  const { isAuthenticated } = useIam()
  const identity = useIamIdentity()
  const currentOrg = org()
  const { tier, reload: reloadTier } = useTier(isAuthenticated && planLabelProp === undefined, currentOrg)

  const [presetId, setPresetId] = useState<TopupPreset['id']>('100')
  const [customDollars, setCustomDollars] = useState('50')
  const [methods, setMethods] = useState<SavedPaymentMethod[]>(initialMethods ?? [])
  const [loadingMethods, setLoadingMethods] = useState<boolean>(methodsLoadingProp ?? initialMethods === undefined)
  const [selectedMethodId, setSelectedMethodId] = useState<string>(initialMethods?.[0]?.id ?? '')
  const [menuOpen, setMenuOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [paidCreditsCents, setPaidCreditsCents] = useState<number | null>(null)

  useEffect(() => {
    if (initialMethods !== undefined) {
      setMethods(initialMethods)
      setSelectedMethodId((prev) => prev || initialMethods[0]?.id || '')
      setLoadingMethods(Boolean(methodsLoadingProp))
      return
    }
    const token = bearer()
    if (!isAuthenticated || !token) {
      setLoadingMethods(false)
      return
    }
    const abort = new AbortController()
    setLoadingMethods(true)
    const headers = scope()
    fetch(`${api()}/v1/billing/methods`, { headers, signal: abort.signal })
      .then(async (res) => {
        if (res.ok) return res.json()
        const fallback = await fetch(`${api()}/v1/billing/portal/methods`, { headers, signal: abort.signal })
        return fallback.ok ? fallback.json() : { methods: [] }
      })
      .then((body) => {
        if (abort.signal.aborted) return
        const parsed = parsePaymentMethods(body)
        setMethods(parsed)
        if (parsed.length > 0) setSelectedMethodId((prev) => prev || parsed[0].id)
      })
      .catch(() => {
        if (!abort.signal.aborted) setMethods([])
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoadingMethods(false)
      })
    return () => abort.abort()
  }, [initialMethods, methodsLoadingProp, isAuthenticated, currentOrg])

  const resolvedPlanName = useMemo(() => {
    if (planLabelProp !== undefined) return planLabelProp
    if (!tier) return null
    const l = label(tier.plan, tier.tier?.name)
    if (!l) return tier.planName ?? null
    return `${l.name}${l.tag ? ` ${l.tag}` : ''}`
  }, [planLabelProp, tier])

  const resolvedEmail = accountEmailProp !== undefined ? accountEmailProp : (identity?.email ?? null)
  const quote = useMemo(() => calculateTopupQuote(presetId, customDollars), [presetId, customDollars])
  const selectedMethod = useMemo(
    () => methods.find((m) => m.id === selectedMethodId) ?? null,
    [methods, selectedMethodId],
  )

  const openHostedCardTopup = useCallback(() => {
    const here = typeof window !== 'undefined' ? window.location.href : undefined
    const amountDollars = quote.totalDueCents > 0 ? String(Math.round(quote.totalDueCents / 100)) : undefined
    const url = payUrl('/amount/card', {
      org: currentOrg,
      amount: amountDollars,
      returnUrl: here,
    })
    if (typeof window !== 'undefined') window.location.assign(url)
  }, [currentOrg, quote.totalDueCents])

  const handlePayNow = useCallback(async () => {
    if (submitting || quote.totalDueCents <= 0) return
    setError(null)
    if (!selectedMethod) {
      openHostedCardTopup()
      return
    }
    setSubmitting(true)
    try {
      const res = await fetch(`${api()}/v1/billing/topup`, {
        method: 'POST',
        headers: {
          ...scope(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amountCents: quote.totalDueCents,
          creditCents: quote.creditsCents,
          currency: 'usd',
          paymentMethodId: selectedMethod.id,
          ...(selectedMethod.provider ? { provider: selectedMethod.provider } : {}),
        }),
      })
      if (!res.ok) {
        let detail = ''
        try {
          const body = (await res.json()) as { detail?: string; message?: string; error?: string }
          detail = body.detail ?? body.message ?? body.error ?? ''
        } catch {
          // non-JSON error
        }
        throw new Error(detail || t('Payment could not be completed ({status}).', { status: res.status }))
      }
      await setCreditsAfterAllowance(true).catch(() => {})
      reloadTier()
      setPaidCreditsCents(quote.creditsCents)
      onCompleted?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Payment failed. Try again or use hosted checkout.'))
    } finally {
      setSubmitting(false)
    }
  }, [submitting, quote, selectedMethod, openHostedCardTopup, reloadTier, onCompleted, t])

  return (
    <YStack gap={18} maxW={640} width="100%" data-slot="usage-topup" data-parity-key="usage-topup.root">
      {/* 1. Back navigation */}
      {onBack ? (
        <XStack items="center" data-parity-key="usage-topup.back">
          <XStack
            render="button"
            {...{ type: 'button' }}
            data-slot="usage-topup-back"
            onPress={onBack}
            items="center"
            gap={6}
            py={4}
            px={2}
            rounded={6}
            bg="transparent"
            borderWidth={0}
            cursor="pointer"
            hoverStyle={{ opacity: 0.85 }}
          >
            <ArrowLeft size={14} color="var(--muted-foreground)" aria-hidden data-i18n-mirror />
            <Text fontSize={13} lineHeight={18} color="$soft" fontWeight="500">
              {t('Usage')}
            </Text>
          </XStack>
        </XStack>
      ) : null}

      {/* 2. Headline & subtitle */}
      <YStack gap={4} data-parity-key="usage-topup.header">
        <Text fontSize={22} lineHeight={28} fontWeight="600" color="$ink">
          {t('Need more usage?')}
        </Text>
        <Text fontSize={13.5} lineHeight={19} color="$soft">
          {t('Choose an amount to start. You can always buy more later.')}
        </Text>
      </YStack>

      {/* 3. Target plan & identity pill */}
      {resolvedPlanName || resolvedEmail ? (
        <XStack
          self="flex-start"
          px={14}
          py={9}
          rounded={10}
          bg="var(--surface-card-emphasis)"
          borderWidth={1}
          borderColor="var(--border)"
          items="center"
          gap={4}
          flexWrap="wrap"
          data-slot="usage-topup-target"
          data-parity-key="usage-topup.target"
        >
          <Text fontSize={13} lineHeight={18} color="$soft">
            {t('Credits go to')}{' '}
            <Text fontSize={13} lineHeight={18} fontWeight="600" color="$ink">
              {resolvedPlanName
                ? t('your {plan} plan', { plan: resolvedPlanName })
                : t('your account')}
            </Text>
            {resolvedEmail ? ` · ${resolvedEmail}` : ''}
          </Text>
        </XStack>
      ) : null}

      {paidCreditsCents !== null ? (
        <YStack
          p={18}
          rounded={12}
          bg="var(--surface-card-emphasis)"
          borderWidth={1}
          borderColor="var(--border-selected)"
          gap={12}
          data-slot="usage-topup-success"
        >
          <XStack items="center" gap={10}>
            <XStack
              width={24}
              height={24}
              rounded={999}
              bg="var(--primary)"
              items="center"
              justify="center"
            >
              <Check size={14} color="var(--primary-foreground)" aria-hidden />
            </XStack>
            <Text fontSize={15} lineHeight={20} fontWeight="600" color="$ink">
              {t('{amount} in usage credits added', { amount: dollars(paidCreditsCents / 100) })}
            </Text>
          </XStack>
          <Text fontSize={13} lineHeight={18} color="$soft">
            {t('Usage credits are now turned on for your account and ready to use immediately.')}
          </Text>
          {onBack ? (
            <XStack justify="flex-end">
              <Box
                render="button"
                {...{ type: 'button' }}
                onPress={onBack}
                px={16}
                py={8}
                rounded={8}
                bg="var(--foreground)"
                cursor="pointer"
              >
                <Text fontSize={13} lineHeight={18} fontWeight="600" color="var(--background)">
                  {t('Back to Usage')}
                </Text>
              </Box>
            </XStack>
          ) : null}
        </YStack>
      ) : (
        <>
          {/* 4. 4-card amount preset grid */}
          <YStack gap={10} data-parity-key="usage-topup.amounts">
            <XStack
              width="100%"
              gap={10}
              flexWrap="wrap"
            >
              {TOPUP_PRESETS.map((preset) => {
                const selected = preset.id === presetId
                const title =
                  preset.creditsCents !== null
                    ? `$${(preset.creditsCents / 100).toLocaleString('en-US')}`
                    : t('Other')

                return (
                  <YStack
                    key={preset.id}
                    render="button"
                    {...{ type: 'button' }}
                    data-slot={`usage-topup-preset-${preset.id}`}
                    aria-pressed={selected}
                    onPress={() => {
                      setPresetId(preset.id)
                      setError(null)
                    }}
                    flex={1}
                    minW={124}
                    minH={76}
                    p={14}
                    rounded={10}
                    justify="space-between"
                    items="flex-start"
                    cursor="pointer"
                    bg={selected ? 'var(--surface-card-emphasis)' : 'var(--card)'}
                    borderWidth={1}
                    borderColor={selected ? 'var(--ring)' : 'var(--border)'}
                    hoverStyle={{ borderColor: selected ? 'var(--ring)' : 'var(--border-selected)' }}
                  >
                    <Text fontSize={15} lineHeight={20} fontWeight="600" color="$ink">
                      {title}
                    </Text>
                    {preset.discountPct > 0 ? (
                      <XStack
                        px={7}
                        py={2}
                        rounded={6}
                        bg={selected ? 'var(--secondary)' : 'var(--surface-card-emphasis)'}
                        borderWidth={1}
                        borderColor={selected ? 'var(--ring)' : 'var(--border)'}
                      >
                        <Text
                          fontSize={11}
                          lineHeight={15}
                          fontWeight="500"
                          color={selected ? '$ink' : '$soft'}
                        >
                          {t('Save {pct}%', { pct: preset.discountPct })}
                        </Text>
                      </XStack>
                    ) : (
                      <Box height={19} />
                    )}
                  </YStack>
                )
              })}
            </XStack>

            {presetId === 'other' ? (
              <XStack
                px={14}
                py={10}
                rounded={10}
                bg="var(--card)"
                borderWidth={1}
                borderColor="var(--border)"
                items="center"
                gap={8}
                data-slot="usage-topup-custom-amount"
              >
                <Text fontSize={14} fontWeight="600" color="$soft">
                  $
                </Text>
                <Input
                  unstyled
                  value={customDollars}
                  onChange={(e) => setCustomDollars(e.target.value)}
                  placeholder="50"
                  aria-label={t('Custom credit amount in USD')}
                  flex={1}
                  fontSize={14}
                  color="var(--foreground)"
                />
                <Text fontSize={12} color="$soft">
                  USD
                </Text>
              </XStack>
            ) : null}
          </YStack>

          {/* 5. Expiration callout banner */}
          <XStack
            px={14}
            py={11}
            rounded={10}
            bg="var(--card)"
            borderWidth={1}
            borderColor="var(--border)"
            items="center"
            gap={10}
            data-slot="usage-topup-expiry"
            data-parity-key="usage-topup.expiry"
          >
            <Info size={15} color="var(--muted-foreground)" aria-hidden />
            <Text fontSize={12.5} lineHeight={18} color="$soft" flex={1}>
              {t('New credits expire 12 months from the date of purchase.')}{' '}
              <Anchor
                href={site('/legal/terms')}
                target="_blank"
                rel="noopener noreferrer"
                color="$ink"
                textDecorationLine="underline"
              >
                {t('Learn more')}
              </Anchor>
            </Text>
          </XStack>

          {/* 6. Line-item summary card */}
          <YStack
            p={16}
            rounded={10}
            bg="var(--surface-card-emphasis)"
            borderWidth={1}
            borderColor="var(--border)"
            gap={10}
            data-slot="usage-topup-summary"
            data-parity-key="usage-topup.summary"
          >
            <XStack items="center" justify="space-between" gap={12}>
              <Text fontSize={13} lineHeight={18} color="$soft">
                {t('Usage credits')}
              </Text>
              <Text fontSize={13} lineHeight={18} fontWeight="500" color="$ink" fontVariant={['tabular-nums']}>
                {dollars(quote.creditsCents / 100)}
              </Text>
            </XStack>

            {quote.discountPct > 0 ? (
              <XStack items="center" justify="space-between" gap={12}>
                <XStack items="center" gap={5}>
                  <Text fontSize={13} lineHeight={18} color="$soft">
                    {t('Discount')}
                  </Text>
                  <Info size={12.5} color="var(--muted-foreground)" aria-hidden />
                </XStack>
                <Text fontSize={13} lineHeight={18} fontWeight="500" color="$ink" fontVariant={['tabular-nums']}>
                  {t('Save {pct}% ({amount})', {
                    pct: quote.discountPct,
                    amount: dollars(quote.discountCents / 100),
                  })}
                </Text>
              </XStack>
            ) : null}

            <Separator />

            <XStack items="center" justify="space-between" gap={12}>
              <Text fontSize={13.5} lineHeight={19} fontWeight="600" color="$ink">
                {t('Total due')}
              </Text>
              <Text fontSize={15} lineHeight={20} fontWeight="600" color="$ink" fontVariant={['tabular-nums']}>
                {dollars(quote.totalDueCents / 100)}
              </Text>
            </XStack>
          </YStack>

          {/* 7. Payment method selector */}
          <YStack gap={6} position="relative" data-parity-key="usage-topup.payment-method">
            <XStack
              render="button"
              {...{ type: 'button' }}
              data-slot="usage-topup-method-trigger"
              onPress={() => {
                if (methods.length > 0) setMenuOpen((v) => !v)
                else openHostedCardTopup()
              }}
              width="100%"
              minH={44}
              px={14}
              py={10}
              rounded={10}
              bg="var(--surface-card-emphasis)"
              borderWidth={1}
              borderColor="var(--border)"
              items="center"
              justify="space-between"
              gap={10}
              cursor="pointer"
              hoverStyle={{ borderColor: 'var(--border-selected)' }}
            >
              <XStack items="center" gap={10} minW={0} flex={1}>
                <CardBrandBadge brand={selectedMethod?.brand ?? 'Card'} />
                <Text fontSize={13.5} lineHeight={19} fontWeight="500" color="$ink" numberOfLines={1}>
                  {loadingMethods
                    ? t('Loading saved payment methods…')
                    : selectedMethod
                      ? `${selectedMethod.brand} •••• ${selectedMethod.last4}`
                      : t('Add a payment card to pay')}
                </Text>
              </XStack>
              <ChevronDown size={15} color="var(--muted-foreground)" aria-hidden />
            </XStack>

            {menuOpen && methods.length > 0 ? (
              <YStack
                p={6}
                rounded={10}
                bg="var(--popover)"
                borderWidth={1}
                borderColor="var(--border)"
                gap={2}
                data-slot="usage-topup-method-menu"
              >
                {methods.map((m) => {
                  const chosen = m.id === selectedMethod?.id
                  return (
                    <XStack
                      key={m.id}
                      render="button"
                      {...{ type: 'button' }}
                      onPress={() => {
                        setSelectedMethodId(m.id)
                        setMenuOpen(false)
                      }}
                      px={10}
                      py={8}
                      rounded={7}
                      items="center"
                      justify="space-between"
                      gap={10}
                      bg={chosen ? 'var(--secondary)' : 'transparent'}
                      borderWidth={0}
                      cursor="pointer"
                      hoverStyle={{ bg: 'var(--secondary)' }}
                    >
                      <XStack items="center" gap={10}>
                        <CardBrandBadge brand={m.brand} />
                        <Text fontSize={13} lineHeight={18} color="$ink">
                          {`${m.brand} •••• ${m.last4}`}
                        </Text>
                      </XStack>
                      {chosen ? <Check size={14} color="var(--foreground)" aria-hidden /> : null}
                    </XStack>
                  )
                })}
                <Separator my={4} />
                <XStack
                  render="button"
                  {...{ type: 'button' }}
                  onPress={() => {
                    setMenuOpen(false)
                    openHostedCardTopup()
                  }}
                  px={10}
                  py={8}
                  rounded={7}
                  items="center"
                  gap={10}
                  bg="transparent"
                  borderWidth={0}
                  cursor="pointer"
                  hoverStyle={{ bg: 'var(--secondary)' }}
                >
                  <CreditCard size={14} color="var(--muted-foreground)" aria-hidden />
                  <Text fontSize={13} lineHeight={18} color="$soft">
                    {t('Use a different card or manage payment methods…')}
                  </Text>
                </XStack>
              </YStack>
            ) : null}
          </YStack>

          {/* 8. Legal & credit disclosure */}
          <Text fontSize={12} lineHeight={17.5} color="$soft" data-parity-key="usage-topup.disclosure">
            {t(
              'By clicking Pay now, you allow Hanzo to charge your card in the amount above. New usage credits expire 12 months from the date of purchase. Paying also turns on usage credits for this account. Purchasing usage credits is subject to the',
            )}{' '}
            <Anchor
              href={site('/legal/terms')}
              target="_blank"
              rel="noopener noreferrer"
              color="var(--ring)"
              textDecorationLine="underline"
            >
              {t('Supplemental Consumer Credit Terms')}
            </Anchor>
            .
          </Text>

          {error ? (
            <Text role="alert" fontSize={12.5} lineHeight={18} color={BAD} data-slot="usage-topup-error">
              {error}
            </Text>
          ) : null}

          {/* 9. Primary Pay CTA */}
          <XStack width="100%" justify="flex-end" pt={2} data-parity-key="usage-topup.cta">
            <Box
              render="button"
              {...{ type: 'button', disabled: submitting || quote.totalDueCents <= 0 }}
              data-slot="usage-topup-submit"
              onPress={() => void handlePayNow()}
              px={16}
              py={9}
              rounded={8}
              bg="var(--foreground)"
              borderWidth={0}
              cursor={submitting || quote.totalDueCents <= 0 ? 'default' : 'pointer'}
              opacity={submitting || quote.totalDueCents <= 0 ? 0.6 : 1}
              hoverStyle={{ opacity: 0.92 }}
            >
              <Text fontSize={13.5} lineHeight={19} fontWeight="600" color="var(--background)" fontVariant={['tabular-nums']}>
                {submitting
                  ? t('Processing…')
                  : selectedMethod
                    ? t('Pay {amount} now', { amount: dollars(quote.totalDueCents / 100) })
                    : t('Continue · {amount}', { amount: dollars(quote.totalDueCents / 100) })}
              </Text>
            </Box>
          </XStack>
        </>
      )}
    </YStack>
  )
}
