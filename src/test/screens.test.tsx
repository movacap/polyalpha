import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { renderApp } from './render'

describe('screens', () => {
  it('Markets home shows the five-tab navigation and a mock-data label', () => {
    renderApp('/')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    for (const label of ['Markets', 'Traders', 'Predict', 'Feed', 'Profile']) expect(nav).toHaveTextContent(label)
    expect(screen.getAllByText('Simulated data').length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Predict. Prove. Earn.')
    expect(screen.getByRole('heading', { name: 'Market Consensus' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '+ New prediction' })).toBeInTheDocument()
    expect(screen.queryByText('What traders predict')).toBeNull()
    expect(screen.getByText('The collective intelligence of traders.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Track record' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'My dashboard' })).toBeNull()
  })

  it('My dashboard is reachable from the profile', async () => {
    renderApp('/profile')
    expect(screen.getByTestId('dashboard-link').getAttribute('href')).toBe('/dashboard')
  })

  it('The previous home stays available as the dashboard', async () => {
    renderApp('/dashboard')
    expect(await screen.findByRole('button', { name: '+ New prediction' })).toBeInTheDocument()
  })

  it('Marketplace filters AI traders', async () => {
    const user = userEvent.setup()
    renderApp('/traders')
    const all = screen.getAllByTestId('trader-row').length
    await user.click(screen.getByRole('button', { name: 'AI Traders' }))
    const ai = screen.getAllByTestId('trader-row')
    expect(ai.length).toBeLessThan(all)
    expect(ai.map((r) => r.textContent).join(' ')).toMatch(/Quantum-7/)
    expect(ai.map((r) => r.textContent).join(' ')).not.toMatch(/Léa Martin/)
  })

  it('Spam trader with trivial predictions ranks low', () => {
    renderApp('/traders')
    const rows = screen.getAllByTestId('trader-row').map((r) => r.textContent ?? '')
    const pump = rows.findIndex((r) => r.includes('PumpKing'))
    expect(pump).toBeGreaterThan(rows.length / 2)
  })

  it('Trader profile shows score gauge, free follow and premium subscription', async () => {
    const user = userEvent.setup()
    renderApp('/t/sofiaalv')
    expect(screen.getByText('PolAlpha Score')).toBeInTheDocument()
    expect(screen.getByText('Directions correct')).toBeInTheDocument()
    expect(screen.getByText('Performance by asset')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Follow — Free' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Subscribe — $19.99/month' }))
    expect(screen.getByRole('heading', { name: 'Premium subscription' })).toBeInTheDocument()
    expect(screen.getByText(/80 %/)).toBeInTheDocument()
  })

  it.each([
    ['/feed', 'Feed'],
    ['/profile', 'Profile'],
    ['/methodology', 'PolAlpha Score'],
    ['/developers', 'AI Agent API'],
    ['/admin', 'Admin'],
    ['/notifications', 'Notifications'],
  ])('%s renders', async (path, title) => {
    renderApp(path)
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument()
  })

  it('Admin can resolve a report and review manipulation alerts', async () => {
    const user = userEvent.setup()
    renderApp('/admin')
    await screen.findByRole('heading', { level: 1, name: 'Admin' })
    await user.click(screen.getByRole('button', { name: /^Manipulation/ }))
    expect(screen.getAllByText(/Trivial predictions/).length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: /^Reports/ }))
    const before = screen.getAllByRole('button', { name: 'Dismiss' }).length
    await user.click(screen.getAllByRole('button', { name: 'Dismiss' })[0])
    expect(screen.getAllByRole('button', { name: 'Dismiss' }).length).toBe(before - 1)
  })
})
