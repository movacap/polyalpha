/**
 * PolyAlpha — technical level evaluation engine (shared by the app, the Edge
 * Functions and the backtest). Pure and deterministic: the same locked levels
 * and the same market data always give the same result.
 *
 * Methodology "levels-v1.0" (locked 2026-12-09, parameters below never change
 * for this version; a new version gets a new id and is backtested first).
 *
 *   σ_bar   = annual volatility × √(bar length / 1 year)       noise of one bar
 *   σ_h     = annual volatility × √(horizon / 1 year)           noise over the horizon
 *   tol     = clamp(0.5 σ_bar, 0.05 %, 1 %)                     touch tolerance
 *   W       = clamp(round(10 % of the horizon in bars), 3, 48)  confirmation window (bars)
 *   react   = max(3 tol, 1.0 σ_bar √W)                          reaction needed to validate
 *   brk     = 2 tol                                             close beyond the level that breaks it
 *
 * A resistance L is TOUCHED when a bar's high ≥ L(1 − tol); a support when the
 * low ≤ L(1 + tol). Each new touch (after price left the zone) opens a TEST:
 *   - VALIDATED  if, in a later bar of the window, price moves away by `react`
 *                (resistance: low ≤ L(1 − react); support: high ≥ L(1 + react))
 *                before any close beyond the level;
 *   - BROKEN     if a bar closes beyond the level by `brk` first;
 *   - inconclusive if neither happens within W bars, if both happen in the same
 *                bar (ambiguous order), or if the window contains a data gap.
 *                The level then waits for its next touch.
 * The reaction is never read from the touching bar itself (its intrabar order is
 * unknown). Only bars strictly after publication and up to expiry are used.
 *
 * Final statuses: validated | broken | untested (expired, never touched) |
 * unresolved (expired after touches without a conclusive test, or missing data).
 * While active: pending (not touched yet) | touched (awaiting confirmation).
 */
import type { Direction, LevelKey, Levels } from './validation.ts'

export const LEVEL_ORDER: LevelKey[] = ['r3', 'r2', 'r1', 's1', 's2', 's3']

export const LEVEL_METHOD = {
  version: 'levels-v1.0',
  lockedAt: '2026-12-09T00:00:00Z',
  params: {
    touchTolSigma: 0.5,
    minTol: 0.0005,
    maxTol: 0.01,
    reactionSigma: 1.0,
    reactionMinTol: 3,
    breakTol: 2,
    confirmFraction: 0.1,
    minConfirmBars: 3,
    maxConfirmBars: 48,
    maxGapBars: 3,
  },
} as const

export type LevelStatus = 'pending' | 'touched' | 'validated' | 'broken' | 'untested' | 'unresolved'
export const FINAL_STATUSES: LevelStatus[] = ['validated', 'broken', 'untested', 'unresolved']

export interface Bar {
  t: number
  o: number
  h: number
  l: number
  c: number
}

export interface LevelEvaluation {
  key: LevelKey
  side: 'resistance' | 'support'
  /** The price locked at publication (never modified). */
  price: number
  status: LevelStatus
  firstTouchAt: number | null
  touches: number
  /** Time of the confirmed bounce (support) or rejection (resistance). */
  reactionAt: number | null
  /** Largest move away from the level after the first touch, as a fraction of the level (until it broke). */
  maxReactionPct: number
  /** Whether price closed beyond the level at any point before expiry (also after a validation). */
  wasBroken: boolean
  brokenAt: number | null
  /** Tests that could not be decided (ambiguous bar, data gap or no follow-through). */
  inconclusiveTests: number
  ambiguous: boolean
  dataGap: boolean
  /** 0–1: how close the turning point came to the level (validated levels only). */
  precision: number | null
  /** Distance from the reference in σ of the horizon (difficulty of the level). */
  distanceZ: number
  tolerance: number
  reactionThreshold: number
  breakThreshold: number
  confirmBars: number
  methodVersion: string
}

export interface LevelInput {
  direction: Direction
  referencePrice: number
  levels: Levels
  publishedAt: number
  expiresAt: number
}

const YEAR_MS = 365 * 24 * 3600 * 1000
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))

export function thresholds(annualVol: number, barMs: number, horizonMs: number) {
  const P = LEVEL_METHOD.params
  const sigmaBar = annualVol * Math.sqrt(barMs / YEAR_MS)
  const tol = clamp(P.touchTolSigma * sigmaBar, P.minTol, P.maxTol)
  const confirmBars = clamp(Math.round((horizonMs / barMs) * P.confirmFraction), P.minConfirmBars, P.maxConfirmBars)
  const react = Math.max(P.reactionMinTol * tol, P.reactionSigma * sigmaBar * Math.sqrt(confirmBars))
  const brk = P.breakTol * tol
  return { sigmaBar, tol, confirmBars, react, brk }
}

export function distanceZ(level: number, ref: number, annualVol: number, horizonMs: number) {
  const sigmaH = annualVol * Math.sqrt(Math.max(3600_000, horizonMs) / YEAR_MS)
  return sigmaH > 0 ? Math.abs(level - ref) / ref / sigmaH : 0
}

/** Builds bars from a close-only series (each bar spans previous close → close). */
export function barsFromPoints(points: { t: number; p: number }[]): Bar[] {
  const out: Bar[] = []
  for (let i = 0; i < points.length; i++) {
    const c = points[i].p
    const o = i ? points[i - 1].p : c
    out.push({ t: points[i].t, o, h: Math.max(o, c), l: Math.min(o, c), c })
  }
  return out
}

function firstIndexAfter(bars: Bar[], t: number) {
  let lo = 0
  let hi = bars.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (bars[mid].t <= t) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * Evaluates every set level of a prediction.
 * @param bars   market bars sorted by time (any bar length; `barMs` must match)
 * @param now    evaluation time; only bars in (publishedAt, min(now, expiresAt)] are used
 */
export function evaluateLevels(input: LevelInput, bars: Bar[], opts: { annualVol: number; barMs: number; now: number }): LevelEvaluation[] {
  const { annualVol, barMs, now } = opts
  const horizon = input.expiresAt - input.publishedAt
  const th = thresholds(annualVol, barMs, horizon)
  const end = Math.min(now, input.expiresAt)
  const expired = now >= input.expiresAt
  const from = firstIndexAfter(bars, input.publishedAt)
  const maxGap = LEVEL_METHOD.params.maxGapBars * barMs

  return LEVEL_ORDER.filter((k) => input.levels[k] != null).map((key) => {
    const L = input.levels[key] as number
    const res = key.startsWith('r')
    let status: LevelStatus = 'pending'
    let touches = 0
    let inZone = false
    let firstTouchAt: number | null = null
    let reactionAt: number | null = null
    let brokenAt: number | null = null
    let maxReaction = 0
    let inconclusive = 0
    let ambiguous = false
    let dataGap = false
    let precision: number | null = null
    let test: { i0: number; gap: boolean; extreme: number } | null = null
    let prevT = input.publishedAt
    let lastT: number | null = null

    for (let i = from; i < bars.length && bars[i].t <= end; i++) {
      const b = bars[i]
      const gap = b.t - prevT > maxGap
      if (gap) {
        dataGap = true
        if (test) test.gap = true
      }
      prevT = b.t
      lastT = b.t

      const touching = res ? b.h >= L * (1 - th.tol) : b.l <= L * (1 + th.tol)
      const closeBeyond = res ? b.c > L * (1 + th.brk) : b.c < L * (1 - th.brk)
      const final = status === 'validated' || status === 'broken'

      if (touching && !inZone) {
        touches++
        if (firstTouchAt == null) firstTouchAt = b.t
        if (!final && !test) {
          test = { i0: i, gap, extreme: res ? b.h : b.l }
          status = 'touched'
        }
      }
      inZone = touching

      if (firstTouchAt != null && brokenAt == null) {
        const away = res ? (L - b.l) / L : (b.h - L) / L
        if (b.t > firstTouchAt) maxReaction = Math.max(maxReaction, away)
      }

      if (test && !final) {
        test.extreme = res ? Math.max(test.extreme, b.h) : Math.min(test.extreme, b.l)
        const reacted = i > test.i0 && (res ? b.l <= L * (1 - th.react) : b.h >= L * (1 + th.react))
        if (reacted && closeBeyond) {
          // Same bar both bounced and closed through: intrabar order unknown.
          ambiguous = true
          inconclusive++
          test = null
        } else if (reacted) {
          if (test.gap) {
            inconclusive++
            test = null
          } else {
            status = 'validated'
            reactionAt = b.t
            const miss = Math.abs(test.extreme - L) / L
            precision = clamp(1 - miss / th.react, 0, 1)
            test = null
          }
        } else if (closeBeyond) {
          status = 'broken'
          brokenAt = b.t
          test = null
        } else if (i - test.i0 >= th.confirmBars) {
          inconclusive++
          test = null
        }
      } else if (status === 'validated' && brokenAt == null && closeBeyond) {
        brokenAt = b.t
      }
    }

    if (status !== 'validated' && status !== 'broken') {
      if (expired) {
        const coverageOk = lastT != null && input.expiresAt - lastT <= maxGap
        if (touches === 0) status = coverageOk && !dataGap ? 'untested' : 'unresolved'
        else status = 'unresolved'
      } else {
        status = touches > 0 ? 'touched' : 'pending'
      }
    }
    if (status === 'unresolved' && touches === 0) dataGap = true

    return {
      key,
      side: res ? 'resistance' : 'support',
      price: L,
      status,
      firstTouchAt,
      touches,
      reactionAt,
      maxReactionPct: maxReaction,
      wasBroken: brokenAt != null,
      brokenAt,
      inconclusiveTests: inconclusive,
      ambiguous,
      dataGap,
      precision,
      distanceZ: distanceZ(L, input.referencePrice, annualVol, horizon),
      tolerance: th.tol,
      reactionThreshold: th.react,
      breakThreshold: th.brk,
      confirmBars: th.confirmBars,
      methodVersion: LEVEL_METHOD.version,
    }
  })
}
