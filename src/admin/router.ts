// Minimal client-side router for /admin/* (history API).
import { useEffect, useState } from 'react'

export type Tab = 'stats' | 'players' | 'claims'
export type Route =
  | { name: 'list' }
  | { name: 'new' }
  | { name: 'detail'; id: string; tab: Tab }
  | { name: 'edit'; id: string }
  | { name: 'notfound' }

export function parse(pathname: string, search: string): Route {
  const p = pathname.replace(/\/+$/, '')
  if (p === '/admin' || p === '/admin/campaigns') return { name: 'list' }
  if (p === '/admin/campaigns/new') return { name: 'new' }
  let m = /^\/admin\/campaigns\/([^/]+)\/edit$/.exec(p)
  if (m) return { name: 'edit', id: decodeURIComponent(m[1]) }
  m = /^\/admin\/campaigns\/([^/]+)$/.exec(p)
  if (m) {
    const t = new URLSearchParams(search).get('tab')
    const tab: Tab = t === 'players' || t === 'claims' ? t : 'stats'
    return { name: 'detail', id: decodeURIComponent(m[1]), tab }
  }
  return { name: 'notfound' }
}

export const paths = {
  list: () => '/admin',
  new: () => '/admin/campaigns/new',
  detail: (id: string, tab: Tab = 'stats') => `/admin/campaigns/${encodeURIComponent(id)}${tab === 'stats' ? '' : `?tab=${tab}`}`,
  edit: (id: string) => `/admin/campaigns/${encodeURIComponent(id)}/edit`,
}

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  if (to === window.location.pathname + window.location.search) return
  if (opts.replace) window.history.replaceState(null, '', to)
  else window.history.pushState(null, '', to)
  window.dispatchEvent(new Event('adm:navigate'))
  if (!opts.replace) window.scrollTo(0, 0)
}

export function useRoute(): Route {
  const read = () => parse(window.location.pathname, window.location.search)
  const [route, setRoute] = useState<Route>(read)
  useEffect(() => {
    const on = () => setRoute(read())
    window.addEventListener('popstate', on)
    window.addEventListener('adm:navigate', on)
    return () => { window.removeEventListener('popstate', on); window.removeEventListener('adm:navigate', on) }
  }, [])
  return route
}

/** Click handler for <a href> that keeps navigation client-side (still a real link for middle-click / copy). */
export function linkProps(to: string) {
  return {
    href: to,
    onClick: (e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; button: number; preventDefault(): void }) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
      e.preventDefault()
      navigate(to)
    },
  }
}
