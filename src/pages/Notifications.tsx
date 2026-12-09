import { Link } from 'react-router-dom'
import { Button, Card, Empty, PageHeader, cx } from '../components/ui'
import { timeAgo } from '../lib/format'
import { useApp } from '../store/AppStore'

export default function Notifications() {
  const { state, dispatch } = useApp()
  return (
    <div>
      <PageHeader title="Notifications" back right={<Button size="sm" variant="secondary" onClick={() => dispatch({ type: 'read_all' })}>Mark all read</Button>} />
      {state.notifications.length === 0 && <Empty title="No notifications" />}
      <Card className="divide-y-2 divide-white">
        {state.notifications.map((n) => {
          const body = (
            <div className="flex gap-3 px-5 py-5">
              <span className={cx('mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full', n.read ? 'bg-transparent' : 'bg-buy')} />
              <div className="min-w-0 flex-1">
                <div className="text-lg font-semibold">{n.title}</div>
                <div className="text-base text-muted">{n.body}</div>
              </div>
              <span className="shrink-0 text-sm text-muted">{timeAgo(n.at)}</span>
            </div>
          )
          return n.predictionId ? <Link key={n.id} to={`/p/${n.predictionId}`} className="block hover:bg-gray-200">{body}</Link> : <div key={n.id}>{body}</div>
        })}
      </Card>
    </div>
  )
}
