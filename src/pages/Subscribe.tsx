import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Avatar, Button, Card, Empty, MockBadge, PageHeader } from '../components/ui'
import { CURRENT_USER_ID, getTraderByHandle } from '../data/traders'
import { earnings, formatUsd, isPremium } from '../lib/monetization'
import { offerOf, useApp } from '../store/AppStore'

export default function Subscribe() {
  const { handle } = useParams()
  const t = handle ? getTraderByHandle(handle) : undefined
  const { state, dispatch, showToast } = useApp()
  const navigate = useNavigate()
  const [step, setStep] = useState<'review' | 'processing'>('review')
  if (!t || t.id === CURRENT_USER_ID) return <Empty title="Trader not found" />
  const offer = offerOf(t, state)
  if (!isPremium(offer)) {
    return (
      <div>
        <PageHeader title="Subscribe" back />
        <Empty title={`${t.displayName} is a free trader`}>
          Every prediction is free to follow. <Link to={`/t/${t.handle}`} className="font-semibold text-buy">Back to the profile</Link>
        </Empty>
      </div>
    )
  }
  const price = offer.monthlyPrice!
  const split = earnings(1, price, state.pricing)
  if (state.subscriptions.includes(t.id)) {
    return (
      <div>
        <PageHeader title="Subscribe" back />
        <Empty title={`You already subscribe to ${t.displayName}`}><Link to={`/t/${t.handle}`} className="font-semibold text-buy">Manage on the profile</Link></Empty>
      </div>
    )
  }
  const confirm = () => {
    setStep('processing')
    setTimeout(() => {
      dispatch({ type: 'subscribe', traderId: t.id, priceUsd: price })
      showToast(`You're subscribed to ${t.displayName}`)
      navigate('/feed?tab=premium')
    }, 900)
  }
  return (
    <div>
      <PageHeader title="Premium subscription" back right={<MockBadge />} />
      <Card className="p-5">
        <div className="flex items-center gap-3">
          <Avatar name={t.displayName} color={t.avatarColor} ai={t.kind === 'ai'} size={52} />
          <div>
            <div className="text-lg font-bold">{t.displayName}</div>
            <div className="text-sm text-muted">Monthly · cancel anytime · USD</div>
          </div>
        </div>
        <div className="mt-5 flex items-baseline justify-between rounded-2xl bg-white px-5 py-5"><span className="price-secondary">{formatUsd(price)}</span><span className="text-lg font-semibold text-muted">/ month</span></div>
        <ul className="mt-5 space-y-3 text-base">
          <li>✓ Exclusive real-time premium predictions</li>
          <li>✓ Direction, targets, supports and resistances while predictions are active</li>
          <li>✓ Premium alerts and notifications</li>
          <li>✓ You keep following {t.displayName} for free, even if you cancel</li>
        </ul>
        <div className="mt-5 space-y-2 rounded-2xl bg-white p-5 text-base">
          <div className="flex justify-between"><span className="text-muted">Goes to {t.displayName} ({100 - state.pricing.platformFeePct} %)</span><span className="num font-semibold">{formatUsd(split.net)}</span></div>
          <div className="mt-1 flex justify-between"><span className="text-muted">PolAlpha commission ({state.pricing.platformFeePct} %)</span><span className="num font-semibold">{formatUsd(split.commission)}</span></div>
          <p className="pt-1 text-sm text-muted">Trader share before payment processing fees and taxes.</p>
        </div>
        <p className="mt-5 text-sm text-muted">You are paying for access to information and analysis. PolAlpha does not execute trades, hold funds or offer financial advice. Past performance does not guarantee future results.</p>
      </Card>
      <Button size="xl" className="mt-6" disabled={step === 'processing'} onClick={confirm}>
        {step === 'processing' ? 'Confirming…' : `Subscribe — ${formatUsd(price)}/month`}
      </Button>
      <p className="mt-4 text-center text-sm text-muted">Simulated checkout in this demo. In production this button opens Stripe Checkout (stripe-checkout function) and access starts when the Stripe webhook confirms payment.</p>
    </div>
  )
}
