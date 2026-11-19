import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@hanzo/ui', () => {
  const part = ({
    children,
    'data-slot': slot,
    'data-parity-key': parity,
    'aria-label': label,
    'aria-pressed': pressed,
  }: {
    children?: ReactNode
    'data-slot'?: string
    'data-parity-key'?: string
    'aria-label'?: string
    'aria-pressed'?: boolean
  }) =>
    createElement(
      'div',
      { 'data-slot': slot, 'data-parity-key': parity, 'aria-label': label, 'aria-pressed': pressed },
      children,
    )
  return {
    Anchor: ({ children, href }: { children?: ReactNode; href?: string }) =>
      createElement('a', { href }, children),
    Box: part,
    Input: ({ value, placeholder }: { value?: string; placeholder?: string }) =>
      createElement('input', { defaultValue: value, placeholder }),
    Separator: () => createElement('hr'),
    Text: part,
    XStack: part,
    YStack: part,
  }
})

vi.mock('@hanzo/iam/react', () => ({
  useIam: () => ({ isAuthenticated: true, accessToken: 'tok_test' }),
  useIamIdentity: () => ({ email: 'z@zoo.ngo' }),
}))

import {
  calculateTopupQuote,
  discountPercentForCredits,
  parsePaymentMethods,
  UsageTopup,
} from './UsageTopup'

describe('UsageTopup', () => {
  it('computes volume discounts and totals across preset and custom tiers', () => {
    expect(calculateTopupQuote('100', '')).toEqual({
      creditsCents: 10_000,
      discountPct: 10,
      discountCents: 1_000,
      totalDueCents: 9_000,
    })
    expect(calculateTopupQuote('250', '')).toEqual({
      creditsCents: 25_000,
      discountPct: 20,
      discountCents: 5_000,
      totalDueCents: 20_000,
    })
    expect(calculateTopupQuote('1000', '')).toEqual({
      creditsCents: 100_000,
      discountPct: 30,
      discountCents: 30_000,
      totalDueCents: 70_000,
    })
    expect(calculateTopupQuote('other', '50')).toEqual({
      creditsCents: 5_000,
      discountPct: 0,
      discountCents: 0,
      totalDueCents: 5_000,
    })
    expect(discountPercentForCredits(30_000)).toBe(20)
  })

  it('normalizes saved card rows and sorts the default card first', () => {
    const methods = parsePaymentMethods({
      methods: [
        { id: 'pm_2', card: { brand: 'mastercard', last4: '8888' }, isDefault: false },
        { id: 'pm_1', card: { brand: 'visa', last4: '4657' }, isDefault: true },
      ],
    })
    expect(methods).toHaveLength(2)
    expect(methods[0]).toMatchObject({ id: 'pm_1', brand: 'Visa', last4: '4657', isDefault: true })
    expect(methods[1]).toMatchObject({ id: 'pm_2', brand: 'Mastercard', last4: '8888' })
  })

  it('renders all 9 ui-port topology regions in populated saved-card state', () => {
    const html = renderToStaticMarkup(
      createElement(UsageTopup, {
        onBack: () => {},
        planLabel: 'Ultra',
        accountEmail: 'z@zoo.ngo',
        initialMethods: [{ id: 'pm_visa', brand: 'Visa', last4: '4657', isDefault: true }],
      }),
    )

    expect(html).toContain('data-parity-key="usage-topup.back"')
    expect(html).toContain('Need more usage?')
    expect(html).toContain('Choose an amount to start. You can always buy more later.')
    expect(html).toContain('your Ultra plan')
    expect(html).toContain('z@zoo.ngo')
    expect(html).toContain('$100')
    expect(html).toContain('Save 10%')
    expect(html).toContain('$250')
    expect(html).toContain('Save 20%')
    expect(html).toContain('$1,000')
    expect(html).toContain('Save 30%')
    expect(html).toContain('Other')
    expect(html).toContain('$100.00')
    expect(html).toContain('Save 10% ($10.00)')
    expect(html).toContain('$90.00')
    expect(html).toContain('Visa •••• 4657')
    expect(html).toContain('Supplemental Consumer Credit Terms')
    expect(html).toContain('Pay $90.00 now')
  })

  it('renders empty card state cleanly when no payment method is saved yet', () => {
    const html = renderToStaticMarkup(
      createElement(UsageTopup, {
        onBack: () => {},
        planLabel: 'Pro',
        accountEmail: 'z@zoo.ngo',
        initialMethods: [],
      }),
    )

    expect(html).toContain('Add a payment card to pay')
    expect(html).toContain('Continue · $90.00')
  })
})
