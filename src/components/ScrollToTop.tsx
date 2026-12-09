import { useLayoutEffect } from 'react'
import { useLocation } from 'react-router-dom'

/** Scrolls the window to the top. Call with any value that changes on navigation. */
export function scrollTop() {
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior })
    } catch {
      /* jsdom: not implemented */
    }
  }
}

export function useScrollTopOn(key: unknown) {
  useLayoutEffect(() => {
    scrollTop()
  }, [key])
}

/** Every route change (pathname or query) starts at the top of the page. */
export function ScrollToTop() {
  const { pathname, search } = useLocation()
  useScrollTopOn(pathname + search)
  return null
}
