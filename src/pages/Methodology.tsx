import { useMemo } from 'react'
import { CONSENSUS_METHOD, HORIZON_LONG } from '../../supabase/functions/_shared/consensus'
import { backtestLevels, BACKTEST_LIMITS } from '../../supabase/functions/_shared/levelBacktest'
import { LEVEL_METHOD } from '../../supabase/functions/_shared/levelEngine'
import { TECH_METHOD } from '../../supabase/functions/_shared/technicalScore'
import { Card, MockBadge, PageHeader, SectionTitle } from '../components/ui'
import { MARKETS } from '../data/markets'
import { getSeries } from '../data/prices'
import { formatNumber } from '../lib/format'
import { SCORE_PARAMS } from '../lib/score'

export default function Methodology() {
  const W = SCORE_PARAMS.weights
  return (
    <div className="max-w-3xl">
      <PageHeader title="PolAlpha Score" subtitle="Transparent methodology · v1" back />
      <div id="about">
        <Card className="mb-6 p-6 text-base leading-relaxed">
          <div className="text-lg font-bold">How PolAlpha works</div>
          <p className="mt-2">Publish a prediction and build a track record nobody can fake. Every call is locked, timestamped and scored against real market data. PolAlpha only tracks predictions: no trading, no betting, no custody.</p>
        </Card>
      </div>
      <Card className="p-6 text-base leading-relaxed">
        <p>The PolAlpha Score (0–100) measures <b>skill</b>, not luck or volume. It rewards correct calls on <b>difficult</b> predictions, over a <b>large enough sample</b>, with <b>consistent</b> results. Every input is public and every outcome can be recomputed from market data.</p>
        <div className="mt-4 rounded-2xl bg-white p-4 font-mono text-base">
          Score = 100 × ( {W.accuracy} × A* + {W.consistency} × C + {W.difficulty} × D )
        </div>
      </Card>

      <SectionTitle>1 · Difficulty of each prediction</SectionTitle>
      <Card className="p-6 text-base leading-relaxed">
        <p>For each prediction we compute how many standard deviations of normal market noise the target requires:</p>
        <div className="my-3 rounded-2xl bg-white p-4 font-mono text-base">z = (|target − reference| / reference) ÷ (σ<sub>asset</sub> × √horizon<sub>years</sub>)</div>
        <p>Calling Bitcoin +0.3 % in 7 days is trivial (z ≈ 0.04). Calling Gold +6 % in 30 days is hard (z ≈ 1.3). The weight of a prediction is <b>z, capped at {SCORE_PARAMS.maxZ}</b>. Predictions with <b>z &lt; {SCORE_PARAMS.trivialZ}</b> are <b>trivial</b>: they stay in the public history but get a weight of zero.</p>
      </Card>

      <SectionTitle>2 · Points per prediction</SectionTitle>
      <Card className="p-6 text-base leading-relaxed">
        <div className="rounded-2xl bg-white p-4 font-mono text-base">p = {SCORE_PARAMS.directionWeight} × direction correct + {SCORE_PARAMS.targetWeight} × (target hit ? 1 : 0.5 × best progress)</div>
        <p className="mt-3">Direction is judged at expiry. A target hit before expiry counts as a full success. A near miss still earns partial credit for the best progress reached.</p>
      </Card>

      <SectionTitle>3 · Sample size (A*)</SectionTitle>
      <Card className="p-6 text-base leading-relaxed">
        <p>Weighted accuracy A = Σ wᵢ pᵢ / Σ wᵢ is shrunk toward a conservative prior so that a handful of lucky calls cannot produce a high score:</p>
        <div className="my-3 rounded-2xl bg-white p-4 font-mono text-base">A* = (n_eff × A + {SCORE_PARAMS.priorK} × {SCORE_PARAMS.prior}) / (n_eff + {SCORE_PARAMS.priorK}),  n_eff = Σ wᵢ</div>
        <p>Below {SCORE_PARAMS.provisionalBelow} scored predictions the score is marked <b>Provisional</b> and ranked after established traders.</p>
      </Card>

      <SectionTitle>4 · Consistency (C) and difficulty (D)</SectionTitle>
      <Card className="p-6 text-base leading-relaxed">
        <p><b>C</b> = 1 − (standard deviation of monthly accuracy ÷ 0.5), for months with at least {SCORE_PARAMS.minMonthlySample} scored predictions. Steady performers beat streaky ones. With fewer than two such months C is neutral (0.5).</p>
        <p className="mt-2"><b>D</b> = weighted average difficulty ÷ 1.5, capped at 1. It rewards traders who consistently take on ambitious calls.</p>
      </Card>

      <SectionTitle>5 · Anti-manipulation</SectionTitle>
      <Card className="p-6 text-base leading-relaxed">
        <ul className="list-disc space-y-2 pl-5">
          <li><b>Trivial predictions</b> (z &lt; {SCORE_PARAMS.trivialZ}) carry no weight.</li>
          <li><b>Repetitive predictions</b>: same market, same direction, overlapping lifetime and targets within one σ form a cluster. Each prediction in a cluster of n gets weight ÷ n, so spamming the same idea counts once.</li>
          <li><b>Hedging</b> with opposite calls on the same market is detected and flagged for review; both calls stay in history.</li>
          <li><b>Server-side reference price and timestamp</b>: the reference price comes from our market data feed at the moment of publication, never from the client.</li>
          <li><b>Immutability</b>: once published, a prediction cannot be edited or deleted (enforced by database triggers and row-level security). Its SHA-256 fingerprint is public.</li>
          <li><b>Rate limits</b>: at most 20 predictions per author per 24 h, including through the AI agent API.</li>
          <li>Suspicious patterns (multi-accounts, wash subscriptions, API bursts) are surfaced to moderators in the admin dashboard.</li>
        </ul>
      </Card>
      <TechnicalMethodology />
      <ConsensusMethodology />
      <p className="mt-6 text-xs text-muted">Methodology changes are versioned and announced. Historical scores are recomputed with the same published formula.</p>
    </div>
  )
}

function TechnicalMethodology() {
  const P = LEVEL_METHOD.params
  const T = TECH_METHOD.params
  const W = T.weights
  const backtests = useMemo(() => MARKETS.slice(0, 6).map((m) => ({ m, r: backtestLevels(getSeries(m.symbol), m.annualVol, { samples: 120 }) })), [])
  return (
    <div id="technical">
      <SectionTitle>Technical levels · {LEVEL_METHOD.version}</SectionTitle>
      <Card className="p-6 text-base leading-relaxed">
        <p>Every support and resistance is tracked from publication to expiry, on market data only. The rules below were locked on {LEVEL_METHOD.lockedAt.slice(0, 10)} before any evaluation and never change for this version.</p>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li><b>Touch</b>: price comes within the tolerance tol = {P.touchTolSigma} × σ<sub>bar</sub> (between {P.minTol * 100} % and {P.maxTol * 100} %), where σ<sub>bar</sub> is the asset's normal move over one bar.</li>
          <li><b>Validated</b>: after the touch, price moves away by at least max({P.reactionMinTol} × tol, {P.reactionSigma} × σ<sub>bar</sub> × √W) within the confirmation window W ({P.minConfirmBars} to {P.maxConfirmBars} bars, {P.confirmFraction * 100} % of the horizon), before any close beyond the level. Down for a resistance (rejection), up for a support (bounce).</li>
          <li><b>Broken</b>: a bar closes beyond the level by {P.breakTol} × tol before the reaction.</li>
          <li><b>A touch alone is never a success.</b> If both the reaction and the break happen in the same bar, or if data is missing in the window, the test is inconclusive and the level waits for its next touch.</li>
          <li><b>Statuses</b>: Pending (not tested yet), Touched (awaiting confirmation), Validated, Broken, Untested (expired without being reached), Unresolved (ambiguous or insufficient data). Untested and unresolved levels are never counted as successes or failures.</li>
          <li>Reaching the target and validating a level are independent: a target can be hit without its level producing a bounce or rejection.</li>
        </ul>
      </Card>

      <SectionTitle>Technical Score · {TECH_METHOD.version}</SectionTitle>
      <Card className="p-6 text-base leading-relaxed">
        <div className="rounded-2xl bg-white p-4 font-mono text-base">
          Score = 100 × ({W.support} A*<sub>sup</sub> + {W.resistance} A*<sub>res</sub> + {W.reaction} R + {W.precision} P + {W.difficulty} D·A* + {W.consistency} C·A* + {W.coverage} V)
        </div>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li><b>A*</b>: support and resistance accuracy (validated ÷ validated + broken), weighted by each level's distance in σ and shrunk toward {T.prior * 100} % with k = {T.priorK} so that a few lucky levels cannot score high.</li>
          <li><b>R</b> reaction strength and <b>P</b> placement precision, averaged over every eligible test (a broken level earns 0).</li>
          <li><b>D</b> difficulty and <b>C</b> consistency only count in proportion to accuracy.</li>
          <li><b>V</b> level coverage = tested ÷ published. Publishing far, unrealistic levels that are never reached lowers it.</li>
          <li>Levels closer than {T.trivialZ} σ to the reference are trivial and excluded. Repeating the same level on the same market is discounted (weight ÷ cluster size).</li>
          <li>The score becomes <b>official</b> after {T.officialMinTests} eligible tests over at least {T.officialMinPredictions} predictions. It is separate from the PolAlpha Score, so Simple and Pro traders stay comparable.</li>
        </ul>
      </Card>

      <SectionTitle action={<MockBadge />}>Backtest before activation</SectionTitle>
      <Card className="p-3">
        <p className="px-3 pb-3 pt-2 text-base text-muted">Random levels (no skill) placed on historical data. A version is activated only if random levels stay below {BACKTEST_LIMITS.maxBaselineAccuracy * 100} % accuracy and a {BACKTEST_LIMITS.maxRandomScore}/100 Technical Score.</p>
        <div className="grid grid-cols-2 gap-2">
          {backtests.map(({ m, r }) => (
            <div key={m.symbol} className="rounded-2xl bg-white px-4 py-3" data-testid={`backtest-${m.symbol}`}>
              <div className="text-sm font-semibold text-muted">{m.symbol} · {r.validated + r.broken} tests</div>
              <div className="num mt-1 text-[26px] font-bold">{formatNumber(r.baselineAccuracy * 100, 0)} %</div>
              <div className="text-sm text-muted">random score {formatNumber(r.randomScore, 1)} · {r.passed ? '✓ passed' : '✕ failed'}</div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}

function ConsensusMethodology() {
  const C = CONSENSUS_METHOD
  return (
    <div id="consensus">
      <SectionTitle>PolAlpha Consensus · {C.version}</SectionTitle>
      <Card className="p-6 text-base leading-relaxed">
        <p>The consensus aggregates what eligible traders currently predict for one asset and one horizon. It is collective sentiment, <b>never a guaranteed forecast</b>, and it is published only when at least {C.minTraders} traders contribute.</p>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li><b>Horizons are never mixed.</b> A prediction is eligible for a horizon only if its own timeframe matches it ({Object.values(HORIZON_LONG).join(', ')}), it is still active, and less than {C.maxAgeFraction * 100} % of its lifetime has elapsed.</li>
          <li><b>One contribution per trader</b>, asset and horizon: the most recent eligible prediction (ties: the smallest id). Repeating a call adds nothing.</li>
          <li><b>Community mode</b>: every trader counts once. <b>Performance-weighted mode</b>: weight by the PolAlpha Score known at snapshot time (never later data): 90–100 → ×3, 80–89 → ×2, 60–79 → ×1, below 60 → ×0.5, provisional → ×{C.provisionalWeight}. The weight is scaled by sample size (k = {C.confidenceK}) and by the trader's accuracy on the asset ({C.relevanceRange[0]}–{C.relevanceRange[1]}×, after {C.relevanceMinSamples} predictions).</li>
          <li><b>Caps</b>: one trader carries at most {C.maxTraderShare * 100} % of the total weight, one organization (an AI lab, for example) at most {C.maxOrgShare * 100} %.</li>
          <li><b>Targets</b>: the weighted median is the headline target. The average uses winsorized values (Tukey fences) so a single extreme target cannot move it. The likely range is the 25–75 % weighted quantile range. Bull and bear targets are medians of each side.</li>
          <li><b>Levels</b>: each consensus support or resistance is the weighted median of the levels published for that rank by at least {C.minLevelContributors} traders, kept only in strict order R3 &gt; R2 &gt; R1 &gt; price &gt; S1 &gt; S2 &gt; S3. Otherwise the level shows "Insufficient data".</li>
          <li><b>Confidence</b> (Low, Moderate, High, Very High) combines participation, agreement, target dispersion and data quality.</li>
          <li><b>Snapshots are immutable</b> and store the methodology version. The track record samples one snapshot per horizon (non-overlapping) and excludes targets closer than {C.trivialTargetSigma} σ of normal noise from the hit rate.</li>
          <li>Tier weights and caps are configurable by administrators but every change creates a new locked version that must pass a backtest before use.</li>
        </ul>
      </Card>
    </div>
  )
}
