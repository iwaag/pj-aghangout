// What the lobby reads (refactor_aghangout p2), each feed on its own and kept for the tab's life, so
// returning from a room shows what was last read while it reads again: the open-conversation board
// (rows, and the small `?since=` view of a row with something going on), あなたの対応待ち, お知らせ, the
// workers and the full conversation list for the list's place. Every feed keeps its last good data and
// its error; `version` announces any arrival. Nothing here is a recorded fact of the browser's own.
import { ApiError, type CatalogBraindump, type ConversationRow, type ConversationView, type Listing, type PersonRequests } from '../../api.ts'
import { getJson, type Notice } from '../../notices.ts'
import type { ListState } from '../../reading.ts'
import { readListing, services, Store } from '../../shell/services.ts'
import type { GateWorker } from '../../workerGate.ts'
import { hasWork, reviewsDue } from '../../board.ts'

const REVIEW_REREAD_MS = 300_000
export interface Feed<T> { data: T | null; error: string | null; at: number | null }
const empty = <T>(): Feed<T> => ({ data: null, error: null, at: null })
const msg = (e: unknown) => e instanceof ApiError ? e.message : (e as Error).message

export const version = new Store(0)
const bump = () => version.set(version.get() + 1)

export const lobby = {
  board: empty<{ rows: ConversationRow[]; total: number }>(),
  views: new Map<string, ConversationView | null>(),
  sig: new Map<string, { sig: string; at: number }>(),
  requests: empty<PersonRequests>(),
  notices: empty<Notice[]>(),
  workers: empty<GateWorker[]>(),
  catalog: empty<CatalogBraindump[] | 'none'>(),
  list: empty<Listing>() as Feed<Listing> & { state?: string },
  signaller: null as string | null,
  listed: null as number | null, // when the listing (participants, open-challenge count) was last read
}

// The listing again (the challenge count, the partners), with the time it was read.
export async function readListed() {
  await readListing()
  lobby.listed = Date.now()
  bump()
}

// `full` false = the badge's small read: the open list only (count and who is awaited by the rows' status);
// the per-row views are read when the board is open (or was, and a row changed).
export async function readBoard(full = true) {
  try {
    const l = await services.api.list({ category: 'conversation', state: 'open', limit: 30 })
    lobby.board = { data: { rows: l.conversations, total: l.total }, error: null, at: Date.now() }
    bump()
    if (!full) return
    // A row's view is read when its list row changed, or when a human review waits on it and its view is
    // five minutes old (a round's own state is not in the list row); otherwise the cached view stays.
    const now = Date.now()
    const sigOf = (d: ConversationRow) => JSON.stringify([d.newest, d.updated, d.status])
    const stale = (d: ConversationRow) => !lobby.views.has(d.id) || lobby.sig.get(d.id)?.sig !== sigOf(d) || (reviewsDue(lobby.views.get(d.id) ?? null).length > 0 && now - (lobby.sig.get(d.id)?.at ?? 0) > REVIEW_REREAD_MS)
    const busy = l.conversations.filter(d => hasWork(d) && stale(d))
    const resting = l.conversations.filter(d => !hasWork(d) && stale(d))
    const readAll = async (need: ConversationRow[]) => {
      let i = 0
      const worker = async () => {
        while (i < need.length) {
          const d = need[i++]!
          try { lobby.views.set(d.id, await services.api.view(d.id, d.newest)) } catch { lobby.views.set(d.id, null) }
          lobby.sig.set(d.id, { sig: sigOf(d), at: Date.now() })
        }
      }
      await Promise.all([worker(), worker(), worker(), worker()])
    }
    await readAll(busy)
    if (resting.length) { bump(); await readAll(resting) }
    for (const id of [...lobby.views.keys()]) if (!l.conversations.some(r => r.id === id)) lobby.views.delete(id)
  } catch (e) { lobby.board = { ...lobby.board, error: msg(e) } }
  bump()
}
// A row's view read again now (after a reply or a review), whatever its list row says.
export function forgetRow(id: string) { lobby.sig.delete(id) }

export async function readRequests(maxAge = 10) {
  try { lobby.requests = { data: await services.api.personRequests(maxAge), error: null, at: Date.now() } } catch (e) { lobby.requests = { ...lobby.requests, error: msg(e) } }
  bump()
  return lobby.requests.data
}

// お知らせ from signaller's schedule service (found through WFE's service directory). Unreadable: the
// last read stays and the console says why; the page says nothing about what a notice is for.
export async function readNotices(person: string | null) {
  if (!person) { lobby.notices = { data: [], error: null, at: Date.now() }; bump(); return }
  try {
    if (!lobby.signaller) {
      const s = await getJson<{ services: { service: string; url: string | null }[] }>(new URL('api/services?project=signaller', services.home).toString())
      lobby.signaller = s.services.find(x => x.service === 'schedule' && x.url)?.url ?? null
      if (!lobby.signaller) throw new Error('no running signaller schedule service')
    }
    const r = await getJson<{ notices?: Notice[] }>(new URL('api/notices', lobby.signaller).toString())
    lobby.notices = { data: Array.isArray(r.notices) ? r.notices.filter(n => n && typeof n.title === 'string') : [], error: null, at: Date.now() }
  } catch (e) {
    lobby.signaller = null
    lobby.notices = { ...lobby.notices, error: msg(e) }
    console.warn(`notices: not read (${msg(e)})`)
  }
  bump()
}

export async function readWorkers(): Promise<GateWorker[] | null> {
  try { lobby.workers = { data: (await getJson<{ workers: GateWorker[] }>(new URL('api/workers', services.home).toString())).workers, error: null, at: Date.now() } } catch (e) { lobby.workers = { ...lobby.workers, error: msg(e) } }
  bump()
  return lobby.workers.data
}

// The full list for one place (view, filter, how many rows). A read for a place no longer shown is dropped.
let listGen = 0
export async function readList(s: ListState) {
  const key = JSON.stringify(s)
  const g = ++listGen
  try {
    const data = await services.api.list({ category: s.view, state: s.filter, limit: s.n })
    if (g !== listGen) return
    lobby.list = { data, error: null, at: Date.now(), state: key }
  } catch (e) { if (g !== listGen) return; lobby.list = { ...lobby.list, error: msg(e) } }
  bump()
}

// The catalog's braindumps for the カタログ view: the whole list is read (the search covers all of it), the
// view shows the latest few. 'none' = this WFE has no catalog.
export async function readCatalog() {
  try { lobby.catalog = { data: (await services.api.braindumps()) ?? 'none', error: null, at: Date.now() } } catch (e) { lobby.catalog = { ...lobby.catalog, error: msg(e) } }
  bump()
}
