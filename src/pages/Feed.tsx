import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { PredictionCard } from '../components/PredictionCard'
import { Avatar, Button, Card, Empty, MockBadge, PageHeader, Segmented } from '../components/ui'
import { getTrader } from '../data/traders'
import { evaluate } from '../lib/evaluations'
import { useApp } from '../store/AppStore'

export default function Feed() {
  const { state, allPredictions, dispatch, showToast } = useApp()
  const [tab, setTab] = useState<'new' | 'results'>('new')
  const subs = state.subscriptions
  const items = useMemo(() => {
    const mine = allPredictions.filter((p) => subs.includes(p.authorId))
    if (tab === 'new') return mine.filter((p) => evaluate(p).status === 'active').slice(0, 40)
    return mine
      .filter((p) => evaluate(p).resolved)
      .sort((a, b) => Date.parse(b.expiresAt) - Date.parse(a.expiresAt))
      .slice(0, 40)
  }, [allPredictions, subs, tab])

  const enablePush = async () => {
    if (typeof Notification === 'undefined') {
      showToast('Push notifications are not supported in this browser')
      return
    }
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
    dispatch({ type: 'settings', patch: { push: perm === 'granted' } })
    showToast(perm === 'granted' ? 'Push notifications enabled' : 'Permission denied in the browser')
  }

  return (
    <div>
      <PageHeader title="Feed" subtitle="Real-time predictions from the traders you follow" right={<MockBadge />} />
      {subs.length > 0 && (
        <div className="-mx-4 mb-4 flex gap-3 overflow-x-auto px-4">
          {subs.map((id) => {
            const t = getTrader(id)
            if (!t) return null
            return (
              <Link key={id} to={`/t/${t.handle}`} className="flex w-16 shrink-0 flex-col items-center gap-1">
                <Avatar name={t.displayName} color={t.avatarColor} ai={t.kind === 'ai'} size={52} />
                <span className="w-full truncate text-center text-[11px] font-medium">{t.displayName.split(' ')[0]}</span>
              </Link>
            )
          })}
        </div>
      )}
      {!state.settings.push && (
        <Card className="mb-4 flex items-center gap-3 p-4">
          <span className="text-2xl">🔔</span>
          <div className="flex-1 text-sm"><b>Turn on push notifications</b><br /><span className="text-muted">New predictions, targets, levels and results.</span></div>
          <Button size="sm" onClick={enablePush}>Enable</Button>
        </Card>
      )}
      <Segmented label="Feed" value={tab} onChange={setTab} options={[{ id: 'new', label: 'Live predictions' }, { id: 'results', label: 'Results' }]} />
      <div className="mt-4 space-y-3">
        {subs.length === 0 ? (
          <Empty title="You don't follow anyone yet">
            <Link to="/traders" className="font-semibold text-buy">Find traders on the marketplace</Link>
          </Empty>
        ) : items.length === 0 ? (
          <Empty title="Nothing here yet" />
        ) : (
          items.map((p) => <PredictionCard key={p.id} prediction={p} />)
        )}
      </div>
    </div>
  )
}
