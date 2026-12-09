import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Avatar, Button, Card, Empty, MockBadge, PageHeader } from '../components/ui'
import { getTraderByHandle } from '../data/traders'
import { formatPrice } from '../lib/format'
import { REVENUE_SPLIT } from '../lib/stats'
import { useApp } from '../store/AppStore'

export default function Subscribe() {
  const { handle } = useParams()
  const t = handle ? getTraderByHandle(handle) : undefined
  const { dispatch, showToast } = useApp()
  const navigate = useNavigate()
  const [step, setStep] = useState<'review' | 'processing'>('review')
  if (!t) return <Empty title="Trader not found" />
  const confirm = () => {
    setStep('processing')
    setTimeout(() => {
      dispatch({ type: 'subscribe', traderId: t.id })
      showToast(`You're subscribed to ${t.displayName}`)
      navigate('/feed')
    }, 900)
  }
  return (
    <div>
      <PageHeader title="Subscribe" back right={<MockBadge />} />
      <Card className="p-5">
        <div className="flex items-center gap-3">
          <Avatar name={t.displayName} color={t.avatarColor} ai={t.kind === 'ai'} size={52} />
          <div>
            <div className="text-lg font-bold">{t.displayName}</div>
            <div className="text-sm text-muted">Monthly subscription · cancel anytime</div>
          </div>
        </div>
        <div className="mt-5 flex items-baseline justify-between rounded-2xl bg-white px-5 py-5"><span className="price-main">{formatPrice(t.monthlyPrice, 2)}</span><span className="text-lg font-semibold text-muted">/ month</span></div>
        <ul className="mt-5 space-y-3 text-base">
          <li>✓ Real-time access to every new prediction</li>
          <li>✓ Price targets, supports and resistances</li>
          <li>✓ Push notifications and expiry reminders</li>
          <li>✓ Results as soon as predictions resolve</li>
        </ul>
        <div className="mt-5 space-y-2 rounded-2xl bg-white p-5 text-base">
          <div className="flex justify-between"><span className="text-muted">Goes to {t.displayName} ({REVENUE_SPLIT.trader * 100} %)</span><span className="num font-semibold">{formatPrice(t.monthlyPrice * REVENUE_SPLIT.trader)}</span></div>
          <div className="mt-1 flex justify-between"><span className="text-muted">PolyAlpha platform fee ({REVENUE_SPLIT.platform * 100} %)</span><span className="num font-semibold">{formatPrice(t.monthlyPrice * REVENUE_SPLIT.platform)}</span></div>
        </div>
        <p className="mt-5 text-sm text-muted">You are paying for access to information and analysis. PolyAlpha does not execute trades, hold funds or offer financial advice. Past performance does not guarantee future results.</p>
      </Card>
      <Button size="xl" className="mt-6" disabled={step === 'processing'} onClick={confirm}>
        {step === 'processing' ? 'Confirming…' : 'Continue to secure checkout'}
      </Button>
      <p className="mt-4 text-center text-sm text-muted">Simulated checkout. Stripe Checkout + Stripe Connect replace this step in phase 3.</p>
    </div>
  )
}
