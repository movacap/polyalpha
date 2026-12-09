import { LIMITS, RESISTANCE_KEYS, SUPPORT_KEYS, type LevelKey, type Levels } from '../../supabase/functions/_shared/validation'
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

/**
 * Pro mode target selection: the target is one of the trader's own levels
 * (R1–R3 for BUY, S1–S3 for SELL). Tapping a card selects it.
 */
export function TargetPicker({ market, reference, direction, levels, selected, onSelect }: { market: Market; reference: number; direction: 'BUY' | 'SELL'; levels: Levels; selected: LevelKey | null; onSelect: (k: LevelKey) => void }) {
  const keys = direction === 'BUY' ? RESISTANCE_KEYS : SUPPORT_KEYS
  const buy = direction === 'BUY'
  return (
    <div className="space-y-3" role="radiogroup" aria-label="Target level">
      {keys.map((k) => {
        const v = levels[k]
        const on = selected === k
        const tooClose = v != null && Math.abs(v - reference) / reference < LIMITS.minMovePct
        const disabled = v == null || tooClose
        return (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={`${k.toUpperCase()} as target`}
            disabled={disabled}
            onClick={() => onSelect(k)}
            data-testid={`target-${k}`}
            className={cx(
              'block w-full rounded-3xl border-2 p-4 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50',
              on ? (buy ? 'border-buy bg-buy-soft' : 'border-sell bg-sell-soft') : 'border-card bg-card hover:bg-gray-200',
            )}
          >
            <div className="flex items-center justify-between gap-3">
              <span className={cx('flex h-10 min-w-12 items-center justify-center rounded-xl px-2 text-base font-black', buy ? 'bg-buy-soft text-buy' : 'bg-sell-soft text-sell', on && 'bg-white')}>{k.toUpperCase()}</span>
              {on && <span className={cx('rounded-xl px-3 py-1.5 text-sm font-black text-white', buy ? 'bg-buy' : 'bg-sell')}>TARGET ✓</span>}
            </div>
            <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-2 rounded-2xl bg-white px-4 py-3">
              {v != null ? (
                <>
                  <span className={cx('price-secondary', buy ? 'text-buy' : 'text-sell')}>{formatMarketPrice(market, v)}</span>
                  <span className={cx('ml-auto num text-[15px] font-semibold', buy ? 'text-buy' : 'text-sell')}>{formatPct((v - reference) / reference)}</span>
                </>
              ) : (
                <span className="text-base text-muted">Not set: enable it in the previous step</span>
              )}
            </div>
            {tooClose && <div className="mt-2 text-sm text-sell">Too close to the reference (min {(LIMITS.minMovePct * 100).toFixed(2)} %)</div>}
          </button>
        )
      })}
    </div>
  )
}
