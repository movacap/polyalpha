import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { PredictionCard } from '../components/PredictionCard'
import { TraderRow } from '../components/TraderRow'
import { Avatar, Button, Card, Empty, MockBadge, PageHeader, Segmented } from '../components/ui'
import { CURRENT_USER_ID, getTrader } from '../data/traders'
import { evaluate } from '../lib/evaluations'
import { useApp, useLeaderboard } from '../store/AppStore'

type FeedTab = 'following' | 'premium' | 'discover'
const TABS: FeedTab[] = ['following', 'premium', 'discover']
const byNewest = (a: { publishedAt: string }, b: { publishedAt: string }) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)

export default function Feed() {
  const { state, allPredictions, dispatch, showToast } = useApp()
  const [params, setParams] = useSearchParams()
  const tab: FeedTab = TABS.includes(params.get('tab') as FeedTab) ? (params.get('tab') as FeedTab) : 'following'
  const setTab = (t: FeedTab) => setParams(t === 'following' ? {} : { tab: t }, { replace: true })
  const follows = state.follows
  const subs = state.subscriptions
  const board = useLeaderboard()

  const following = useMemo(
    // Public activity of followed traders: public predictions, and premium ones once resolved (they become public).
    () => allPredictions.filter((p) => follows.includes(p.authorId) && (!p.premium || evaluate(p).resolved)).sort(byNewest).slice(0, 40),
    [allPredictions, follows],
  )
  const premium = useMemo(() => allPredictions.filter((p) => p.premium && subs.includes(p.authorId)).sort(byNewest).slice(0, 40), [allPredictions, subs])
  const discover = useMemo(() => board.filter((r) => r.traderId !== CURRENT_USER_ID && !follows.includes(r.traderId)).slice(0, 12), [board, follows])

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
      <PageHeader title="Feed" subtitle="Traders you follow, your premium subscriptions and new talent" right={<MockBadge />} />
      {follows.length > 0 && (
        <div className="-mx-4 mb-6 flex gap-4 overflow-x-auto px-4">
          {follows.map((id) => {
            const t = getTrader(id)
            if (!t) return null
            return (
              <Link key={id} to={`/t/${t.handle}`} className="flex w-16 shrink-0 flex-col items-center gap-1">
                <Avatar name={t.displayName} color={t.avatarColor} ai={t.kind === 'ai'} size={52} />
                <span className="w-full truncate text-center text-sm font-medium">{t.displayName.split(' ')[0]}</span>
              </Link>
            )
          })}
        </div>
      )}
      {!state.settings.push && (
        <Card className="mb-6 flex items-center gap-4 p-5">
          <span className="text-2xl">🔔</span>
          <div className="flex-1 text-base"><b>Turn on push notifications</b><br /><span className="text-muted">New predictions, targets, levels and results.</span></div>
          <Button size="sm" onClick={enablePush}>Enable</Button>
        </Card>
      )}
      <Segmented label="Feed" value={tab} onChange={setTab} options={[{ id: 'following', label: 'Following' }, { id: 'premium', label: 'Premium' }, { id: 'discover', label: 'Discover' }]} />
      <div className="mt-6 space-y-4" data-testid={`feed-${tab}`}>
        {tab === 'following' && (follows.length === 0 ? (
          <Empty title="You don't follow anyone yet">Following is free. <button type="button" className="font-semibold text-buy" onClick={() => setTab('discover')}>Discover traders</button></Empty>
        ) : following.length === 0 ? <Empty title="No public prediction yet" /> : following.map((p) => <PredictionCard key={p.id} prediction={p} />))}

        {tab === 'premium' && (subs.length === 0 ? (
          <Empty title="No premium subscription yet">Exclusive predictions from the traders you subscribe to appear here. <Link to="/predictions" className="font-semibold text-buy">Discover premium predictions</Link></Empty>
        ) : premium.length === 0 ? <Empty title="No premium prediction yet" /> : premium.map((p) => <PredictionCard key={p.id} prediction={p} />))}

        {tab === 'discover' && (
          <>
            {discover.map((r) => {
              const t = getTrader(r.traderId)!
              return (
                <div key={r.traderId} className="space-y-2">
                  <TraderRow trader={t} stats={r.stats} rank={r.rank} />
                  <button type="button" onClick={() => { dispatch({ type: 'follow', traderId: t.id }); showToast(`You follow ${t.displayName} for free`) }} className="flex h-11 w-full items-center justify-center rounded-2xl bg-ink text-base font-semibold text-white">Follow {t.displayName} — Free</button>
                </div>
              )
            })}
            {discover.length === 0 && <Empty title="You already follow every ranked trader" />}
            <Link to="/predictions" className="flex h-[62px] w-full items-center justify-center rounded-2xl bg-card text-lg font-semibold">Browse all predictions</Link>
          </>
        )}
      </div>
    </div>
  )
}
