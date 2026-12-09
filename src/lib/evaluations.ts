import { getLivePrice, getSeries, MOCK_NOW } from '../data/prices'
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
