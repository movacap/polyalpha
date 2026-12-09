import { Navigate, useParams } from 'react-router-dom'
import { TraderProfileView } from '../components/TraderProfileView'
import { Empty, MockBadge, PageHeader } from '../components/ui'
import { CURRENT_USER_ID, getTraderByHandle } from '../data/traders'

export default function TraderProfile() {
  const { handle } = useParams()
  const t = handle ? getTraderByHandle(handle) : undefined
  if (t?.id === CURRENT_USER_ID) return <Navigate to="/profile" replace />
  return (
    <div>
      <PageHeader title={t ? `@${t.handle}` : 'Trader'} back right={<MockBadge />} />
      {t ? <TraderProfileView traderId={t.id} /> : <Empty title="Trader not found" />}
    </div>
  )
}
