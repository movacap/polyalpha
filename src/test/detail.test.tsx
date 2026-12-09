import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { getSeedPredictions } from '../data/predictions'
import { evaluate } from '../lib/evaluations'
import { renderApp } from './render'

const norm = (s: string | null | undefined) => (s ?? '').replace(/[  \s$]/g, '').replace(',', '.')

describe('Prediction detail (design system)', () => {
  const pro = getSeedPredictions().find((p) => p.mode === 'pro' && !p.premium && evaluate(p).resolved && Object.values(p.levels).filter((v) => v != null).length >= 3)!

  it('shows current price and price target as separate cards, chart collapsed by default', async () => {
    const user = userEvent.setup()
    renderApp(`/p/${pro.id}`)
    expect(screen.getByText(/^(Current|Final) price$/)).toBeInTheDocument()
    expect(screen.getByText('Price target')).toBeInTheDocument()
    for (const l of ['Reference price', 'Target progress', 'Best progress']) expect(screen.getByText(l)).toBeInTheDocument()
    expect(screen.queryByTestId('price-chart')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Price chart/ }))
    expect(screen.getByTestId('price-chart')).toBeInTheDocument()
  })

  it('lists levels, reference and target in descending price order', () => {
    renderApp(`/p/${pro.id}`)
    const rows = screen.getAllByTestId(/^ladder-/)
    const keys = rows.map((r) => r.dataset.testid!.replace('ladder-', ''))
    expect(keys).toContain('target')
    expect(keys).toContain('ref')
    const values = rows.map((r) => Number(norm(r.querySelector('.price-secondary')?.textContent)))
    for (let i = 1; i < values.length; i++) expect(values[i - 1]).toBeGreaterThan(values[i])
  })

  it('main action buttons are full width', () => {
    renderApp(`/p/${pro.id}`)
    expect(screen.getByRole('button', { name: 'Verify fingerprint' }).className).toMatch(/min-h-\[76px\].*w-full/)
  })
})
