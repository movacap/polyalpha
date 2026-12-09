import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import { ScrollToTop } from './components/ScrollToTop'
import { AppLayout } from './components/Layout'
import { Empty, PageHeader } from './components/ui'
import Feed from './pages/Feed'
import Markets from './pages/Markets'
import Notifications from './pages/Notifications'
import PredictionDetail from './pages/PredictionDetail'
import Profile from './pages/Profile'
import Subscribe from './pages/Subscribe'
import TraderProfile from './pages/TraderProfile'
import Traders from './pages/Traders'
import CreatePrediction from './pages/CreatePrediction'

const Admin = lazy(() => import('./pages/Admin'))
const Developers = lazy(() => import('./pages/Developers'))
const Methodology = lazy(() => import('./pages/Methodology'))
const Compare = lazy(() => import('./pages/Compare'))
const ConsensusDetail = lazy(() => import('./pages/ConsensusDetail'))
const ConsensusTrackRecord = lazy(() => import('./pages/ConsensusTrackRecord'))
const ConsensusPro = lazy(() => import('./pages/ConsensusPro'))
const Home = lazy(() => import('./pages/Home'))
const Discover = lazy(() => import('./pages/Discover'))
const Monetization = lazy(() => import('./pages/Monetization'))

export default function App() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-muted">Loading…</div>}>
      <ScrollToTop />
      <Routes>
        <Route path="/create" element={<CreatePrediction />} />
        <Route element={<AppLayout />}>
          <Route index element={<Markets />} />
          <Route path="/markets/:symbol" element={<ConsensusDetail />} />
          <Route path="/consensus/track-record" element={<ConsensusTrackRecord />} />
          <Route path="/consensus-pro" element={<ConsensusPro />} />
          <Route path="/predictions" element={<Discover />} />
          <Route path="/dashboard" element={<Home />} />
          <Route path="/monetization" element={<Monetization />} />
          <Route path="/trader/:handle" element={<TraderProfile />} />
          <Route path="/traders" element={<Traders />} />
          <Route path="/t/:handle" element={<TraderProfile />} />
          <Route path="/t/:handle/subscribe" element={<Subscribe />} />
          <Route path="/feed" element={<Feed />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/p/:id" element={<PredictionDetail />} />
          <Route path="/notifications" element={<Notifications />} />
          <Route path="/methodology" element={<Methodology />} />
          <Route path="/compare" element={<Compare />} />
          <Route path="/developers" element={<Developers />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="*" element={<div className="pt-4"><PageHeader title="Not found" back="/" /><Empty title="This page does not exist" /></div>} />
        </Route>
      </Routes>
    </Suspense>
  )
}
