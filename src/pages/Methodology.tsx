import { Card, PageHeader, SectionTitle } from '../components/ui'
import { SCORE_PARAMS } from '../lib/score'

export default function Methodology() {
  const W = SCORE_PARAMS.weights
  return (
    <div className="max-w-3xl">
      <PageHeader title="PolyAlpha Score" subtitle="Transparent methodology · v1" back />
      <Card className="p-5 text-[15px] leading-relaxed">
        <p>The PolyAlpha Score (0–100) measures <b>skill</b>, not luck or volume. It rewards correct calls on <b>difficult</b> predictions, over a <b>large enough sample</b>, with <b>consistent</b> results. Every input is public and every outcome can be recomputed from market data.</p>
        <div className="mt-4 rounded-2xl bg-canvas p-4 font-mono text-sm">
          Score = 100 × ( {W.accuracy} × A* + {W.consistency} × C + {W.difficulty} × D )
        </div>
      </Card>

      <SectionTitle>1 · Difficulty of each prediction</SectionTitle>
      <Card className="p-5 text-[15px] leading-relaxed">
        <p>For each prediction we compute how many standard deviations of normal market noise the target requires:</p>
        <div className="my-3 rounded-2xl bg-canvas p-4 font-mono text-sm">z = (|target − reference| / reference) ÷ (σ<sub>asset</sub> × √horizon<sub>years</sub>)</div>
        <p>Calling Bitcoin +0.3 % in 7 days is trivial (z ≈ 0.04). Calling Gold +6 % in 30 days is hard (z ≈ 1.3). The weight of a prediction is <b>z, capped at {SCORE_PARAMS.maxZ}</b>. Predictions with <b>z &lt; {SCORE_PARAMS.trivialZ}</b> are <b>trivial</b>: they stay in the public history but get a weight of zero.</p>
      </Card>

      <SectionTitle>2 · Points per prediction</SectionTitle>
      <Card className="p-5 text-[15px] leading-relaxed">
        <div className="rounded-2xl bg-canvas p-4 font-mono text-sm">p = {SCORE_PARAMS.directionWeight} × direction correct + {SCORE_PARAMS.targetWeight} × (target hit ? 1 : 0.5 × best progress)</div>
        <p className="mt-3">Direction is judged at expiry. A target hit before expiry counts as a full success. A near miss still earns partial credit for the best progress reached.</p>
      </Card>

      <SectionTitle>3 · Sample size (A*)</SectionTitle>
      <Card className="p-5 text-[15px] leading-relaxed">
        <p>Weighted accuracy A = Σ wᵢ pᵢ / Σ wᵢ is shrunk toward a conservative prior so that a handful of lucky calls cannot produce a high score:</p>
        <div className="my-3 rounded-2xl bg-canvas p-4 font-mono text-sm">A* = (n_eff × A + {SCORE_PARAMS.priorK} × {SCORE_PARAMS.prior}) / (n_eff + {SCORE_PARAMS.priorK}),  n_eff = Σ wᵢ</div>
        <p>Below {SCORE_PARAMS.provisionalBelow} scored predictions the score is marked <b>Provisional</b> and ranked after established traders.</p>
      </Card>

      <SectionTitle>4 · Consistency (C) and difficulty (D)</SectionTitle>
      <Card className="p-5 text-[15px] leading-relaxed">
        <p><b>C</b> = 1 − (standard deviation of monthly accuracy ÷ 0.5), for months with at least {SCORE_PARAMS.minMonthlySample} scored predictions. Steady performers beat streaky ones. With fewer than two such months C is neutral (0.5).</p>
        <p className="mt-2"><b>D</b> = weighted average difficulty ÷ 1.5, capped at 1. It rewards traders who consistently take on ambitious calls.</p>
      </Card>

      <SectionTitle>5 · Anti-manipulation</SectionTitle>
      <Card className="p-5 text-[15px] leading-relaxed">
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
      <p className="mt-6 text-xs text-muted">Methodology changes are versioned and announced. Historical scores are recomputed with the same published formula.</p>
    </div>
  )
}
