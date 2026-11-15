// aghangout: meet the project agents. The address says where the person is:
//   ./                      the lobby (everyone who can be talked with, and every conversation)
//   ./?with=<workspace>     that partner's one-to-one room: the conversation last
//                           open with them, else their newest, else a new one
//   ./?conv=<id>            one conversation, whatever its shape (one project,
//                           several, led by ponderer); a new id with no partner
//                           is set up there (members, ponderer leading)
//   ./?with=<ws>&conv=<id>  a new one-to-one conversation with that partner
//   ./?discussion=<id>      an older link: the same conversation (?conv=<id>)
//   ./?list=check&state=open&n=40
//                           the lobby with its conversation list in that place
//   ./?cite=<path>[&cite=…][&attach=<challenge id>…]
//                           a new conversation, led by ponderer, with those braindumps
//                           of the catalog cited and those challenges attached in its
//                           composer (agdev user_catalog p4: WFE's Catalog page links here)
//   ./?challenges           every project's challenges (challenge p1)
//   ./?challenge=<id>[&trial=<name>][&at=<commit>]
//                           one challenge (or one of its trials), at its latest
//                           revision or at one (challenge p3)
// Who takes part in a conversation is WFE's record; the room shows it.
import './styles.css'
import './chooser.css'
import { apiBase, HttpApi, newConversationId, type Api, type ConversationRow, type Listing, type Participant } from './api.ts'
import { ChallengePanel } from './challenges.ts'
import { ConversationList } from './conversationList.ts'
import { clear, h } from './dom.ts'
import * as local from './local.ts'
import { lobby } from './lobby.ts'
import { listParams, listState, type ListState } from './reading.ts'
import { Room, type Place } from './room.ts'
import * as look from './ui.ts'

const root = document.getElementById('app')!
let api: Api
let home = '/wfe/'
let listing: Listing | null = null
let listError: string | null = null
let latest = new Map<string, ConversationRow>()
let room: Room | { el: HTMLElement; destroy(): void; focus(): void } | null = null
let lobbyTimer: number | undefined
let release: string | null = null
let convList: ConversationList | null = null
let openChallenges: number | null = null

// A new conversation with a challenge attached, led by ponderer (challenge
// p1): its composer holds the challenge; like every new room it is named by
// the person's first words (challenge p4).
function discussChallenge(c: { id: string; commit: string; title: string }) {
  const id = newConversationId()
  local.setAttached(id, [{ id: c.id, commit: c.commit, title: c.title }])
  navigate({ conv: id })
}

function navigate(to: Place & { list?: ListState }, replace = false) {
  const url = new URL(location.href)
  url.search = ''
  if (to.lobby) for (const [k, v] of listParams(to.list ?? lastList())) url.searchParams.set(k, v)
  else if (to.challenges || to.challenge) {
    if (to.challenge) url.searchParams.set('challenge', to.challenge)
    else url.searchParams.set('challenges', '')
    if (to.challenge && to.trial) url.searchParams.set('trial', to.trial)
    if (to.at) url.searchParams.set('at', to.at)
  } else {
    if (to.with) url.searchParams.set('with', to.with)
    if (to.conv) url.searchParams.set('conv', to.conv)
  }
  if (replace) history.replaceState(null, '', url)
  else history.pushState(null, '', url)
  void show()
}
window.addEventListener('popstate', () => void show())

// Where the conversation list was, for the way back from a room: its state
// and how far it was scrolled (this tab only; it survives storage being blocked).
function session<T>(key: string, value?: T): T | null {
  try {
    if (value === undefined) { const v = sessionStorage.getItem(`aghangout.${key}`); return v === null ? null : JSON.parse(v) as T }
    sessionStorage.setItem(`aghangout.${key}`, JSON.stringify(value))
  } catch { /* not remembered */ }
  return null
}
const lastList = (): ListState => session<ListState>('list') ?? listState(new URLSearchParams())
const scroller = () => root.querySelector<HTMLElement>('.lobby')

// The participants and the person (any page of the list carries them), and
// each partner's newest one-to-one conversation for the lobby's cards.
async function readListing() {
  try { listing = await api.list({ limit: 1 }); listError = null } catch (e) { listError = (e as Error).message }
  const partners = (listing?.participants ?? []).filter(p => p.kind === 'project' && p.converse)
  const rows = await Promise.all(partners.map(p => api.list({ with: p.participant, mode: 'direct', limit: 1 }).then(l => [p.participant, l.conversations[0]] as const).catch(() => [p.participant, undefined] as const)))
  latest = new Map(rows.filter((r): r is readonly [string, ConversationRow] => !!r[1]))
  try { openChallenges = (await api.challenges({ state: 'open', limit: 1 })).counts.open } catch { openChallenges = null }
}

// The lobby. Its conversation list is one component kept across refreshes,
// so its place (view, filter, rows, scroll) is never lost by redrawing.
function showLobby(o: { back?: boolean } = {}) {
  const kept = room ? null : scroller()?.scrollTop ?? null
  room?.destroy(); room = null
  const state = listState(new URLSearchParams(location.search))
  session('list', state)
  if (!convList) convList = new ConversationList({
    api,
    open: id => { session('scroll', scroller()?.scrollTop ?? 0); navigate({ conv: id }) },
    newConversation: () => navigate({ conv: newConversationId() }),
    moved: s => { session('list', s); const url = new URL(location.href); url.search = new URLSearchParams(listParams(s)).toString(); history.replaceState(null, '', url) },
  }, state)
  const changed = JSON.stringify(convList.state) !== JSON.stringify(state)
  convList.state = state
  clear(root)
  root.append(lobby({ listing, latest, error: listError, home, release, open: p => openPartner(p.participant), conversations: convList.el, challenges: openChallenges, openChallenges: () => navigate({ challenges: true }) }))
  const place = (top: number | null) => { const el = scroller(); if (el && top !== null) el.scrollTop = top }
  place(kept)
  void convList.load().then(() => { if (!room) place(o.back || changed ? session<number>('scroll') ?? 0 : kept) })
  clearTimeout(lobbyTimer)
  lobbyTimer = window.setTimeout(async () => { if (!room) { await readListing(); if (!room) showLobby() } }, 15000)
}

// A partner's room: the conversation last open with them, else their newest
// open one-to-one, else a new one.
function openPartner(workspace: string) {
  const newest = latest.get(workspace)
  const conv = local.lastWith(workspace) ?? (newest && newest.state === 'open' ? newest.id : null) ?? newConversationId()
  navigate({ with: workspace, conv })
}

function showRoom(id: string, partner: string | null) {
  clearTimeout(lobbyTimer)
  room?.destroy()
  const participants: Participant[] = listing?.participants ?? []
  room = new Room({ api, id, participants, person: listing?.person ?? null, files: listing?.attachmentFiles ?? null, home, partner, navigate: to => navigate(to), discuss: discussChallenge })
  clear(root)
  root.append(room.el)
  room.focus()
}

// Every project's challenges as a page of its own (challenge p1): the same
// component as the rooms' 課題 panel, without a composer to attach to.
class ChallengePage {
  readonly el: HTMLElement
  readonly panel: ChallengePanel
  constructor(o: { id?: string; at?: string; trial?: string }) {
    // The address follows what is on screen, so a challenge, a trial or a
    // revision can be linked as it is seen.
    const onPlace = (p: { id: string | null; at?: string; trial?: string }) => {
      const url = new URL(location.href)
      url.search = ''
      if (p.id) url.searchParams.set('challenge', p.id); else url.searchParams.set('challenges', '')
      if (p.id && p.trial) url.searchParams.set('trial', p.trial)
      if (p.id && p.at) url.searchParams.set('at', p.at)
      if (url.href !== location.href) history.replaceState(null, '', url)
    }
    this.panel = new ChallengePanel({ api, person: listing?.person ?? null, discuss: discussChallenge, conversationUrl: conv => `?conv=${encodeURIComponent(conv)}`, onPlace })
    this.el = h('main.challenge-page', null,
      h('header.top', null,
        h('button.back', { type: 'button', onclick: () => navigate({ lobby: true }), 'aria-label': 'ロビーへ戻る' }, '‹', h('span.back-label', null, ' aghangout')),
        h('div.who', null, h('strong', null, '課題'), h('span.dest', null, 'すべてのプロジェクト')),
        h('a.home', { href: home, target: '_blank', rel: 'noopener' }, 'Home ↗')),
      h('div.challenge-page-body', null, this.panel.el))
    if (o.id) this.panel.showDetail(o.id, o.at, o.trial); else this.panel.showList()
  }
  destroy() { /* nothing polls */ }
  focus() { this.el.querySelector<HTMLElement>('input, button.ch-open')?.focus() }
}

const ID = /^[a-z0-9][a-z0-9-]{0,47}$/

// A new conversation with braindumps of the catalog cited or challenges
// attached (agdev user_catalog p4): its composer holds them, the person
// writes the words. The address becomes the new room's, so a reload does not
// start another.
async function startWith(cites: string[], attach: string[]) {
  const id = newConversationId()
  const known = cites.length ? await api.braindumps().catch(() => null) : null
  local.setCited(id, [...new Set(cites)].filter(c => /^[a-z0-9][a-z0-9_.-]*(\/[a-z0-9][a-z0-9_.-]*)*$/.test(c)).map(c => ({ id: c, title: known?.find(b => b.id === c)?.title ?? c })))
  const held: local.Attached[] = []
  for (const c of [...new Set(attach)]) {
    if (!/^(?!operations$)[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(c)) continue
    const r = await api.challenge(c).catch(() => null)
    if (r?.latest) held.push({ id: c, commit: r.latest.commit, title: r.latest.title })
  }
  if (held.length) local.setAttached(id, held)
  navigate({ conv: id }, true)
}

async function show() {
  const q = new URLSearchParams(location.search)
  if (q.has('cite') || q.has('attach')) { await startWith(q.getAll('cite'), q.getAll('attach')); return }
  if (q.has('challenges') || q.get('challenge')) {
    clearTimeout(lobbyTimer)
    room?.destroy()
    if (!listing) await readListing()
    const id = q.get('challenge')
    // A challenge is its directory's name (WFE docs/challenges.md).
    const valid = !!id && /^(?!operations$)[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id)
    room = new ChallengePage({ ...(valid ? { id: id! } : {}), ...(valid && q.get('at') ? { at: q.get('at')! } : {}), ...(valid && q.get('trial') ? { trial: q.get('trial')! } : {}) })
    clear(root)
    root.append(room.el)
    return
  }
  // An older link to a discussion's meeting room names the same conversation.
  const old = q.get('discussion')
  if (old) { navigate(ID.test(old) ? { conv: old } : { lobby: true }, true); return }
  const conv = q.get('conv')
  const withWs = q.get('with')
  if (!listing) await readListing()
  if (conv) {
    if (!ID.test(conv)) { navigate({ lobby: true }, true); return }
    const partner = withWs && (listing?.participants ?? []).some(p => p.participant === withWs && p.kind === 'project') ? withWs : null
    showRoom(conv, partner)
    return
  }
  if (withWs) { openPartner(withWs); return }
  showLobby({ back: true })
}

// The served release: RELEASE.json beside index.html, written by the deploy
// script; absent in development and on the fixture.
async function readRelease() {
  try {
    const r = await fetch(new URL('RELEASE.json', location.href), { cache: 'no-store' })
    if (!r.ok) return
    const c = await r.json() as { commit?: unknown }
    if (typeof c.commit === 'string' && /^[0-9a-f]{7,40}$/i.test(c.commit)) release = c.commit.slice(0, 7)
  } catch { /* no release file: no release shown */ }
}

async function start() {
  // The first page: which look, until it has been chosen (src/ui.ts).
  const ui = look.chosen()
  if (!ui) { clear(root); root.append(look.chooser()); return }
  await look.apply(ui)
  const base = await apiBase()
  api = new HttpApi(base)
  home = base
  await readRelease()
  await show()
}

void start().catch(e => { clear(root); root.append(h('p.notice', null, `aghangout could not start: ${(e as Error).message}`)) })
