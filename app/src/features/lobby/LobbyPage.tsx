// The lobby (design.md *Destinations*; refactor_aghangout p2): お知らせ, あなたの対応待ち, the partners, the
// worker PCs' gates, the open-conversation board and — when chosen or named by the address — every
// conversation with its filter and paging, then challenges and the way to the dashboard. Each piece reads
// its own feed (feeds.ts) every 15 s while the page is shown; nothing is rebuilt under a reply being typed
// (editors are keyed by conversation or request). The scroll is saved as the person scrolls and restored on
// Back, again as the pieces arrive, unless the person has moved meanwhile.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { newConversationId, type Participant } from '../../api.ts'
import { characterOf, FIXED_PARTNER, initials } from '../../characters.ts'
import { noticeWhen, safeLink } from '../../notices.ts'
import { listParams, listState, type ListState } from '../../reading.ts'
import { openPartner } from '../../shell/redirects.ts'
import * as nav from '../../shell/nav.ts'
import { href } from '../../shell/route.ts'
import { readListing, services, useStore } from '../../shell/services.ts'
import { session } from '../../shell/session.ts'
import { sealChar } from '../../ui.ts'
import { Feedback, useTitle } from '../../ui/ui.tsx'
import { WorkerGates } from '../workers/WorkerGates.tsx'
import { Board } from './Board.tsx'
import { ConversationList } from './ConversationList.tsx'
import { lobby, readBoard, readList, readNotices, readRequests, readWorkers, version } from './feeds.ts'
import { Requests } from './Requests.tsx'

const POLL_MS = 15_000
const showingAll = (q: URLSearchParams) => session<boolean>('all') === true || q.has('list') || q.has('state') || q.has('n')

export function LobbyPage({ search }: { search: string }) {
  useTitle('')
  useStore(version)
  const { listing, error, openChallenges } = useStore(services.listing)
  const person = listing?.person ?? null
  const q = new URLSearchParams(search)
  const state = listState(q)
  const [all, setAll] = useState(() => showingAll(q))
  const showAll = all || q.has('list') || q.has('state') || q.has('n')
  const box = useRef<HTMLElement>(null)
  const touched = useRef(false)
  const frame = useRef(0)
  const stateKey = JSON.stringify(state)
  useEffect(() => { session('list', state) }, [stateKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Reads: every piece at once, then every 15 s while shown (and at once when the tab is shown again).
  useEffect(() => {
    let timer: number | undefined
    let dead = false
    const p = () => services.listing.get().listing?.person ?? null
    const poll = async (first: boolean) => {
      clearTimeout(timer)
      if (dead || document.hidden) return
      if (!first) await readListing()
      if (dead) return
      await Promise.all([readBoard(), readRequests(), readNotices(p()), readWorkers()])
      if (!dead) { place(); timer = window.setTimeout(() => void poll(false), POLL_MS) }
    }
    const onVisibility = () => { if (!document.hidden) void poll(false); else clearTimeout(timer) }
    document.addEventListener('visibilitychange', onVisibility)
    void poll(true)
    return () => { dead = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onVisibility) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // The full list reads with the lobby's poll too (its own place is read by ConversationList on a change).
  useEffect(() => {
    if (!showAll) return
    const t = window.setInterval(() => { if (!document.hidden) void readList(state) }, POLL_MS)
    return () => clearInterval(t)
  }, [showAll, stateKey]) // eslint-disable-line react-hooks/exhaustive-deps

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

  const moved = (s: ListState) => { session('list', s); const u = new URL(location.href); u.search = new URLSearchParams(listParams(s)).toString(); nav.replaceUrl(u) }
  const toggleAll = () => { session('all', !showAll); setAll(!showAll); if (showAll) nav.replaceUrl(location.pathname) }
  const newConversation = () => nav.go(href({ conv: newConversationId() }))
  const targets = [...(listing?.participants ?? [])].filter(p => p.kind === 'project' && p.converse && p.workspace === FIXED_PARTNER)
  const notices = lobby.notices.data ?? []

  return (
    <main className="lobby ag-lobby" ref={box} onScroll={onScroll} onWheel={() => { touched.current = true }} onTouchStart={() => { touched.current = true }} onKeyDown={() => { touched.current = true }}>
      {notices.length ? <section className="lobby-notices" aria-label="お知らせ">
        <h2>お知らせ</h2>
        <ul className="notice-list">{notices.map(n => {
          const link = safeLink(n.link)
          return <li key={n.id} className="notice-line" data-notice={n.id}>
            {link ? <a className="notice-title" href={link} target="_blank" rel="noopener">{n.title}</a> : <span className="notice-title">{n.title}</span>}
            <span className="notice-by">{[n.from ? `${n.from} が掲載` : '', noticeWhen(n)].filter(Boolean).join(' · ')}</span>
          </li>
        })}</ul>
      </section> : null}
      <Requests person={person} />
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
      </div>
      {lobby.workers.error && !lobby.workers.data ? null : <WorkerGates workers={lobby.workers.data} wfe={new URL(services.home, location.href).toString()} person={person} reread={readWorkers} />}
      {lobby.workers.error && lobby.workers.data?.some(w => !w.local) ? <Feedback phase="stale" retry={() => void readWorkers()}>ワーカーPCの状態を更新できていません（{lobby.workers.error}）</Feedback> : null}
      <Board person={person} />
      <div className="all-toggle">
        <button type="button" className="show-all" aria-pressed={showAll} data-control="show-all" onClick={toggleAll}>{showAll ? '▾ すべての会話（終了済みを含む）を閉じる' : '▸ 終了済みも含めたすべての会話を表示'}</button>
      </div>
      {showAll ? <ConversationList state={state} moved={moved} /> : null}
      {openChallenges !== null ? <section className="lobby-challenges" aria-label="課題">
        <h2>課題</h2>
        <span className="small ch-lobby-note">いつか解決したい問題の記録</span>
        <a className="ch-lobby-open" href={href({ challenges: true })}>課題を見る（未解決 {openChallenges}件）</a>
      </section> : null}
      <footer className="lobby-foot">
        <nav className="foot-links" aria-label="Links">
          <a className="icon-btn" href="?cluster"><img className="nav-ic" src={new URL('icons/nav/dashboard.png', document.baseURI).href} alt="" width={24} height={24} /><span>Long-task dashboard</span></a>
          <a className="icon-btn" href={services.home} target="_blank" rel="noopener"><img className="nav-ic" src={new URL('icons/nav/home.png', document.baseURI).href} alt="" width={24} height={24} /><span>WFE Home ↗</span></a>
        </nav>
        {services.release ? <p className="release" title="Served release">release {services.release}</p> : null}
      </footer>
    </main>
  )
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
