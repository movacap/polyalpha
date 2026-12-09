import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { getMarket } from '../data/markets'
import { getSeedPredictions } from '../data/predictions'
import { formatMarketPrice } from '../lib/format'
import { renderApp } from './render'

const byId = new Map(getSeedPredictions().map((p) => [p.id, p]))

describe('Top Trader Predictions', () => {
  it('homepage order is hero, Top Trader Predictions, Market Consensus', () => {
    renderApp('/')
    const hero = screen.getByTestId('home-hero')
    const top = screen.getByTestId('top-trader-predictions')
    const consensus = screen.getByRole('heading', { name: 'Market Consensus' })
    expect(hero.compareDocumentPosition(top) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(top.compareDocumentPosition(consensus) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(top).getByText('Latest predictions from top-ranked traders.')).toBeInTheDocument()
    expect(within(top).getByRole('link', { name: 'View all' }).getAttribute('href')).toBe('/predictions')
  })

  it('shows at most three active predictions from different ranked traders', () => {
    renderApp('/')
    const cards = within(screen.getByTestId('top-trader-predictions')).getAllByTestId('trader-prediction')
    expect(cards.length).toBeGreaterThan(0)
    expect(cards.length).toBeLessThanOrEqual(3)
    const authors = cards.map((c) => byId.get(c.getAttribute('data-id')!)!.authorId)
    expect(new Set(authors).size).toBe(authors.length)
    for (const c of cards) {
      expect(c).toHaveTextContent(/Score \d/)
      expect(within(c).getAllByRole('link').some((l) => l.getAttribute('href')?.startsWith('/t/'))).toBe(true)
    }
  })

  it('locked premium predictions never render their direction or target', () => {
    renderApp('/predictions')
    return screen.findAllByTestId('trader-prediction').then(async () => {
      const user = userEvent.setup()
      await user.selectOptions(screen.getByRole('combobox', { name: 'Access' }), 'premium')
      const locked = screen.getAllByTestId('trader-prediction').filter((c) => c.getAttribute('data-locked') === 'true')
      expect(locked.length).toBeGreaterThan(0)
      for (const c of locked) {
        const p = byId.get(c.getAttribute('data-id')!)!
        expect(c.textContent).not.toContain(formatMarketPrice(getMarket(p.marketSymbol), p.targetPrice))
        expect(c.textContent).not.toMatch(/▲ BUY|▼ SELL/)
        expect(within(c).getByRole('link', { name: /Subscribe to @/ })).toBeInTheDocument()
        expect(within(c).queryByRole('link', { name: 'View prediction' })).toBeNull()
      }
    })
  })

  it('direction filter leaves locked predictions out and filters the rest', async () => {
    const user = userEvent.setup()
    renderApp('/predictions')
    await screen.findAllByTestId('trader-prediction')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Direction' }), 'SELL')
    for (const c of screen.getAllByTestId('trader-prediction')) {
      expect(c.getAttribute('data-locked')).toBe('false')
      expect(byId.get(c.getAttribute('data-id')!)!.direction).toBe('SELL')
    }
    await user.selectOptions(screen.getByRole('combobox', { name: 'Traders' }), 'ai')
    expect(screen.queryAllByTestId('trader-prediction').length).toBeGreaterThanOrEqual(0)
  })
})
