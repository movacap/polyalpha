import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from '../App'
import { AppProvider } from '../store/AppStore'

export function renderApp(path = '/') {
  localStorage.clear()
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppProvider disableRealtime>
        <App />
      </AppProvider>
    </MemoryRouter>,
  )
}
