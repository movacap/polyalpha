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
export function LevelLadder({ market, reference, amplitude, levels, onChange }: { market: Market; reference: number; amplitude: number; levels: Levels; onChange: (l: Levels) => void }) {
  const step = stepFor(market.decimals)
  const row = (key: LevelKey) => {
    const value = levels[key]
    const enabled = value != null
    const isRes = key.startsWith('r')
    const range = sliderRange(key, reference, amplitude, market.decimals)
    const bounds = enabled ? levelBounds(key, reference, levels, market.decimals) : null
    const color = isRes ? '#dc2626' : '#059669'
    return (
      <div key={key} className={cx('rounded-2xl border p-3 transition-opacity', enabled ? 'border-line bg-white' : 'border-dashed border-gray-200 bg-white opacity-70')} data-testid={`level-${key}`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className={cx('flex h-9 w-11 items-center justify-center rounded-xl text-sm font-black', isRes ? 'bg-sell-soft text-sell' : 'bg-buy-soft text-buy')}>{key.toUpperCase()}</span>
            <span className="text-sm text-muted">{isRes ? 'Resistance' : 'Support'}</span>
          </div>
          <div className="flex items-center gap-3">
            {enabled && <span className={cx('num text-sm font-semibold', isRes ? 'text-sell' : 'text-buy')}>{formatPct((value - reference) / reference)}</span>}
            <Toggle label={`Enable ${key.toUpperCase()}`} checked={enabled} onChange={(on) => onChange(toggleLevel(levels, key, on, reference, amplitude, market.decimals))} />
          </div>
        </div>
        {enabled && bounds && (
          <div className="mt-3 space-y-1">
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
  return (
    <div className="space-y-2">
      {RESISTANCE_KEYS.map(row)}
      <div className="flex items-center justify-between rounded-2xl bg-ink px-4 py-4 text-white" data-testid="level-ref">
        <span className="text-sm font-semibold opacity-80">Reference price</span>
        <span className="num text-2xl font-bold">{formatMarketPrice(market, reference)}</span>
      </div>
      {SUPPORT_KEYS.map(row)}
      <p className="pt-1 text-xs text-muted">Levels are always kept in order R3 › R2 › R1 › reference › S1 › S2 › S3. A level can never cross its neighbour.</p>
    </div>
  )
}
