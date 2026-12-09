import { RESISTANCE_KEYS, SUPPORT_KEYS, type LevelKey, type Levels } from '../../supabase/functions/_shared/validation'
import { formatMarketPrice, formatPct, stepFor } from '../lib/format'
import { levelBounds, setLevel, sliderRange, toggleLevel } from '../lib/levels'
import type { Market } from '../types'
import { NumberField, Slider } from './NumberField'
import { Toggle, cx } from './ui'

/**
 * Pro mode: R3, R2, R1, reference, S1, S2, S3 — each optional, each with its
 * own slider and large numeric field. Crossing is prevented on every change.
 */
export function LevelLadder({ market, reference, amplitude, levels, onChange, target, direction }: { market: Market; reference: number; amplitude: number; levels: Levels; onChange: (l: Levels) => void; target?: number; direction?: 'BUY' | 'SELL' }) {
  const step = stepFor(market.decimals)
  const row = (key: LevelKey) => {
    const value = levels[key]
    const enabled = value != null
    const isRes = key.startsWith('r')
    const range = sliderRange(key, reference, amplitude, market.decimals)
    const bounds = enabled ? levelBounds(key, reference, levels, market.decimals) : null
    const color = isRes ? '#059669' : '#dc2626'
    return (
      <div key={key} className={cx('rounded-3xl bg-card p-4 transition-opacity', !enabled && 'opacity-60')} data-testid={`level-${key}`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className={cx('flex h-10 w-12 items-center justify-center rounded-xl text-base font-black', isRes ? 'bg-buy-soft text-buy' : 'bg-sell-soft text-sell')}>{key.toUpperCase()}</span>
            <span className="text-base text-muted">{isRes ? 'Resistance' : 'Support'}</span>
          </div>
          <div className="flex items-center gap-3">
            {enabled && <span className={cx('num text-base font-semibold', isRes ? 'text-buy' : 'text-sell')}>{formatPct((value - reference) / reference)}</span>}
            <Toggle label={`Enable ${key.toUpperCase()}`} checked={enabled} onChange={(on) => onChange(toggleLevel(levels, key, on, reference, amplitude, market.decimals))} />
          </div>
        </div>
        {enabled && bounds && (
          <div className="mt-4 space-y-2">
            <NumberField size="lg" label={`${key.toUpperCase()} price`} value={value} decimals={market.decimals} onCommit={(n) => onChange(setLevel(levels, key, n, reference, market.decimals))} />
            <Slider
              label={`${key.toUpperCase()} slider`}
              value={value}
              min={Math.max(range.min, bounds.min)}
              max={Math.min(range.max, bounds.max === Infinity ? range.max : bounds.max)}
              step={step}
              color={color}
              onChange={(n) => onChange(setLevel(levels, key, n, reference, market.decimals))}
            />
          </div>
        )}
      </div>
    )
  }
  const refRow = (
    <div key="ref" className="rounded-3xl bg-card p-4" data-testid="level-ref">
      <div className="mb-2 text-base font-semibold text-muted">Reference price</div>
      <div className="rounded-2xl bg-white px-5 py-3 price-secondary">{formatMarketPrice(market, reference)}</div>
    </div>
  )
  const targetRow = target != null && (
    <div key="target" className="rounded-3xl bg-card p-4" data-testid="level-target">
      <div className="mb-2 flex items-center justify-between">
        <span className={cx('rounded-xl px-3 py-1.5 text-base font-black text-white', direction === 'SELL' ? 'bg-sell' : 'bg-buy')}>Target</span>
        <span className={cx('num text-base font-semibold', direction === 'SELL' ? 'text-sell' : 'text-buy')}>{formatPct((target - reference) / reference)}</span>
      </div>
      <div className={cx('rounded-2xl bg-white px-5 py-3 price-secondary', direction === 'SELL' ? 'text-sell' : 'text-buy')}>{formatMarketPrice(market, target)}</div>
    </div>
  )
  // Fixed slots R3…S3 with the target inserted at its price position.
  const slots: { key: LevelKey | 'ref'; value: number | null }[] = [
    ...RESISTANCE_KEYS.map((k) => ({ key: k, value: levels[k] ?? null })),
    { key: 'ref' as const, value: reference },
    ...SUPPORT_KEYS.map((k) => ({ key: k, value: levels[k] ?? null })),
  ]
  const items: React.ReactNode[] = []
  let placed = target == null
  for (const s of slots) {
    if (!placed && s.value != null && s.value < (target as number)) {
      items.push(targetRow)
      placed = true
    }
    items.push(s.key === 'ref' ? refRow : row(s.key))
  }
  if (!placed) items.push(targetRow)
  return (
    <div className="space-y-4">
      {items}
      <p className="pt-1 text-sm text-muted">Levels are always kept in order R3 › R2 › R1 › reference › S1 › S2 › S3. A level can never cross its neighbour.</p>
    </div>
  )
}
