import { useLayoutEffect } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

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

/**
 * Every route change (pathname or query) starts at the top of the page, except
 * in-place filter changes (replace navigations). A #hash scrolls to its anchor.
 */
export function ScrollToTop() {
  const { pathname, search, hash } = useLocation()
  const type = useNavigationType()
  useLayoutEffect(() => {
    if (type === 'REPLACE') return
    scrollTop()
    if (!hash) return
    // Lazy pages render their anchors a moment later: retry briefly.
    let tries = 0
    const find = () => {
      const el = document.getElementById(decodeURIComponent(hash.slice(1)))
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView()
      else if (++tries < 10) timer = setTimeout(find, 100)
    }
    let timer = setTimeout(find, 0)
    return () => clearTimeout(timer)
  }, [pathname, search, hash]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}
