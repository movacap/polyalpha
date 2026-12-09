import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from '../App'
import { AppProvider } from '../store/AppStore'

/** Renders the app at `path`. `seed` pre-loads part of the persisted state (e.g. an active Consensus Pro). */
export function renderApp(path = '/', seed?: Record<string, unknown>) {
  localStorage.clear()
  if (seed) localStorage.setItem('polyalpha.state.v2', JSON.stringify(seed))
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppProvider disableRealtime>
        <App />
      </AppProvider>
    </MemoryRouter>,
  )
}
