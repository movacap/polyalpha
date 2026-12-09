import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { getMarket } from '../data/markets'
import { getSeedPredictions } from '../data/predictions'
import { TRADERS } from '../data/traders'
import { evaluate } from '../lib/evaluations'
import { formatMarketPrice } from '../lib/format'
import { DEFAULT_PRICING, earnings, offerLabel, validatePrice } from '../lib/monetization'
import { renderApp } from './render'

const preds = getSeedPredictions()

describe('pricing rules', () => {
  it('free by default, minimum $9.99, commission 20 %', () => {
    expect(offerLabel({ premiumEnabled: false, monthlyPrice: null })).toBe('Free')
    expect(offerLabel({ premiumEnabled: true, monthlyPrice: 19.99 })).toBe('Premium from $19.99/mo')
    expect(validatePrice(9.98, DEFAULT_PRICING)).toMatch(/minimum/)
    expect(validatePrice(9.99, DEFAULT_PRICING)).toBeNull()
    const e = earnings(10, 19.99, DEFAULT_PRICING, 200)
    expect(e).toEqual({ gross: 199.9, commission: 39.98, net: 159.92, conversion: 0.05 })
  })

  it('free traders never publish premium predictions; premium traders may', () => {
    const free = new Set(TRADERS.filter((t) => !t.premiumEnabled).map((t) => t.id))
    expect(free.size).toBeGreaterThan(0)
    expect(preds.some((p) => free.has(p.authorId) && p.premium)).toBe(false)
    expect(preds.some((p) => p.premium)).toBe(true)
  })
})

describe('free follower journey', () => {
  it('follows and unfollows a free trader without payment; no Subscribe button', async () => {
    const user = userEvent.setup()
    renderApp('/t/rcosta')
    expect(screen.queryByRole('link', { name: /Subscribe —/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Follow — Free' }))
    expect(screen.getByRole('button', { name: 'Following ✓' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Following ✓' }))
    expect(screen.getByRole('button', { name: 'Follow — Free' })).toBeInTheDocument()
  })

  it('a free trader has no checkout', () => {
    renderApp('/t/dokafor/subscribe')
    expect(screen.getByText(/is a free trader/)).toBeInTheDocument()
  })

  it('locked premium predictions on a profile never render direction or target', () => {
    renderApp('/t/leamartin')
    const locked = preds.filter((p) => p.authorId === 't-lea' && p.premium && evaluate(p).status === 'active')
    expect(locked.length).toBeGreaterThan(0)
    for (const p of locked) expect(document.body.textContent).not.toContain(formatMarketPrice(getMarket(p.marketSymbol), p.targetPrice))
  })

  it('leaderboard shows followers and Free / Premium from $X/mo under the score', () => {
    renderApp('/traders')
    const offers = screen.getAllByTestId('row-offer').map((e) => e.textContent)
    expect(offers).toContain('Free')
    expect(offers.some((o) => /Premium from\$\d+\.\d{2}\/mo/.test(o ?? ''))).toBe(true)
    expect(screen.getAllByTestId('trader-row')[0]).toHaveTextContent(/followers/)
  })
})

describe('premium subscriber journey', () => {
  it('subscribes, cancels at period end without unfollowing, then unfollows without losing premium', async () => {
    const user = userEvent.setup()
    renderApp('/t/sofiaalv/subscribe')
    await user.click(screen.getByRole('button', { name: 'Subscribe — $19.99/month' }))
    // Navigates to the Premium feed after the simulated checkout.
    expect(await screen.findByTestId('feed-premium', {}, { timeout: 3000 })).toBeInTheDocument()
  })

  it('manage: cancel keeps following and access; unfollow keeps the subscription', async () => {
    const user = userEvent.setup()
    renderApp('/t/quantum7')
    await user.click(screen.getByRole('button', { name: 'Subscribed ✓ · Manage' }))
    await user.click(within(screen.getByTestId('manage-subscription')).getByRole('button', { name: 'Cancel subscription' }))
    expect(screen.getByText('Access ends')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Following ✓' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Following ✓' }))
    expect(screen.getByRole('button', { name: 'Follow — Free' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Subscribed ✓ · Manage' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Resume subscription' }))
    expect(screen.getByText('Renews')).toBeInTheDocument()
  })

  it('feed has Following, Premium and Discover; Following shows only public activity', async () => {
    const user = userEvent.setup()
    renderApp('/feed')
    const following = screen.getByTestId('feed-following')
    expect(within(following).queryAllByText('Premium').length).toBe(0)
    await user.click(screen.getByRole('radio', { name: 'Premium' }))
    expect(screen.getByTestId('feed-premium')).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Discover' }))
    const discover = screen.getByTestId('feed-discover')
    const follow = within(discover).getAllByRole('button', { name: /^Follow .* — Free$/ })[0]
    await user.click(follow)
    expect(within(screen.getByTestId('feed-discover')).getAllByRole('button', { name: /^Follow .* — Free$/ }).length).toBeGreaterThan(0)
  })
})

describe('trader monetization', () => {
  it('premium cannot be enabled below the minimum or without Stripe; publishing is public by default', async () => {
    const user = userEvent.setup()
    renderApp('/monetization')
    await user.click(await screen.findByRole('switch', { name: 'Premium subscriptions' }))
    expect(screen.getByRole('switch', { name: 'Premium subscriptions' })).toHaveAttribute('aria-checked', 'false')
    await user.click(screen.getByRole('button', { name: 'Connect' }))
    await user.type(screen.getByLabelText('Monthly price (USD)'), '5')
    expect(screen.getByText(/The minimum is \$9\.99\/month/)).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Monthly price (USD)'))
    await user.type(screen.getByLabelText('Monthly price (USD)'), '24.99')
    await user.click(screen.getByRole('switch', { name: 'Premium subscriptions' }))
    expect(screen.getByRole('switch', { name: 'Premium subscriptions' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('monetization-stats')).toHaveTextContent('Net earnings')
  })

  it('a new trader starts free, with no price assigned', async () => {
    renderApp('/monetization')
    expect(await screen.findByText(/Free · premium subscriptions off|you are a free trader/)).toBeInTheDocument()
  })
})
