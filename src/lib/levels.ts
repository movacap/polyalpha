/**
 * Support / resistance ladder logic for Pro mode.
 *
 * Order (highest → lowest): R3 > R2 > R1 > reference > S1 > S2 > S3.
 * Every setter clamps the new value so that no level can ever cross a
 * neighbour, whether it comes from a slider or from manual input.
 */
import { LEVEL_KEYS, LIMITS, RESISTANCE_KEYS, type Direction, type LevelKey, type Levels } from '../../supabase/functions/_shared/validation'
import { roundTo, stepFor } from './format'

export const AMPLITUDES = [0.05, 0.1, 0.2, 0.5] as const

const isResistance = (k: LevelKey) => (RESISTANCE_KEYS as string[]).includes(k)

/** Slider range for a level, given the selected amplitude. */
export function sliderRange(key: LevelKey | 'target', ref: number, amplitude: number, decimals: number, direction?: Direction) {
  const step = stepFor(decimals)
  const up = { min: roundTo(ref + step, decimals), max: roundTo(ref * (1 + amplitude), decimals) }
  const down = { min: roundTo(Math.max(step, ref * (1 - amplitude)), decimals), max: roundTo(ref - step, decimals) }
  if (key === 'target') return direction === 'SELL' ? down : up
  return isResistance(key) ? up : down
}

/**
 * Hard bounds of a level: strictly between its nearest enabled neighbours
 * (the reference price is always a neighbour for R1/S1 side).
 */
export function levelBounds(key: LevelKey, ref: number, levels: Levels, decimals: number) {
  const step = stepFor(decimals)
  const ladder: { key: LevelKey | 'ref'; value: number | null }[] = [
    ...RESISTANCE_KEYS.map((k) => ({ key: k, value: levels[k] ?? null })),
    { key: 'ref' as const, value: ref },
    ...LEVEL_KEYS.filter((k) => !isResistance(k)).map((k) => ({ key: k, value: levels[k] ?? null })),
  ]
  const idx = ladder.findIndex((l) => l.key === key)
  let upper = Infinity
  for (let i = idx - 1; i >= 0; i--) {
    if (ladder[i].value != null) {
      upper = ladder[i].value as number
      break
    }
  }
  let lower = 0
  for (let i = idx + 1; i < ladder.length; i++) {
    if (ladder[i].value != null) {
      lower = ladder[i].value as number
      break
    }
  }
  return { min: roundTo(lower + step, decimals), max: upper === Infinity ? Infinity : roundTo(upper - step, decimals) }
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

/** Sets a level, clamped so it cannot cross its neighbours. Returns a new object. */
export function setLevel(levels: Levels, key: LevelKey, value: number, ref: number, decimals: number): Levels {
  if (!Number.isFinite(value)) return levels
  const { min, max } = levelBounds(key, ref, levels, decimals)
  if (min > max) return levels
  return { ...levels, [key]: roundTo(clamp(value, min, max), decimals) }
}

/** Default ladder evenly spread within the amplitude: R1 = ref·(1+a/4), R2 = a/2, R3 = 3a/4 (mirrored for supports). */
export function defaultLevels(ref: number, amplitude: number, decimals: number): Levels {
  const r = (f: number) => roundTo(ref * (1 + amplitude * f), decimals)
  const s = (f: number) => roundTo(ref * (1 - amplitude * f), decimals)
  return { r1: r(0.25), r2: r(0.5), r3: r(0.75), s1: s(0.25), s2: s(0.5), s3: s(0.75) }
}

/** Enables or disables an optional level. When enabling, it is placed in the middle of its free gap. */
export function toggleLevel(levels: Levels, key: LevelKey, enabled: boolean, ref: number, amplitude: number, decimals: number): Levels {
  if (!enabled) return { ...levels, [key]: null }
  if (levels[key] != null) return levels
  const { min, max } = levelBounds(key, ref, levels, decimals)
  const range = sliderRange(key, ref, amplitude, decimals)
  const lo = Math.max(min, isResistance(key) ? min : range.min)
  const hi = Math.min(max, isResistance(key) ? range.max : max)
  if (lo > hi) {
    if (min > max) return levels // no room at all
    return { ...levels, [key]: roundTo((min + Math.min(max, min * 1.01)) / 2, decimals) }
  }
  return { ...levels, [key]: roundTo((lo + hi) / 2, decimals) }
}

/** Re-clamps every enabled level against the (possibly new) reference price, top-down from the reference outward. */
export function normalizeLevels(levels: Levels, ref: number, decimals: number): Levels {
  let out: Levels = { ...levels }
  for (const k of ['r1', 'r2', 'r3', 's1', 's2', 's3'] as LevelKey[]) {
    const v = out[k]
    if (v != null) out = setLevel(out, k, v, ref, decimals)
  }
  return out
}

/** Clamps a target to the side imposed by the direction and to the validation limits. */
export function clampTarget(value: number, ref: number, direction: Direction, decimals: number): number {
  if (!Number.isFinite(value)) return ref
  const step = stepFor(decimals)
  if (direction === 'BUY') {
    const min = Math.max(ref * (1 + LIMITS.minMovePct), ref + step)
    return roundTo(clamp(value, Math.ceil(min / step) * step, ref * (1 + LIMITS.maxMovePct)), decimals)
  }
  const max = Math.min(ref * (1 - LIMITS.minMovePct), ref - step)
  return roundTo(clamp(value, Math.max(step, ref * (1 - Math.min(LIMITS.maxMovePct, 0.99))), Math.floor(max / step) * step), decimals)
}

export function defaultTarget(ref: number, direction: Direction, amplitude: number, decimals: number) {
  const raw = direction === 'BUY' ? ref * (1 + amplitude / 2) : ref * (1 - amplitude / 2)
  return clampTarget(raw, ref, direction, decimals)
}
