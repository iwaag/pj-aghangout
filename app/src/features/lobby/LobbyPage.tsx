// The lobby (design.md *Destinations*; refactor_aghangout p2; top page redesign): the head (title, the
// partner, 新しい会話) and a row of icons. An icon opens its view below the row — one at a time: お知らせ,
// あなたの対応待ち, 進行中の会話, ワーカーPC, すべての会話, 課題 — while 長期タスク and WFE Home are links.
// The open view is in the address (`?view=`) and the tab's memory, so Back and reload bring it back.
// Reads: a view is read when opened and by its 更新 button, and every 15 s while it is open (that view
// only; すべての会話 never by timer); the closed views are not read — only the small sources behind the
// badges (requests, notices, the open-conversation count, workers, the challenge count) on page load,
// when the tab is shown again and every 60 s. Nothing is read while the tab is hidden. Nothing is rebuilt
// under a reply being typed (editors are keyed by conversation or request). The scroll is saved as the
// person scrolls and restored on Back, unless the person has moved meanwhile.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { newConversationId, type Participant } from '../../api.ts'
import { characterOf, FIXED_PARTNER, initials } from '../../characters.ts'
import { noticeWhen, safeLink } from '../../notices.ts'
import { listParams, listState, type ListState } from '../../reading.ts'
import { headOf } from '../../requests.ts'
import { openPartner } from '../../shell/redirects.ts'
import * as nav from '../../shell/nav.ts'
import { href } from '../../shell/route.ts'
import { galleryUrl, readListing, services, useStore } from '../../shell/services.ts'
import { session } from '../../shell/session.ts'
import { sealChar } from '../../ui.ts'
import { Feedback, useTitle } from '../../ui/ui.tsx'
import { isAccepting } from '../../workerGate.ts'
import { WorkerGates } from '../workers/WorkerGates.tsx'
import { CatalogView } from './CatalogView.tsx'
import { Board, yourTurn } from './Board.tsx'
import { ConversationList } from './ConversationList.tsx'
import { lobby, readBoard, readCatalog, readList, readListed, readNotices, readRequests, readWorkers, version } from './feeds.ts'
import { Requests } from './Requests.tsx'

const OPEN_POLL_MS = 15_000
const BADGE_POLL_MS = 60_000
type View = 'notices' | 'requests' | 'board' | 'workers' | 'all' | 'catalog' | 'challenges'
const VIEWS: View[] = ['notices', 'requests', 'board', 'workers', 'all', 'catalog', 'challenges']
const TITLE: Record<View, string> = { notices: 'お知らせ', requests: 'あなたの対応待ち', board: '進行中の会話', workers: 'ワーカーPC', all: 'すべての会話', catalog: 'カタログ', challenges: '課題' }
const asView = (v: unknown): View | null => VIEWS.includes(v as View) ? v as View : null
const icon = (name: string) => new URL(`icons/nav/${name}.png`, document.baseURI).href
const hasListParams = (q: URLSearchParams) => q.has('list') || q.has('state') || q.has('n')

function useNow(ms: number) {
  const [, set] = useState(0)
  useEffect(() => { const t = window.setInterval(() => set(n => n + 1), ms); return () => clearInterval(t) }, [ms])
  return Date.now()
}
const agoWords = (at: number | null, now: number) => {
  if (!at) return '読み込み中'
  const s = Math.max(0, Math.round((now - at) / 1000))
  return s < 60 ? `${s}秒前に更新` : s < 3600 ? `${Math.floor(s / 60)}分前に更新` : `${Math.floor(s / 3600)}時間前に更新`
}

export function LobbyPage({ search }: { search: string }) {
  useTitle('')
  useStore(version)
  const { listing, error, openChallenges } = useStore(services.listing)
  const person = listing?.person ?? null
  const q = new URLSearchParams(search)
  const state = listState(q)
  const [view, setViewState] = useState<View | null>(() => asView(q.get('view')) ?? (hasListParams(q) ? 'all' : (nav.arrival === 'pop' || nav.arrival === 'load' ? asView(session<string>('view')) : null)))
  const box = useRef<HTMLElement>(null)
  const panel = useRef<HTMLElement>(null)
  const dock = useRef<HTMLElement>(null)
  const touched = useRef(false)
  const frame = useRef(0)
  const viewRef = useRef(view)
  viewRef.current = view
  const stateRef = useRef(state)
  stateRef.current = state
  const personRef = useRef(person)
  personRef.current = person
  const now = useNow(5000)
  const stateKey = JSON.stringify(state)
  useEffect(() => { session('list', state) }, [stateKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // The address: ?view=<id> (with the list's own parameters for すべての会話).
  const setUrl = (v: View | null, s: ListState) => {
    const u = new URL(location.href)
    const p = new URLSearchParams()
    if (v) p.set('view', v)
    if (v === 'all') for (const [k, x] of listParams(s)) p.set(k, x)
    u.search = p.toString()
    nav.replaceUrl(u)
  }
  const setView = (v: View | null) => { session('view', v); setViewState(v); setUrl(v, stateRef.current) }

  // One view read now (opened, 更新, the open view's timer, the tab shown again).
  const readView = (v: View, fresh = false): Promise<unknown> => {
    switch (v) {
      case 'notices': return readNotices(personRef.current)
      case 'requests': return readRequests(fresh ? 0 : 10)
      case 'board': return readBoard(true)
      case 'workers': return readWorkers()
      case 'all': return readList(stateRef.current)
      case 'catalog': return readCatalog()
      case 'challenges': return readListed()
    }
  }

  // The badge sources: on load, when the tab is shown again, every 60 s (never while hidden).
  useEffect(() => {
    let timer: number | undefined
    let dead = false
    const poll = async (first: boolean) => {
      clearTimeout(timer)
      if (dead || document.hidden) return
      if (!first) await readListing()
      if (dead) return
      await Promise.all([readBoard(false), readRequests(), readNotices(personRef.current), readWorkers()])
      if (!dead) { place(); timer = window.setTimeout(() => void poll(false), BADGE_POLL_MS) }
    }
    const onVisibility = () => {
      if (document.hidden) { clearTimeout(timer); return }
      void poll(false)
      const v = viewRef.current
      if (v && v !== 'all') void readView(v)
    }
    document.addEventListener('visibilitychange', onVisibility)
    void poll(true)
    return () => { dead = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onVisibility) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The open view: read when opened, then every 15 s (すべての会話 reads itself on open and on a change of place).
  useEffect(() => {
    if (!view || view === 'all') return
    void readView(view)
    const t = window.setInterval(() => { if (!document.hidden) void readView(view) }, OPEN_POLL_MS)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view])

  // Focus moves to the view when it is opened by the person; Esc closes it and returns to its icon.
  const justOpened = useRef(false)
  useEffect(() => { if (view && justOpened.current) { justOpened.current = false; panel.current?.focus({ preventScroll: false }) } }, [view])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const v = viewRef.current
      if (e.key !== 'Escape' || !v || e.defaultPrevented) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.tagName === 'SELECT')) return
      close(v)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const close = (v: View) => { setView(null); dock.current?.querySelector<HTMLElement>(`[data-view="${v}"]`)?.focus() }
  const toggle = (v: View) => { if (view === v) { close(v); return } justOpened.current = true; setView(v) }

  // Back to the place the list was: restored on Back or reload, and again as its pieces arrive.
  const saved = useRef(nav.arrival === 'pop' || nav.arrival === 'load' ? session<number>('lobby.scroll') ?? 0 : 0)
  const place = () => { const el = box.current; if (el && !touched.current && saved.current) el.scrollTop = saved.current }
  useLayoutEffect(() => { place() })
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  const onScroll = () => {
    if (frame.current) return
    frame.current = requestAnimationFrame(() => { frame.current = 0; const el = box.current; if (el && el.isConnected) session('lobby.scroll', el.scrollTop) })
  }
  useEffect(() => { box.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true }) }, [])

  const moved = (s: ListState) => { session('list', s); setUrl('all', s) }
  const newConversation = () => nav.go(href({ conv: newConversationId() }))
  const targets = [...(listing?.participants ?? [])].filter(p => p.kind === 'project' && p.converse && p.workspace === FIXED_PARTNER)
  const notices = lobby.notices.data ?? []

  // Badges.
  const waiting = headOf(lobby.requests.data, lobby.requests.error).count
  const remote = (lobby.workers.data ?? []).filter(w => !w.local)
  const closedGates = remote.filter(w => !isAccepting(w)).length
  const unreachable = remote.some(w => w.state === 'unavailable')
  const turn = yourTurn()
  const open = lobby.board.data?.total ?? null
  const tiles: Tile[] = [
    { id: 'notices', ic: 'notices', label: 'お知らせ', badge: notices.length ? { n: notices.length, sr: `${notices.length}件のお知らせ` } : null },
    { id: 'requests', ic: 'requests', label: '対応待ち', badge: waiting ? { n: waiting, hot: true, sr: `${waiting}件、あなたの対応を待っています` } : null },
    { id: 'board', ic: 'talks', label: '進行中の会話', badge: open ? { n: open, turn: turn > 0, sr: `${open}件の進行中${turn ? `、うちあなたの番 ${turn}件` : ''}` } : null },
    { id: 'workers', ic: 'workers', label: 'ワーカーPC', badge: unreachable ? { n: '!', bad: true, sr: 'ワーカーPCに届かないものがあります' } : closedGates ? { n: closedGates, sr: `${closedGates}台のゲートが閉じています` } : null },
    { id: 'all', ic: 'records', label: 'すべての会話', badge: null },
    { id: 'catalog', ic: 'braindumps', label: 'カタログ', badge: null },
    ...(openChallenges !== null ? [{ id: 'challenges' as const, ic: 'challenges', label: '課題', badge: openChallenges ? { n: openChallenges, sr: `${openChallenges}件の未解決` } : null }] : []),
  ]
  const readAt: Record<View, number | null> = { notices: lobby.notices.at, requests: lobby.requests.at, board: lobby.board.at, workers: lobby.workers.at, all: lobby.list.at, catalog: lobby.catalog.at, challenges: lobby.listed }

  return (
    <main className="lobby ag-lobby" ref={box} onScroll={onScroll} onWheel={() => { touched.current = true }} onTouchStart={() => { touched.current = true }} onKeyDown={() => { touched.current = true }}>
      <div className="lobby-hero">
        <header className="lobby-head">
          <h1 tabIndex={-1}>aghangout</h1>
          {error && listing ? <p className="notice small">WFE is not answering ({error}); showing what was last read.</p> : null}
        </header>
        {listing?.disabled ? <p className="notice">Conversations are not configured on WFE: {listing.disabled}</p>
          : !listing && error ? <p className="notice">WFE is not answering: {error}. Retrying…</p>
            : !listing ? <p className="notice">Looking for everyone…</p>
              : targets.length ? <div className="cards">
                {targets.map(t => <PartnerCard key={t.participant} t={t} />)}
                <button type="button" className="new-conv" data-control="new-conversation" title="複数のプロジェクトを集め、ponderer に進行を頼めます" onClick={newConversation}>＋ 新しい会話</button>
              </div>
                : <p className="notice">{FIXED_PARTNER} is not offered by WFE (conversations.json projects).</p>}
        <nav className="dock" aria-label="ビュー" ref={dock}>
          {tiles.map(t => <Icon key={t.id} t={t} active={view === t.id} onClick={() => toggle(t.id)} />)}
          <a className="ic link same" data-link="tasks" href="?cluster"><img src={icon('dashboard')} alt="" width={54} height={54} /><span className="l">長期タスク</span></a>
          <a className="ic link" data-link="home" href={services.home} target="_blank" rel="noopener"><img src={icon('home')} alt="" width={54} height={54} /><span className="l">WFE Home</span></a>
          <a className="ic link" data-link="gallery" href={galleryUrl()} target="_blank" rel="noopener"><img src={icon('details')} alt="" width={54} height={54} /><span className="l">Gallery</span></a>
        </nav>
      </div>
      {view ? <section className="lv" id="lobby-view" data-open-view={view} role="region" aria-label={TITLE[view]} tabIndex={-1} ref={panel}>
        <header className="lv-head">
          <h2>{TITLE[view]}</h2>
          <span className="lv-ago" data-ago>{agoWords(readAt[view], now)}</span>
          <button type="button" className="lv-btn" data-control="view-refresh" onClick={() => void readView(view, true)}>↻ 更新</button>
          <button type="button" className="lv-btn" data-control="view-close" aria-label="閉じる" onClick={() => close(view)}>✕</button>
        </header>
        <div className="lv-body">
          {view === 'notices' ? (notices.length ? <ul className="notice-list">{notices.map(n => {
            const link = safeLink(n.link)
            return <li key={n.id} className="notice-line" data-notice={n.id}>
              {link ? <a className="notice-title" href={link} target="_blank" rel="noopener">{n.title}</a> : <span className="notice-title">{n.title}</span>}
              <span className="notice-by">{[n.from ? `${n.from} が掲載` : '', noticeWhen(n)].filter(Boolean).join(' · ')}</span>
            </li>
          })}</ul> : <Empty at={lobby.notices.at}>いま届いているお知らせはありません。</Empty>) : null}
          {view === 'requests' ? <Requests person={person} /> : null}
          {view === 'board' ? <Board person={person} /> : null}
          {view === 'workers' ? <>
            {lobby.workers.error && lobby.workers.data?.some(w => !w.local) ? <Feedback phase="stale" retry={() => void readWorkers()}>ワーカーPCの状態を更新できていません（{lobby.workers.error}）</Feedback> : null}
            {remote.length ? <WorkerGates workers={lobby.workers.data} wfe={new URL(services.home, location.href).toString()} person={person} reread={readWorkers} />
              : <Empty at={lobby.workers.at}>{lobby.workers.error && !lobby.workers.data ? `ワーカーPCの状態を読めませんでした（${lobby.workers.error}）。` : '受付を切り替えられるワーカーPCはありません。'}</Empty>}
          </> : null}
          {view === 'all' ? <ConversationList state={state} moved={moved} /> : null}
          {view === 'catalog' ? <CatalogView /> : null}
          {view === 'challenges' ? <div className="lobby-challenges" aria-label="課題">
            <span className="small ch-lobby-note">いつか解決したい問題の記録</span>
            <a className="ch-lobby-open" href={href({ challenges: true })}>課題を見る（未解決 {openChallenges ?? 0}件）</a>
          </div> : null}
        </div>
      </section> : null}
      <footer className="lobby-foot">
        {services.release ? <p className="release" title="Served release">release {services.release}</p> : null}
      </footer>
    </main>
  )
}

interface Badge { n: number | string; hot?: boolean; bad?: boolean; turn?: boolean; sr: string }
interface Tile { id: View; ic: string; label: string; badge: Badge | null }

function Icon({ t, active, onClick }: { t: Tile; active: boolean; onClick: () => void }) {
  const b = t.badge
  return (
    <button type="button" className={`ic${b?.hot ? ' hot' : ''}`} data-view={t.id} aria-expanded={active} aria-controls="lobby-view" onClick={onClick}>
      <img src={icon(t.ic)} alt="" width={54} height={54} />
      <span className="l">{t.label}</span>
      {b ? <><span className={`bd${b.hot ? ' hot' : ''}${b.bad ? ' bad' : ''}${b.turn ? ' turn' : ''}`} aria-hidden="true" data-badge={t.id}>{b.n}</span><span className="visually-hidden">{b.sr}</span></> : null}
    </button>
  )
}

function Empty({ children, at }: { children: string; at: number | null }) {
  return at === null ? <p className="empty">読み込んでいます…</p> : <div className="lv-empty"><img src={icon('done')} alt="" width={54} height={54} /><div>{children}</div></div>
}

function PartnerCard({ t }: { t: Participant }) {
  const c = characterOf(t)
  const ok = t.state === 'available'
  return (
    <button type="button" className="card" disabled={!ok} style={{ ['--accent' as string]: c.accent }} data-target={t.participant} aria-label={`Talk with ${c.name}`}
      onClick={() => { if (ok) void openPartner(t.participant).then(to => nav.go(to)) }}>
      {c.face ? <img className="card-face" src={c.faceSmall ?? c.face} alt="" loading="lazy" /> : <div className="card-face plain">{initials(c.name)}</div>}
      <div className="card-body">
        <div className="card-name" data-seal={sealChar(t.workspace, c.name)}>{c.name}{c.nickname ? <span className="card-nick">{c.nickname}</span> : null}</div>
        <div className="card-role">{c.role}</div>
        {ok ? null : <div className="card-problem" role="note">Unavailable: {t.problem ?? 'WFE cannot start a turn here now'}</div>}
      </div>
    </button>
  )
}
