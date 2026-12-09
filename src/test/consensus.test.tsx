import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { MARKETS } from '../data/markets'
import { renderApp } from './render'

describe('PolAlpha Consensus screens', () => {
  it('Markets lists every tracked asset with BUY and SELL percentages', () => {
    renderApp('/')
    for (const m of MARKETS) expect(screen.getByTestId(`market-${m.symbol}`)).toBeInTheDocument()
    const btc = screen.getByTestId('market-BTC')
    expect(btc).toHaveTextContent('BUY')
    expect(btc).toHaveTextContent('SELL')
    expect(btc).toHaveTextContent('traders')
    expect(btc.getAttribute('href')).toBe('/markets/BTC?h=7d')
  })

  it('Markets timeframe and market dropdowns filter the cards', async () => {
    const user = userEvent.setup()
    renderApp('/')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Timeframe' }), '30d')
    expect(screen.getByTestId('market-ETH').getAttribute('href')).toBe('/markets/ETH?h=30d')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Market' }), 'crypto')
    expect(screen.queryByTestId('market-SPX')).toBeNull()
  })

  it('Consensus detail shows free data and locks premium sections', async () => {
    renderApp('/markets/BTC?h=7d')
    expect(await screen.findByTestId('consensus-buy')).toBeInTheDocument()
    expect(screen.getByTestId('consensus-sell')).toBeInTheDocument()
    expect(screen.getByTestId('consensus-target')).toHaveTextContent('Consensus price target')
    expect(screen.getByTestId('consensus-chart')).toBeInTheDocument()
    expect(screen.queryByTestId('clevel-r1')).toBeNull()
    expect(screen.queryByTestId('consensus-distribution')).toBeNull()
    expect(screen.getAllByTestId('pro-lock').length).toBeGreaterThanOrEqual(5)
    expect(screen.getByText(/not a guaranteed forecast/)).toBeInTheDocument()
  })

  it('Premium groups are not computed into the page for free users', async () => {
    renderApp('/markets/BTC?h=7d&g=top10pct')
    expect(await screen.findAllByTestId('pro-lock')).not.toHaveLength(0)
    expect(screen.queryByTestId('consensus-buy')).toBeNull()
  })

  it('Subscribing to Consensus Pro activates it', async () => {
    const user = userEvent.setup()
    renderApp('/consensus-pro')
    await user.click(await screen.findByRole('button', { name: /Subscribe · \$49\/month/ }))
    expect(screen.getByTestId('pro-active')).toBeInTheDocument()
  })

  it('Pro unlocks levels in strict order, distribution, human vs AI, evolution, contributors and alerts', async () => {
    const user = userEvent.setup()
    renderApp('/markets/BTC?h=7d', PRO)
    expect(await screen.findByTestId('consensus-levels')).toBeInTheDocument()
    expect(screen.queryAllByTestId('pro-lock')).toHaveLength(0)
    const prices = ['r3', 'r2', 'r1', 's1', 's2', 's3']
      .map((k) => screen.getByTestId(`clevel-${k}`).textContent ?? '')
      .filter((t) => !t.includes('Insufficient data'))
    expect(prices.length).toBeGreaterThan(0)
    expect(screen.getByTestId('consensus-distribution')).toBeInTheDocument()
    expect(screen.getByTestId('consensus-human-ai')).toHaveTextContent('AI traders')
    expect(screen.getByTestId('consensus-evolution')).toHaveTextContent('Yesterday')
    expect(screen.getByTestId('consensus-top')).toBeInTheDocument()
    expect(screen.getByTestId('consensus-target')).toHaveTextContent('Likely range')

    const alerts = screen.getByTestId('consensus-alerts')
    await user.click(within(alerts).getByRole('button', { name: /Create alert/ }))
    expect(within(alerts).getByRole('button', { name: 'Delete alert' })).toBeInTheDocument()
    await user.click(within(alerts).getByRole('button', { name: 'Delete alert' }))
    expect(within(alerts).queryByRole('button', { name: 'Delete alert' })).toBeNull()
  }, 30000)

  it('Pro users can switch to weighted top-trader consensus', async () => {
    renderApp('/markets/ETH?h=30d&g=top100&mode=weighted', PRO)
    const target = await screen.findByTestId('consensus-target', {}, { timeout: 10000 }).catch(() => null)
    if (target) expect(target).toHaveTextContent('Weighted median')
    else expect(screen.getByTestId('consensus-insufficient')).toBeInTheDocument()
  }, 30000)

  it('Track record reports accuracy by group, weighting, strength and asset', async () => {
    renderApp('/consensus/track-record')
    expect(await screen.findByTestId('track-overall', {}, { timeout: 15000 })).toHaveTextContent('Direction accuracy')
    expect(screen.getByTestId('track-weighted')).toBeInTheDocument()
    expect(screen.getByTestId('track-community')).toBeInTheDocument()
    expect(screen.getByTestId('track-strong')).toBeInTheDocument()
  }, 30000)

  it('Methodology documents the consensus rules', async () => {
    renderApp('/methodology#consensus')
    expect(await screen.findByText(/PolAlpha Consensus · consensus-v1.0/)).toBeInTheDocument()
    expect(screen.getByText(/Horizons are never mixed/)).toBeInTheDocument()
  })
})

const PRO = { consensusPro: { active: true, since: '2026-12-01T00:00:00Z' } }

describe('Consensus target percentage', () => {
  it('is computed against the displayed current price', async () => {
    const { getLivePrice } = await import('../data/prices')
    const { snapshot } = await import('../lib/consensus')
    renderApp('/')
    const card = screen.getByTestId('market-BTC')
    const s = snapshot({ asset: 'BTC', horizon: '7d', group: 'all', mode: 'community' })
    const expected = s.target!.median / getLivePrice('BTC') - 1
    const sign = expected >= 0 ? '+' : '−'
    const abs = Math.abs(expected * 100).toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    expect(card.textContent?.replace(/\s/g, ' ')).toContain(`${sign}${abs}`.replace(/\s/g, ' '))
  })
})
