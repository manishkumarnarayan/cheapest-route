import { useEffect, useState, type MouseEvent } from 'react'

export type View = 'landing' | 'planner'

const viewOf = (path: string): View => (path.replace(/\/+$/, '') === '/planner' ? 'planner' : 'landing')

/** Switches view without reloading the page. The address bar follows. */
export function navigate(path: string) {
  if (location.pathname !== path) {
    history.pushState(null, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }
  window.scrollTo(0, 0)
}

/** Which view the address asks for. Back and forward buttons work too. */
export function useView(): View {
  const [view, setView] = useState<View>(() => viewOf(location.pathname))
  useEffect(() => {
    const update = () => setView(viewOf(location.pathname))
    window.addEventListener('popstate', update)
    return () => window.removeEventListener('popstate', update)
  }, [])
  return view
}

/**
 * Props for an ordinary link that switches view in place. Opening it in a new tab,
 * or with a modifier key, still works as a normal link.
 */
export const viewLink = (path: string) => ({
  href: path,
  onClick: (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0) return
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    navigate(path)
  },
})
