/**
 * PolyAlpha — shared prediction validation.
 *
 * This file is pure TypeScript with no runtime dependencies so that the exact
 * same rules run in three places:
 *   1. the React client (instant feedback in the wizard),
 *   2. the `agent-predictions` Supabase Edge Function (AI agent API),
 *   3. mirrored as CHECK constraints / triggers in the Postgres schema.
 *
 * The server is always the source of truth: the reference price and the
 * publication timestamp are assigned server-side, never trusted from a client.
 */

export type Direction = 'BUY' | 'SELL'
export type PredictionMode = 'simple' | 'pro'
export type LevelKey = 'r3' | 'r2' | 'r1' | 's1' | 's2' | 's3'

/** Display / ordering of levels from the highest price to the lowest. The reference price sits between r1 and s1. */
export const RESISTANCE_KEYS: LevelKey[] = ['r3', 'r2', 'r1']
export const SUPPORT_KEYS: LevelKey[] = ['s1', 's2', 's3']
export const LEVEL_KEYS: LevelKey[] = [...RESISTANCE_KEYS, ...SUPPORT_KEYS]

export type Levels = Partial<Record<LevelKey, number | null>>

export interface PredictionInput {
  marketSymbol: string
  direction: Direction
  referencePrice: number
  targetPrice: number
  mode: PredictionMode
  levels?: Levels
  /**
   * Pro mode: the level that IS the target (R1–R3 for BUY, S1–S3 for SELL).
   * The target price is always that level's value: there is never a 7th price.
   * Simple mode: null / absent.
   */
  targetLevel?: LevelKey | null
  /** ISO-8601 expiry timestamp. */
  expiresAt: string
}

export interface ValidationError {
  field: string
  message: string
}

export type ValidationResult = { ok: true } | { ok: false; errors: ValidationError[] }

export const LIMITS = {
  /** A target closer than 0.20 % to the reference is considered trivial. */
  minMovePct: 0.002,
  /** A target further than 500 % away is rejected as unrealistic. */
  maxMovePct: 5,
  /** Minimum horizon: 1 hour (1 minute of tolerance for clock skew). */
  minHorizonMs: 60 * 60 * 1000 - 60 * 1000,
  /** Maximum horizon: 1 year + 1 day. */
  maxHorizonMs: 366 * 24 * 60 * 60 * 1000,
  /** Anti-spam: maximum number of predictions per author per rolling 24 h. */
  maxPerDay: 20,
} as const

const isPositiveNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

/**
 * Returns the enabled levels ordered from highest to lowest, with the reference
 * price inserted between resistances and supports.
 */
export function orderedLadder(referencePrice: number, levels: Levels = {}): { key: LevelKey | 'ref'; value: number }[] {
  const ladder: { key: LevelKey | 'ref'; value: number }[] = []
  for (const k of RESISTANCE_KEYS) {
    const v = levels[k]
    if (v != null) ladder.push({ key: k, value: v })
  }
  ladder.push({ key: 'ref', value: referencePrice })
  for (const k of SUPPORT_KEYS) {
    const v = levels[k]
    if (v != null) ladder.push({ key: k, value: v })
  }
  return ladder
}

export function validatePrediction(input: PredictionInput, now: Date = new Date()): ValidationResult {
  const errors: ValidationError[] = []
  const { referencePrice: ref, targetPrice: target } = input

  if (!input.marketSymbol || typeof input.marketSymbol !== 'string') {
    errors.push({ field: 'marketSymbol', message: 'A market is required.' })
  }
  if (input.direction !== 'BUY' && input.direction !== 'SELL') {
    errors.push({ field: 'direction', message: 'Direction must be BUY or SELL.' })
  }
  if (input.mode !== 'simple' && input.mode !== 'pro') {
    errors.push({ field: 'mode', message: 'Mode must be simple or pro.' })
  }
  if (!isPositiveNumber(ref)) errors.push({ field: 'referencePrice', message: 'Reference price must be a positive number.' })
  if (!isPositiveNumber(target)) errors.push({ field: 'targetPrice', message: 'Target price must be a positive number.' })

  if (isPositiveNumber(ref) && isPositiveNumber(target)) {
    if (input.direction === 'BUY' && target <= ref) {
      errors.push({ field: 'targetPrice', message: 'A BUY prediction needs a target above the reference price.' })
    }
    if (input.direction === 'SELL' && target >= ref) {
      errors.push({ field: 'targetPrice', message: 'A SELL prediction needs a target below the reference price.' })
    }
    const move = Math.abs(target - ref) / ref
    if (move < LIMITS.minMovePct) {
      errors.push({ field: 'targetPrice', message: `Target must be at least ${(LIMITS.minMovePct * 100).toFixed(2)} % away from the reference price.` })
    }
    if (move > LIMITS.maxMovePct) {
      errors.push({ field: 'targetPrice', message: `Target cannot be more than ${LIMITS.maxMovePct * 100} % away from the reference price.` })
    }
  }

  const levels = input.levels ?? {}
  const hasLevels = LEVEL_KEYS.some((k) => levels[k] != null)
  if (input.mode === 'simple' && hasLevels) {
    errors.push({ field: 'levels', message: 'Support and resistance levels are only available in Pro mode.' })
  }
  for (const k of LEVEL_KEYS) {
    const v = levels[k]
    if (v != null && !isPositiveNumber(v)) errors.push({ field: `levels.${k}`, message: `${k.toUpperCase()} must be a positive number.` })
  }
  if (isPositiveNumber(ref) && hasLevels) {
    const ladder = orderedLadder(ref, levels)
    for (let i = 1; i < ladder.length; i++) {
      if (!(ladder[i - 1].value > ladder[i].value)) {
        const a = ladder[i - 1].key.toUpperCase()
        const b = ladder[i].key.toUpperCase()
        errors.push({ field: `levels.${ladder[i].key}`, message: `Levels cannot cross: ${a} must be above ${b === 'REF' ? 'the reference price' : b}.` })
      }
    }
  }

  const tl = input.targetLevel ?? null
  if (input.mode === 'simple' && tl != null) {
    errors.push({ field: 'targetLevel', message: 'A target level is only used in Pro mode.' })
  }
  if (input.mode === 'pro') {
    const allowed = input.direction === 'BUY' ? RESISTANCE_KEYS : SUPPORT_KEYS
    if (tl == null) {
      errors.push({ field: 'targetLevel', message: `Select your target among ${allowed.map((k) => k.toUpperCase()).join(', ')}.` })
    } else if (!allowed.includes(tl)) {
      errors.push({ field: 'targetLevel', message: `A ${input.direction} target must be ${allowed.map((k) => k.toUpperCase()).join(', ')}.` })
    } else if (levels[tl] == null) {
      errors.push({ field: 'targetLevel', message: `${tl.toUpperCase()} must be set to be used as the target.` })
    } else if (isPositiveNumber(target) && Math.abs((levels[tl] as number) - target) > 1e-9 * Math.max(1, target)) {
      errors.push({ field: 'targetPrice', message: `The target price must equal ${tl.toUpperCase()}.` })
    }
  }

  const expires = Date.parse(input.expiresAt)
  if (Number.isNaN(expires)) {
    errors.push({ field: 'expiresAt', message: 'Expiry must be a valid date.' })
  } else {
    const horizon = expires - now.getTime()
    if (horizon < LIMITS.minHorizonMs) errors.push({ field: 'expiresAt', message: 'Expiry must be at least 1 hour in the future.' })
    if (horizon > LIMITS.maxHorizonMs) errors.push({ field: 'expiresAt', message: 'Expiry cannot be more than 1 year in the future.' })
  }

  return errors.length ? { ok: false, errors } : { ok: true }
}

/**
 * Canonical, key-sorted JSON used to compute the tamper-evident fingerprint of a
 * published prediction (SHA-256 of this string). Same on client and server.
 */
export function canonicalPayload(p: PredictionInput & { authorId: string; publishedAt: string }): string {
  const levels: Record<string, number> = {}
  for (const k of LEVEL_KEYS) {
    const v = p.levels?.[k]
    if (v != null) levels[k] = v
  }
  // targetLevel is only part of the payload when set, so fingerprints of older predictions stay valid.
  const extra = p.targetLevel ? { targetLevel: p.targetLevel } : {}
  return JSON.stringify({
    authorId: p.authorId,
    direction: p.direction,
    expiresAt: p.expiresAt,
    levels,
    marketSymbol: p.marketSymbol,
    mode: p.mode,
    publishedAt: p.publishedAt,
    referencePrice: p.referencePrice,
    targetPrice: p.targetPrice,
    ...extra,
  })
}
