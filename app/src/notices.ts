// お知らせ: what signaller holds for the person as important notices, on the top page above the partners.
// Read from signaller's schedule service (found through WFE's service directory, as the long-task dashboard
// does) with the lobby's own refresh; nothing is shown when there is none or when signaller cannot be read
// (a quiet line in the console only). The page says nothing about what a notice is for.
import { agoJa } from './reading.ts'

export interface Notice { id: string; to?: string; title: string; link: string | null; from: string; posted: string; updated?: string; by?: string }

// Only an http(s) address becomes a link; anything else is shown as plain text.
export const safeLink = (link: string | null | undefined): string | null => {
  if (!link) return null
  try { const u = new URL(link); return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null } catch { return null }
}
export const noticeWhen = (n: Notice, now = Date.now()): string => Number.isNaN(Date.parse(n.posted)) ? '' : agoJa(n.posted, now)

export async function getJson<T>(url: string, ms = 10_000): Promise<T> {
  const c = new AbortController()
  const timer = setTimeout(() => c.abort(), ms)
  try {
    const r = await fetch(url, { cache: 'no-store', signal: c.signal })
    if (!r.ok) throw new Error(`${r.status} ${r.statusText}`)
    return await r.json() as T
  } finally { clearTimeout(timer) }
}

// Signaller's schedule service, found through WFE's service directory.
export async function signallerUrl(wfe: string): Promise<string> {
  const s = await getJson<{ services: { service: string; url: string | null }[] }>(new URL('api/services?project=signaller', wfe).toString())
  const u = s.services.find(x => x.service === 'schedule' && x.url)?.url ?? null
  if (!u) throw new Error('no running signaller schedule service')
  return u
}
