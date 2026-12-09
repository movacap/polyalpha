/**
 * Prediction discovery for the marketplace (homepage "Top Trader Predictions"
 * and the "View all" page). Pure selection over the predictions the app already
 * holds and the live leaderboard: nothing here invents statistics.
 */
import { getMarket } from '../data/markets'
import { CURRENT_USER_ID, getTrader } from '../data/traders'
import type { LeaderboardRow } from '../store/AppStore'
import type { AssetClass, Prediction, TimeframeId } from '../types'
import { evaluate } from './evaluations'

const byNewest = (a: Prediction, b: Prediction) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || (a.id < b.id ? -1 : 1)

/** Ranked traders whose PolAlpha Score is official (enough resolved predictions). */
export const isEstablished = (r: LeaderboardRow) => !r.stats.breakdown.provisional && r.traderId !== CURRENT_USER_ID

/**
 * Homepage selection: recent active predictions from the best-ranked established
 * traders, one per trader first (different traders whenever possible).
 */
export function topTraderPredictions(preds: Prediction[], board: LeaderboardRow[], n = 3): Prediction[] {
  const active = preds.filter((p) => evaluate(p).status === 'active').sort(byNewest)
  const byAuthor = new Map<string, Prediction[]>()
  for (const p of active) byAuthor.set(p.authorId, [...(byAuthor.get(p.authorId) ?? []), p])
  const ranked = board.filter(isEstablished)
  const out: Prediction[] = []
  for (let round = 0; out.length < n && round < 5; round++) {
    for (const r of ranked) {
      const p = byAuthor.get(r.traderId)?.[round]
      if (p) out.push(p)
      if (out.length === n) break
    }
  }
  return out
}

export interface DiscoveryFilter {
  sort: 'top' | 'latest'
  kind: 'all' | 'human' | 'ai'
  asset: string
  category: AssetClass | ''
  timeframe: TimeframeId | ''
  direction: '' | 'BUY' | 'SELL'
  access: 'all' | 'public' | 'premium'
  status: 'active' | 'resolved' | 'all'
}

export const DEFAULT_FILTER: DiscoveryFilter = { sort: 'top', kind: 'all', asset: '', category: '', timeframe: '', direction: '', access: 'all', status: 'active' }

/**
 * `isLocked` tells whether the viewer may not see a prediction's direction. When a
 * direction filter is set, locked predictions are left out entirely: otherwise the
 * filter itself would reveal their protected direction.
 */
export function discoverPredictions(preds: Prediction[], board: LeaderboardRow[], f: DiscoveryFilter, isLocked: (p: Prediction) => boolean): Prediction[] {
  const rank = new Map(board.map((r) => [r.traderId, r]))
  const xs = preds.filter((p) => {
    const t = getTrader(p.authorId)
    if (!t) return false
    if (f.kind !== 'all' && t.kind !== f.kind) return false
    if (f.asset && p.marketSymbol !== f.asset) return false
    if (f.category && getMarket(p.marketSymbol).assetClass !== f.category) return false
    if (f.timeframe && p.timeframe !== f.timeframe) return false
    if (f.access === 'public' && p.premium) return false
    if (f.access === 'premium' && !p.premium) return false
    const st = evaluate(p)
    if (f.status === 'active' && st.status !== 'active') return false
    if (f.status === 'resolved' && !st.resolved) return false
    if (f.direction && (isLocked(p) || p.direction !== f.direction)) return false
    return true
  })
  if (f.sort === 'latest') return xs.sort(byNewest)
  const key = (p: Prediction) => {
    const r = rank.get(p.authorId)
    // Established traders first, by world rank; provisional traders after.
    return r ? (r.stats.breakdown.provisional ? 10_000 : 0) + r.rank : 1e9
  }
  return xs.sort((a, b) => key(a) - key(b) || byNewest(a, b))
}
