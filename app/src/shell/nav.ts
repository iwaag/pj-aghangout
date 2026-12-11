// The browser history, owned here: every change of address goes through go()
// or replaceUrl(), so the shell hears it and mounts the destination. Each entry
// carries its depth in this tab (`idx`), so a back button can return to the
// place the person came from (history.back) or, on a first page, replace it.

type Listener = () => void
const listeners = new Set<Listener>()
const depth = () => (typeof history.state?.idx === 'number' ? history.state.idx as number : 0)
let idx = depth()
if (history.state?.idx === undefined) history.replaceState({ ...(history.state ?? {}), idx }, '')

// How the current entry was reached: 'push' (an in-app link), 'pop' (Back or
// Forward) or 'replace' (a redirect). Views use it to restore a kept position.
export let arrival: 'load' | 'push' | 'pop' | 'replace' = 'load'
// Counts arrivals (go, Back, Forward) but not a view's own replaceUrl: a view that
// rewrites its address as it goes stays mounted; coming to it again remounts it.
export let seq = 0

function emit() { for (const l of [...listeners]) l() }

export function subscribe(l: Listener): () => void { listeners.add(l); return () => { listeners.delete(l) } }
export const snapshot = () => location.search

export function go(url: string | URL, replace = false) {
  const u = new URL(url, location.href)
  if (u.href === location.href && !replace) return
  if (replace) { history.replaceState({ idx }, '', u); arrival = 'replace' }
  else { idx += 1; history.pushState({ idx }, '', u); arrival = 'push' }
  seq += 1
  emit()
}

// The address follows what a view shows (a filter, a selected record) without a new entry.
export function replaceUrl(url: string | URL) {
  const u = new URL(url, location.href)
  if (u.href === location.href) return
  history.replaceState({ idx }, '', u)
  emit()
}

// Back to where the person came from inside the app, else (a page opened directly) on to `fallback`,
// leaving this page in the history so browser Back returns to it.
export function back(fallback: string) {
  if (idx > 0) history.back()
  else go(fallback)
}

window.addEventListener('popstate', () => { idx = depth(); arrival = 'pop'; seq += 1; emit() })

// Plain links inside the app (`<a href="?cluster">`, legacy views' links) are
// navigations of the app, not page loads.
document.addEventListener('click', e => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
  if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return
  const u = new URL(a.href, location.href)
  if (u.origin !== location.origin || u.pathname !== location.pathname) return
  if (u.hash && u.search === location.search) return
  e.preventDefault()
  go(u)
})
