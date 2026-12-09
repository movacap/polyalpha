import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useApp } from '../store/AppStore'
import { cx } from './ui'

const NAV = [
  { to: '/', label: 'Home', icon: 'M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z' },
  { to: '/traders', label: 'Traders', icon: 'M4 20V10m6 10V4m6 16v-7m4 7H2' },
  { to: '/feed', label: 'Feed', icon: 'M4 6h16M4 12h16M4 18h10' },
  { to: '/profile', label: 'Profile', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 9a8 8 0 0 1 16 0' },
]

export function BottomNav() {
  const { state } = useApp()
  const unread = state.notifications.filter((n) => !n.read).length
  return (
    <nav aria-label="Main" className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 backdrop-blur">
      <ul className="mx-auto grid max-w-xl grid-cols-4">
        {NAV.map((n) => (
          <li key={n.to}>
            <NavLink to={n.to} end={n.to === '/'} className={({ isActive }) => cx('relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold', isActive ? 'text-ink' : 'text-gray-400')}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d={n.icon} />
              </svg>
              {n.label}
              {n.to === '/feed' && unread > 0 && <span className="absolute right-[28%] top-2 h-2.5 w-2.5 rounded-full bg-sell" aria-label={`${unread} unread`} />}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

export function Toast() {
  const { toast } = useApp()
  if (!toast) return null
  return (
    <div role="status" className="pa-pop fixed inset-x-0 top-3 z-50 mx-auto w-[min(92vw,420px)] rounded-2xl border border-line bg-white px-4 py-3 text-sm font-semibold shadow-lg">
      {toast.message}
    </div>
  )
}

export function AppLayout() {
  const { pathname } = useLocation()
  const wide = pathname.startsWith('/admin') || pathname.startsWith('/developers') || pathname.startsWith('/methodology')
  return (
    <div className="min-h-screen pb-24">
      <main className={cx('mx-auto px-4', wide ? 'max-w-5xl' : 'max-w-xl')}>
        <Outlet />
      </main>
      <Toast />
      <BottomNav />
    </div>
  )
}
