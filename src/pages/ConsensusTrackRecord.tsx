import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CONSENSUS_METHOD, GROUP_LABEL, HORIZON_LONG, type ConsensusHorizon, type TraderGroup } from '../../supabase/functions/_shared/consensus'
import { HorizonPicker, pct0 } from '../components/ConsensusUI'
import { MockBadge, PageHeader, SectionTitle } from '../components/ui'
import { trackRecord, type TrackRow } from '../lib/consensus'
import { formatNumber } from '../lib/format'

function Rows({ rows, label }: { rows: TrackRow[]; label?: (r: TrackRow) => string }) {
  return (
    <div className="rounded-3xl bg-card p-2.5">
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.key} className="rounded-2xl bg-white px-4 py-3" data-testid={`track-${r.key}`}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-base font-semibold">{label ? label(r) : r.label}</span>
              <span className="shrink-0 text-sm text-muted">{formatNumber(r.snapshots)} snapshots</span>
            </div>
            {r.snapshots === 0 ? (
              <div className="mt-1 text-base text-muted">Insufficient data</div>
            ) : (
              <div className="mt-2 grid grid-cols-3 gap-2">
                <Metric label="Direction" value={r.directionAccuracy} />
                <Metric label="Target hit" value={r.targetHitRate} />
                <Metric label="Avg progress" value={r.avgProgress} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

function Metric({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-sm text-muted">{label}</div>
      <div className="num text-2xl font-bold">{value == null ? '—' : pct0(value)}</div>
    </div>
  )
}

export default function ConsensusTrackRecord() {
  const [h, setH] = useState<ConsensusHorizon>('7d')
  const rec = useMemo(() => trackRecord(h, 12), [h])
  const overall = rec.byMode[0]
  return (
    <div className="pt-4">
      <PageHeader back="/" title="Consensus track record" subtitle="How past consensus performed" />
      <HorizonPicker value={h} onChange={setH} />

      <section className="mt-4 rounded-3xl bg-card p-2.5" data-testid="track-overall">
        <div className="rounded-2xl bg-white px-5 py-4">
          <div className="flex items-start justify-between gap-2"><span className="text-base font-medium text-muted">Direction accuracy · {HORIZON_LONG[h]} · weighted</span><MockBadge /></div>
          <div className="num text-[clamp(38px,12vw,48px)] font-bold leading-tight">{overall.directionAccuracy == null ? '—' : pct0(overall.directionAccuracy)}</div>
          <div className="text-sm text-muted">{formatNumber(overall.snapshots)} evaluated snapshots, {formatNumber(rec.sampleTimes)} non-overlapping dates</div>
        </div>
      </section>

      <SectionTitle>Weighted vs equal</SectionTitle>
      <Rows rows={rec.byMode} />
      <SectionTitle>By trader group</SectionTitle>
      <Rows rows={rec.byGroup} label={(r) => GROUP_LABEL[r.key as TraderGroup] ?? r.label} />
      <SectionTitle>By sentiment strength</SectionTitle>
      <Rows rows={rec.byStrength} />
      <SectionTitle>By asset</SectionTitle>
      <Rows rows={rec.byAsset} />

      <div className="mt-6 rounded-3xl bg-card p-5 text-base leading-relaxed text-muted">
        <p><b className="text-ink">How it is measured.</b> One stored snapshot per asset every {HORIZON_LONG[h]}, so the same market move is never counted twice. Each snapshot is evaluated only after its horizon has fully elapsed, against market data, and is never edited afterwards.</p>
        <p className="mt-2">Direction: was the price above (BUY majority) or below (SELL majority) the reference at expiry. Target hit: did the price reach the consensus median target before expiry. Targets closer than {CONSENSUS_METHOD.trivialTargetSigma} σ of normal noise are excluded from the hit rate because they would inflate it.</p>
        <p className="mt-2">Past consensus accuracy does not guarantee future results. <Link to="/methodology#consensus" className="font-semibold text-buy">Full methodology</Link></p>
      </div>
    </div>
  )
}
