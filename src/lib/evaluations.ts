import { barsFromPoints, evaluateLevels, type Bar, type LevelEvaluation } from '../../supabase/functions/_shared/levelEngine'
import { getMarket } from '../data/markets'
import { getLivePrice, getSeries, HOUR, MOCK_NOW } from '../data/prices'
import type { Prediction } from '../types'
import { evaluatePrediction, type Evaluation } from './tracking'

const resolvedCache = new Map<string, Evaluation>()

/** Evaluates a prediction against (mock) market data. Fully-expired ones are cached since they can never change. */
export function evaluate(p: Prediction, now = Date.now()): Evaluation {
  const cached = resolvedCache.get(p.id)
  if (cached) return cached
  const e = evaluatePrediction(p, getSeries(p.marketSymbol), now, getLivePrice(p.marketSymbol))
  if (Date.parse(p.expiresAt) <= MOCK_NOW) resolvedCache.set(p.id, e)
  return e
}

const barCache = new Map<string, Bar[]>()
function barsOf(symbol: string) {
  let b = barCache.get(symbol)
  if (!b) {
    b = barsFromPoints(getSeries(symbol))
    barCache.set(symbol, b)
  }
  return b
}

const levelCache = new Map<string, LevelEvaluation[]>()

/**
 * Technical evaluation of every support/resistance level of a prediction
 * (methodology levels-v1.0), on hourly market bars. Only closed bars are used,
 * so a level's status only changes when a new bar closes. Expired predictions are cached.
 */
export function evaluateLevelsOf(p: Prediction): LevelEvaluation[] {
  const hit = levelCache.get(p.id)
  if (hit) return hit
  if (!Object.values(p.levels).some((v) => v != null)) return []
  const out = evaluateLevels(
    { direction: p.direction, referencePrice: p.referencePrice, levels: p.levels, publishedAt: Date.parse(p.publishedAt), expiresAt: Date.parse(p.expiresAt) },
    barsOf(p.marketSymbol),
    { annualVol: getMarket(p.marketSymbol).annualVol, barMs: HOUR, now: MOCK_NOW },
  )
  if (Date.parse(p.expiresAt) <= MOCK_NOW) levelCache.set(p.id, Object.freeze(out) as LevelEvaluation[])
  return out
}
