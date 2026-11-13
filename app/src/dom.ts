// A small element builder: h('div.card', {onclick}, children).
type Child = Node | string | null | undefined | false
type Props = Record<string, unknown> & { class?: string; style?: string; dataset?: Record<string, string> }

export function h<K extends keyof HTMLElementTagNameMap>(spec: K | `${K}.${string}` | `${K}#${string}`, props: Props | null = null, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const [tagAndId, ...classes] = spec.split('.')
  const [tag, id] = tagAndId!.split('#')
  const el = document.createElement(tag as K)
  if (id) el.id = id
  if (classes.length) el.className = classes.join(' ')
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue
    if (k === 'class') el.className = [el.className, String(v)].filter(Boolean).join(' ')
    else if (k === 'dataset') Object.assign(el.dataset, v)
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener)
    else if (k in el && k !== 'style' && k !== 'list') (el as unknown as Record<string, unknown>)[k] = v
    else el.setAttribute(k, v === true ? '' : String(v))
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c)
  return el
}

export function clear(el: Element) { while (el.firstChild) el.firstChild.remove() }

// Relative time in words, for lists and lines.
export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000))
  if (s < 45) return 'just now'
  if (s < 90) return '1 min ago'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 5400) return '1 h ago'
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} d ago`
}

// A file of this application as an absolute URL. A relative url() inside a
// CSS custom property resolves against the stylesheet (assets/), not the
// page, so backgrounds are given absolute.
export const asset = (path: string) => new URL(path, document.baseURI).href
