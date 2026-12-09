import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { getSeedPredictions } from '../data/predictions'
import { evaluate, evaluateLevelsOf } from '../lib/evaluations'
import { renderApp } from './render'

describe('technical level performance', () => {
  it('profile shows support / resistance cards right after directions and targets, and the technical section', () => {
    renderApp('/t/sofiaalv')
    const dir = screen.getByText('Directions correct')
    const targets = screen.getByText('Targets hit')
    const sup = screen.getByTestId('support-accuracy')
    const res = screen.getByTestId('resistance-accuracy')
    expect(dir.compareDocumentPosition(sup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(targets.compareDocumentPosition(res) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(sup.parentElement).toBe(dir.closest('.grid'))

    const section = screen.getByTestId('technical-performance')
    expect(within(section).getByText('Technical Score')).toBeInTheDocument()
    for (const k of ['R1', 'R2', 'R3', 'S1', 'S2', 'S3']) expect(within(section).getByTestId(`acc-${k.toLowerCase()}`)).toHaveTextContent(`${k} accuracy`)
    for (const label of ['Levels published', 'Levels tested', 'Levels validated', 'Levels broken', 'Untested', 'Unresolved', 'Level coverage']) expect(within(section).getAllByText(label).length).toBeGreaterThan(0)
    expect(screen.getByRole('img', { name: 'Technical accuracy over time' })).toBeInTheDocument()
  })

  it('prediction detail shows each level status, kept independent from the target', async () => {
    const user = userEvent.setup()
    const p = getSeedPredictions().find((x) => x.mode === 'pro' && !x.premium && evaluate(x).resolved && evaluateLevelsOf(x).some((l) => l.status === 'validated'))!
    renderApp(`/p/${p.id}`)
    await user.click(screen.getByRole('button', { name: /Price levels/ }))
    for (const l of evaluateLevelsOf(p)) {
      const chip = screen.getByTestId(`status-${l.key}`)
      expect(chip).toHaveTextContent(/Validated|Broken|Untested|Unresolved/)
      if (l.status === 'validated') expect(screen.getByTestId(`ladder-${l.key}`)).toHaveTextContent(/(Rejection|Bounce) confirmed/)
    }
    expect(screen.getByTestId(`ladder-${p.targetLevel}`)).toHaveTextContent(/Target (hit|not reached)/)
  })

  it('leaderboard ranks by Technical Score and filters by asset, timeframe and period', async () => {
    const user = userEvent.setup()
    renderApp('/traders')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Rank by' }), 'technical')
    const values = screen.getAllByTestId('row-metric').map((e) => e.textContent!)
    const nums = values.filter((v) => v !== '—').map((v) => Number(v.replace(',', '.')))
    expect(nums.length).toBeGreaterThan(3)
    expect(screen.getByText(/ranked by Technical Score/)).toBeInTheDocument()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Rank by' }), 'r1')
    expect(screen.getAllByTestId('row-metric')[0].textContent).toMatch(/%|—/)

    const before = screen.getAllByTestId('trader-row').length
    await user.selectOptions(screen.getByRole('combobox', { name: 'Category' }), 'commodities')
    const after = screen.getAllByTestId('trader-row').length
    expect(after).toBeLessThan(before)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Timeframe' }), '7D')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Period' }), '90d')
    expect(screen.queryAllByTestId('trader-row').length).toBeLessThanOrEqual(after)
  })

  it('compares two traders on every metric', async () => {
    const user = userEvent.setup()
    renderApp('/compare?a=quantum7&b=leamartin')
    await screen.findByTestId('compare-table')
    for (const id of ['score', 'technical', 'direction', 'target', 'support', 'resistance', 'r1', 'r2', 'r3', 's1', 's2', 's3']) expect(screen.getByTestId(`cmp-${id}`)).toBeInTheDocument()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Trader B' }), 'sofiaalv')
    expect(screen.getAllByText('Sofia Alvarez').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('img', { name: 'Technical accuracy over time' }).length + screen.queryAllByText('No tested level yet').length).toBe(2)
  })

  it('the methodology page shows the locked rules and the backtest', async () => {
    renderApp('/methodology')
    expect(await screen.findByText(/Technical levels · levels-v1.0/, {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.getByText(/Technical Score · tech-v1.0/)).toBeInTheDocument()
    expect(screen.getByTestId('backtest-BTC')).toHaveTextContent('passed')
  })
})
