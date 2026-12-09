import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { getSeedPredictions } from '../data/predictions'
import { evaluate } from '../lib/evaluations'
import { renderApp } from './render'

const norm = (s: string | null | undefined) => (s ?? '').replace(/[  \s$]/g, '').replace(',', '.')

describe('Prediction detail (design system)', () => {
  const pro = getSeedPredictions().find((p) => p.mode === 'pro' && !p.premium && evaluate(p).resolved && Object.values(p.levels).filter((v) => v != null).length >= 3)!

  it('follows the information hierarchy with the chart visible by default', () => {
    renderApp(`/p/${pro.id}`)
    const order = [/^(Current|Final) price$/, /^Price target( · [RS][123])?$/, /^Reference price$/, /^Target progress$/, /^Price levels/].map((r) => screen.getAllByText(r)[0])
    const chart = screen.getByTestId('prediction-chart')
    expect(order[1].compareDocumentPosition(chart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(chart.compareDocumentPosition(order[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    for (let i = 1; i < order.length; i++) expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    for (const id of ['1H', '4H', '1D', '1W', '1M']) expect(screen.getByRole('radio', { name: id })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Full screen' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Line chart' })).toBeInTheDocument()
  })

  it('lists levels, reference and target in descending price order (expandable)', async () => {
    const user = userEvent.setup()
    renderApp(`/p/${pro.id}`)
    expect(screen.queryByTestId('price-ladder')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Price levels/ }))
    const rows = screen.getAllByTestId(/^ladder-/)
    const keys = rows.map((r) => r.dataset.testid!.replace('ladder-', ''))
    expect(keys).toContain('ref')
    // Pro: the target is one of the levels, never a separate row.
    expect(keys).not.toContain('target')
    expect(screen.getByTestId(`ladder-${pro.targetLevel}`)).toHaveTextContent('TARGET ✓')
    const values = rows.map((r) => Number(norm(r.querySelector('.price-secondary')?.textContent)))
    for (let i = 1; i < values.length; i++) expect(values[i - 1]).toBeGreaterThan(values[i])
  })

  it('shows large direction and locked timeframe cards that the chart interval never changes', async () => {
    const user = userEvent.setup()
    renderApp(`/p/${pro.id}`)
    const dir = screen.getByTestId('direction-card')
    const tf = screen.getByTestId('timeframe-card')
    expect(dir).toHaveTextContent(pro.direction)
    expect(dir).not.toHaveTextContent(/Bullish|Bearish/)
    expect(dir.className).toContain(pro.direction === 'BUY' ? 'bg-buy-soft' : 'bg-sell-soft')
    const before = tf.textContent
    expect(before).toMatch(/^Timeframe\d+ (hours?|days?|year)$/)
    expect(before).not.toMatch(/🔒/)
    // Hierarchy: asset name, prices, then direction / timeframe, then the chart.
    const target = screen.getAllByText(/^Price target/)[0]
    expect(target.compareDocumentPosition(dir) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(tf.compareDocumentPosition(screen.getByTestId('prediction-chart')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // No duplicate small direction pill in the header.
    expect(screen.getByRole('heading', { level: 1 }).parentElement).not.toHaveTextContent(/\b(BUY|SELL)\b/)
    for (const id of ['1H', '1W', '1M']) {
      await user.click(screen.getByRole('radio', { name: id }))
      expect(screen.getByTestId('timeframe-card').textContent).toBe(before)
    }
  })

  it('main action buttons are full width', () => {
    renderApp(`/p/${pro.id}`)
    expect(screen.getByRole('button', { name: 'Verify fingerprint' }).className).toMatch(/min-h-\[76px\].*w-full/)
  })
})
