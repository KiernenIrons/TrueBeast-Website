import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

/**
 * Scroll position on page changes (Dec 2026: going Home → Merch kept the old scroll, so people landed halfway
 * down). A link to another page starts at the top (or at #id when the link has one); browser back/forward and
 * reloads go back to where that history entry was left. Positions are kept per history entry in sessionStorage.
 * Pages are lazy-loaded, so a restore keeps trying for a moment until the page is tall enough, and stops as soon
 * as the visitor scrolls themselves. Same-page changes (?query, #tab on /account or /admin) don't scroll.
 */
const STORE = 'tb-scroll'
const KEEP = 60

function readStore(): Record<string, number> {
  try { return JSON.parse(sessionStorage.getItem(STORE) || '{}') || {} } catch { return {} }
}

export default function ScrollManager() {
  const location = useLocation()
  const navType = useNavigationType()
  const positions = useRef<Record<string, number>>(readStore())
  const order = useRef<string[]>(Object.keys(positions.current))
  const keyRef = useRef(location.key)
  const lastPath = useRef<string | null>(null)
  const cancelRestore = useRef<(() => void) | null>(null)

  const persist = () => {
    const keys = order.current.slice(-KEEP)
    const out: Record<string, number> = {}
    for (const k of keys) if (k in positions.current) out[k] = positions.current[k]
    try { sessionStorage.setItem(STORE, JSON.stringify(out)) } catch { /* private mode / full */ }
  }

  useEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
    // saved straight away (not on the next frame), so a position can never be filed under the next page
    const onScroll = () => {
      const k = keyRef.current
      if (!(k in positions.current)) order.current.push(k)
      positions.current[k] = window.scrollY
    }
    addEventListener('scroll', onScroll, { passive: true })
    addEventListener('pagehide', persist)
    return () => { removeEventListener('scroll', onScroll); removeEventListener('pagehide', persist) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const prevPath = lastPath.current
    keyRef.current = location.key
    lastPath.current = location.pathname
    cancelRestore.current?.()
    persist()

    const to = (y: number) => window.scrollTo({ top: y, left: 0, behavior: 'instant' as ScrollBehavior })
    // keep trying for a moment (the page's code may still be loading); give up if the visitor scrolls
    const keepTrying = (attempt: () => boolean) => {
      let raf = 0
      const until = performance.now() + 2500
      const stop = () => {
        cancelAnimationFrame(raf)
        for (const ev of ['wheel', 'touchstart', 'keydown', 'mousedown'] as const) removeEventListener(ev, stop)
        cancelRestore.current = null
      }
      for (const ev of ['wheel', 'touchstart', 'keydown', 'mousedown'] as const) addEventListener(ev, stop, { passive: true })
      cancelRestore.current = stop
      const step = () => { if (attempt() || performance.now() > until) return stop(); raf = requestAnimationFrame(step) }
      step()
    }

    if (navType === 'POP') {
      // back/forward, or a reload/first visit (also POP)
      const y = positions.current[location.key]
      if (y == null) { if (prevPath !== null) to(0); return }
      keepTrying(() => { to(y); return Math.abs(window.scrollY - y) < 2 })
      return
    }
    if (prevPath === location.pathname) return // same page: ?query or #tab change
    to(0)
    if (location.hash.length > 1) {
      const id = decodeURIComponent(location.hash.slice(1))
      keepTrying(() => { const el = document.getElementById(id); if (!el) return false; el.scrollIntoView(); return true })
    }
  }, [location.key]) // eslint-disable-line react-hooks/exhaustive-deps

  return null
}
