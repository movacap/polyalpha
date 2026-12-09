import { fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { renderApp } from './render'

const norm = (s: string | null | undefined) => (s ?? '').replace(/[  ]/g, ' ')

describe('Create prediction wizard', () => {
  it('walks through the 5 steps, one question per step, and publishes a locked prediction', async () => {
    const user = userEvent.setup()
    renderApp('/create')

    expect(screen.getByRole('heading', { name: 'Which market?' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Bitcoin/ }))

    expect(screen.getByRole('heading', { name: 'Up or down?' })).toBeInTheDocument()
    expect(screen.getByText(/current price/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /SELL/ }))

    expect(screen.getByRole('heading', { name: 'Where will the price go?' })).toBeInTheDocument()
    const target = screen.getByLabelText('Target price') as HTMLInputElement
    await user.click(target)
    await user.clear(target)
    await user.type(target, '87827,50{Enter}')
    expect(norm(target.value)).toBe('87 827,50')
    expect(norm(screen.getByTestId('target-pct').textContent)).toMatch(/^−\d/)
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    expect(screen.getByRole('heading', { name: 'By when?' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '7 days' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    expect(screen.getByRole('heading', { name: 'Review & publish' })).toBeInTheDocument()
    expect(screen.getByText(/locked and timestamped/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Publish Prediction' }))

    expect(await screen.findByRole('heading', { name: 'Prediction published' })).toBeInTheDocument()
    expect(screen.getByText(/SHA-256 [0-9a-f]{64}/)).toBeInTheDocument()
  })

  it('a SELL target typed above the price is clamped below the reference', async () => {
    const user = userEvent.setup()
    renderApp('/create?market=ETH')
    await user.click(screen.getByRole('button', { name: /SELL/ }))
    const target = screen.getByLabelText('Target price') as HTMLInputElement
    await user.click(target)
    await user.clear(target)
    await user.type(target, '999999{Enter}')
    expect(screen.getByTestId('target-pct').textContent).toMatch(/−0,20/)
  })

  it('Pro mode shows R3…S3 in order and prevents crossing on manual input and sliders', async () => {
    const user = userEvent.setup()
    renderApp('/create?market=BTC')
    await user.click(screen.getByRole('button', { name: /BUY/ }))
    await user.click(screen.getByRole('radio', { name: 'Pro' }))

    const order = ['r3', 'r2', 'r1', 'ref', 's1', 's2', 's3'].map((k) => screen.getByTestId(`level-${k}`))
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }

    const r1 = within(screen.getByTestId('level-r1')).getByLabelText('R1 price') as HTMLInputElement
    const r2 = within(screen.getByTestId('level-r2')).getByLabelText('R2 price') as HTMLInputElement
    const parse = (s: string) => Number(norm(s).replace(/ /g, '').replace(',', '.'))
    await user.click(r1)
    await user.clear(r1)
    await user.type(r1, '9999999{Enter}')
    expect(parse(r1.value)).toBeCloseTo(parse(r2.value) - 0.01, 2)

    const s1Slider = within(screen.getByTestId('level-s1')).getByLabelText('S1 slider') as HTMLInputElement
    fireEvent.change(s1Slider, { target: { value: '99999999' } })
    const s1 = within(screen.getByTestId('level-s1')).getByLabelText('S1 price') as HTMLInputElement
    const ref = screen.getByTestId('level-ref').textContent ?? ''
    expect(parse(s1.value)).toBeLessThan(parse(ref.replace(/[^\d,\s  ]/g, '')))
  })

  it('Pro: 6 steps, the target is picked among the resistances and follows the level value', async () => {
    const user = userEvent.setup()
    renderApp('/create?market=BTC')
    await user.click(screen.getByRole('button', { name: /BUY/ }))
    await user.click(screen.getByRole('radio', { name: 'Pro' }))
    expect(screen.getByText(/Step 3 of 6/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Target price')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    expect(screen.getByRole('heading', { name: 'Which level is your target?' })).toBeInTheDocument()
    expect(screen.queryByTestId('target-s1')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
    await user.click(screen.getByTestId('target-r2'))
    expect(screen.getByTestId('target-r2')).toHaveTextContent('TARGET ✓')
    expect(screen.getByTestId('target-r2')).toHaveAttribute('aria-checked', 'true')

    // Go back, move R2: the target follows.
    await user.click(screen.getByRole('button', { name: 'Back' }))
    const r2 = within(screen.getByTestId('level-r2')).getByLabelText('R2 price') as HTMLInputElement
    await user.click(r2)
    await user.clear(r2)
    await user.type(r2, '98000{Enter}')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(norm(screen.getByTestId('target-r2').textContent)).toMatch(/98 000,00/)
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getByRole('button', { name: '7 days' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByText('Target · R2')).toBeInTheDocument()
    expect(screen.getByText('R2 · TARGET ✓')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Publish Prediction' }))
    expect(await screen.findByRole('heading', { name: 'Prediction published' })).toBeInTheDocument()
    expect(screen.getByText('Target · R2')).toBeInTheDocument()
    expect(norm(document.body.textContent)).toMatch(/98 000,00 \$/)
  })

  it('Pro: disabling the selected target level clears the selection', async () => {
    const user = userEvent.setup()
    renderApp('/create?market=BTC')
    await user.click(screen.getByRole('button', { name: /SELL/ }))
    await user.click(screen.getByRole('radio', { name: 'Pro' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getByTestId('target-s1'))
    await user.click(screen.getByRole('button', { name: 'Back' }))
    await user.click(screen.getByRole('switch', { name: 'Enable S1' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByTestId('target-s1')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
  })

  it('custom timeframe uses a date picker', async () => {
    const user = userEvent.setup()
    renderApp('/create?market=XAU')
    await user.click(screen.getByRole('button', { name: /BUY/ }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getByRole('button', { name: 'Custom date' }))
    expect(screen.getByLabelText('Expiry date & time')).toBeInTheDocument()
  })
})
