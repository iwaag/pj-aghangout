// Every place of the application, parsed once from the address and built back
// into one. A deep link, an in-app link and Back therefore agree on the place.
//   ./                       the lobby (React, features/lobby/; ?list=…&state=…&n=… keeps the list's place)
//   ./?conv=<id>             a conversation (React, features/room/): reading; &view=play: playback; one
//                            WFE does not have yet: its setup, created by the first words
//   ./?with=<ws>[&conv=<id>] a partner's room: their last conversation, else newest, else new
//   ./?cite=…&attach=…        a new conversation with citations / challenges in its composer
//   ./?guild=<id>&rev=<n>     a new conversation, Ponderer leading, citing that guild request's revision (agguild p5)
//   ./?discussion=<id>        an older link to a conversation
//   ./?view=catalog-new      the screen for writing a new braindump (React, features/catalog/)
//   ./?cluster[&view=detail]  the long-task dashboard (React, features/tasks/)
//   ./?challenges, ?challenge=<id>[&trial=][&at=]   every project's challenges (React, features/challenges/)
//   ./?manifest=<id>[&conv=][&v=], ?manifests=<room>  a manifest beside its room, an accepted version, a room's
//                            manifests (React, features/manifests/)
import { listParams, listState, type ListState } from '../reading.ts'
import { session } from './session.ts'

export type Dest =
  | { kind: 'lobby' }
  | { kind: 'room'; conv: string; with: string | null; play: boolean }
  | { kind: 'partner'; with: string }
  | { kind: 'start'; cite: string[]; attach: string[]; guild?: { id: string; rev: number | null } }
  | { kind: 'cluster'; detail: boolean }
  | { kind: 'braindump-new' }
  | { kind: 'challenges'; id: string | null; trial: string | null; at: string | null }
  | { kind: 'manifest'; id: string; conv: string | null; v: number | null }
  | { kind: 'manifests'; conv: string }
  | { kind: 'redirect'; to: string }

// A place as in-app links name it: href() builds its address.
export type Place = { conv?: string; with?: string; lobby?: boolean; challenges?: boolean; challenge?: string; trial?: string; at?: string; manifest?: string; v?: number; manifests?: string; play?: boolean; list?: ListState }

export const ID = /^[a-z0-9][a-z0-9-]{0,47}$/
// A challenge is its directory's name (WFE docs/challenges.md).
export const CHALLENGE_ID = /^(?!operations$)[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

export function parse(search: string): Dest {
  const q = new URLSearchParams(search)
  if (q.get('view') === 'catalog-new') return { kind: 'braindump-new' }
  if (q.has('cite') || q.has('attach')) return { kind: 'start', cite: q.getAll('cite'), attach: q.getAll('attach') }
  const g = q.get('guild')
  if (g) { const rev = Number(q.get('rev')); return { kind: 'start', cite: [], attach: [], guild: { id: g, rev: Number.isInteger(rev) && rev > 0 ? rev : null } } }
  if (q.has('cluster')) return { kind: 'cluster', detail: q.get('view') === 'detail' }
  if (q.has('challenges') || q.get('challenge')) {
    const id = q.get('challenge')
    const ok = !!id && CHALLENGE_ID.test(id)
    return { kind: 'challenges', id: ok ? id : null, trial: ok ? q.get('trial') : null, at: ok ? q.get('at') : null }
  }
  const mid = q.get('manifest')
  if (mid !== null) {
    if (!ID.test(mid)) return { kind: 'redirect', to: href({ lobby: true }) }
    const v = Number(q.get('v'))
    const conv = q.get('conv')
    return { kind: 'manifest', id: mid, conv: conv && ID.test(conv) ? conv : null, v: Number.isInteger(v) && v > 0 ? v : null }
  }
  const ml = q.get('manifests')
  if (ml !== null) return ID.test(ml) ? { kind: 'manifests', conv: ml } : { kind: 'redirect', to: href({ lobby: true }) }
  const old = q.get('discussion')
  if (old) return { kind: 'redirect', to: href(ID.test(old) ? { conv: old } : { lobby: true }) }
  const conv = q.get('conv')
  const w = q.get('with')
  if (conv) return ID.test(conv) ? { kind: 'room', conv, with: w, play: q.get('view') === 'play' } : { kind: 'redirect', to: href({ lobby: true }) }
  if (w) return { kind: 'partner', with: w }
  return { kind: 'lobby' }
}

// Where the conversation list was, for the way back from a room (this tab only).
export const lastList = (): ListState => session<ListState>('list') ?? listState(new URLSearchParams())

export function href(to: Place): string {
  const q = new URLSearchParams()
  if (to.lobby) for (const [k, v] of listParams(to.list ?? lastList())) q.set(k, v)
  else if (to.manifest) { q.set('manifest', to.manifest); if (to.conv) q.set('conv', to.conv); if (to.v) q.set('v', String(to.v)) }
  else if (to.manifests) q.set('manifests', to.manifests)
  else if (to.challenges || to.challenge) {
    if (to.challenge) q.set('challenge', to.challenge); else q.set('challenges', '')
    if (to.challenge && to.trial) q.set('trial', to.trial)
    if (to.challenge && to.at) q.set('at', to.at)
  } else {
    if (to.with) q.set('with', to.with)
    if (to.conv) q.set('conv', to.conv)
    if (to.conv && to.play) q.set('view', 'play')
  }
  const s = q.toString().replace(/(^|&)(challenges|cluster)=(&|$)/, '$1$2$3')
  return `${location.pathname}${s ? `?${s}` : ''}`
}

// The key under which a destination stays mounted: a change of address that
// keeps the key (a list filter, a selected challenge) does not remount it.
export function keyOf(d: Dest): string {
  switch (d.kind) {
    case 'room': return `room:${d.conv}`
    // Beside a room, the destination stays mounted while the room does: opening its other manifest keeps the conversation.
    case 'manifest': return d.conv && !d.v ? `manifest-room:${d.conv}` : `manifest:${d.id}:${d.conv ?? ''}:${d.v ?? ''}`
    case 'manifests': return `manifests:${d.conv}`
    case 'partner': return `partner:${d.with}`
    case 'redirect': return `redirect:${d.to}`
    default: return d.kind
  }
}
