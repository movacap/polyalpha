import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Card, MockBadge, PageHeader, SectionTitle, Stat, Toggle } from '../components/ui'
import { CURRENT_USER, CURRENT_USER_ID } from '../data/traders'
import { evaluate } from '../lib/evaluations'
import { formatDateTime, formatNumber } from '../lib/format'
import { earnings, formatUsd, validatePrice } from '../lib/monetization'
import { getMarket } from '../data/markets'
import { offerOf, useApp, useTraderPredictions } from '../store/AppStore'

export default function Monetization() {
  const { state, dispatch, showToast } = useApp()
  const s = state.settings
  const pricing = state.pricing
  const offer = offerOf(CURRENT_USER, state)
  const [draft, setDraft] = useState(s.monthlyPrice != null ? String(s.monthlyPrice) : '')
  const priceNum = Number(draft.replace(',', '.'))
  const error = draft ? validatePrice(priceNum, pricing) : null
  const e = earnings(offer.subscribers, offer.monthlyPrice, pricing, offer.followers)
  const preds = useTraderPredictions(CURRENT_USER_ID)
  const premiumCount = preds.filter((p) => p.premium).length

  const savePrice = () => {
    const err = validatePrice(priceNum, pricing)
    if (err) return showToast(err)
    dispatch({ type: 'settings', patch: { monthlyPrice: Math.round(priceNum * 100) / 100 } })
    showToast(`Price saved: ${formatUsd(priceNum)}/month`)
  }
  const togglePremium = (on: boolean) => {
    if (on) {
      if (!state.stripeConnected) return showToast('Connect your Stripe payout account first')
      const err = validatePrice(priceNum, pricing)
      if (!draft || err) return showToast(err ?? `Set your monthly price (minimum ${formatUsd(pricing.minPriceUsd)})`)
      dispatch({ type: 'settings', patch: { premiumEnabled: true, monthlyPrice: Math.round(priceNum * 100) / 100 } })
      showToast('Premium subscriptions enabled')
    } else {
      dispatch({ type: 'settings', patch: { premiumEnabled: false } })
      showToast('Premium off · current subscribers keep access until their period ends, no renewal is charged')
    }
  }

  return (
    <div>
      <PageHeader title="Monetization" subtitle="Free follows, optional premium" back="/profile" right={<MockBadge />} />

      <Card className="p-3">
        <div className="flex items-center justify-between gap-4 rounded-2xl bg-white px-5 py-4">
          <div>
            <div className="text-lg font-semibold">Premium subscriptions</div>
            <div className="text-sm text-muted">{s.premiumEnabled ? `On · ${formatUsd(s.monthlyPrice ?? 0)}/month` : 'Off · you are a free trader'}</div>
          </div>
          <Toggle label="Premium subscriptions" checked={s.premiumEnabled} onChange={togglePremium} />
        </div>
        <div className="mt-2 rounded-2xl bg-white px-5 py-4">
          <label htmlFor="price" className="text-sm font-medium text-muted">Monthly price (USD)</label>
          <div className="mt-1 flex items-center gap-3">
            <span className="text-2xl font-bold text-muted">$</span>
            <input id="price" inputMode="decimal" placeholder={pricing.recommendedPriceUsd.toFixed(2)} value={draft} onChange={(ev) => setDraft(ev.target.value)} className="num h-14 min-w-0 flex-1 rounded-2xl bg-card px-4 text-2xl font-bold outline-none focus:ring-2 focus:ring-ink" />
            <button type="button" onClick={savePrice} disabled={!draft || !!error} className="h-14 rounded-2xl bg-ink px-5 font-semibold text-white disabled:opacity-40">Save</button>
          </div>
          {error ? <p className="mt-2 text-sm font-semibold text-sell">{error}</p> : (
            <p className="mt-2 text-sm text-muted">
              Minimum {formatUsd(pricing.minPriceUsd)}. Recommended start: {formatUsd(pricing.recommendedPriceUsd)}.{' '}
              {!draft && <button type="button" className="font-semibold text-buy" onClick={() => setDraft(pricing.recommendedPriceUsd.toFixed(2))}>Use {formatUsd(pricing.recommendedPriceUsd)}</button>}
            </p>
          )}
          <p className="mt-2 text-sm text-muted">You keep {100 - pricing.platformFeePct} % (before payment processing fees and taxes). PolAlpha keeps {pricing.platformFeePct} %. Following you always stays free.</p>
        </div>
        <div className="mt-2 flex items-center justify-between gap-3 rounded-2xl bg-white px-5 py-4">
          <div>
            <div className="font-semibold">Payouts with Stripe Connect</div>
            <div className="text-sm text-muted">{state.stripeConnected ? 'Connected · monthly payouts' : 'Required before enabling premium'}</div>
          </div>
          {state.stripeConnected ? <span className="font-semibold text-buy">✓ Ready</span> : (
            <button type="button" onClick={() => { dispatch({ type: 'stripe_connect' }); showToast('Stripe Connect onboarding completed (simulated)') }} className="h-11 rounded-xl bg-ink px-4 text-sm font-semibold text-white">Connect</button>
          )}
        </div>
      </Card>

      <SectionTitle>Audience & revenue</SectionTitle>
      <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2" data-testid="monetization-stats">
        <Stat label="Followers" value={formatNumber(offer.followers)} sub="Free" />
        <Stat label="Active paid subscribers" value={formatNumber(offer.subscribers)} />
        <Stat label="Monthly recurring revenue" value={formatUsd(e.gross)} sub="Gross" />
        <Stat label="Follower → subscriber" value={e.conversion == null ? '—' : `${formatNumber(e.conversion * 100, 1)} %`} sub="Conversion rate" />
        <Stat label={`PolAlpha commission (${pricing.platformFeePct} %)`} value={formatUsd(e.commission)} />
        <Stat label="Net earnings" value={formatUsd(e.net)} sub="Before processing fees and taxes" />
      </div>

      <SectionTitle action={<Link to="/create" className="text-base font-semibold text-buy">New prediction</Link>}>Your predictions</SectionTitle>
      <Card className="p-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-2xl bg-white px-4 py-3"><div className="text-sm text-muted">Public</div><div className="num text-2xl font-bold">{formatNumber(preds.length - premiumCount)}</div></div>
          <div className="rounded-2xl bg-white px-4 py-3"><div className="text-sm text-muted">Premium 🔒</div><div className="num text-2xl font-bold">{formatNumber(premiumCount)}</div></div>
        </div>
        <ul className="mt-2 space-y-2">
          {preds.slice(0, 20).map((p) => {
            const m = getMarket(p.marketSymbol)
            const st = evaluate(p).status
            return (
              <li key={p.id}>
                <Link to={`/p/${p.id}`} className="flex items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3">
                  <span className="min-w-0"><span className="block truncate font-semibold">{p.direction} {m.name}</span><span className="text-sm text-muted">{formatDateTime(p.publishedAt)} · {st}</span></span>
                  <span className="shrink-0 text-sm font-semibold text-muted">{p.premium ? '🔒 Premium' : 'Public'}</span>
                </Link>
              </li>
            )
          })}
        </ul>
        <p className="px-2 pb-1 pt-3 text-sm text-muted">Visibility is chosen when you publish and never changes afterwards. Predictions cannot be edited or deleted: public and premium predictions all count in your verified statistics, under the same methodology.</p>
      </Card>
    </div>
  )
}
