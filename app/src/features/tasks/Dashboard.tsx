// The long-task dashboard (design.md *The dashboard*): `?cluster` (Simple) and `?cluster&view=detail`.
// Feeds arrive independently (feeds.ts) and each arrival re-renders this page; everything is React and keyed
// by entity (refactor_aghangout p2): the task cards by task, the timetable's tickets and the diagram's bars
// by work and attempt. What the reader chose — the Simple window and open ticket, the selected attempt, the
// scroll boxes, the focused control — lives here or in a kept element and survives every arrival. A delayed
// or failed history read is said at the timeline it affects; the tasks above stay usable.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { counters, fmtTime, isMain, orderTasks, relations, scaleWindow, SPAN_DAYS, DAY, taskColors, ZONE } from '../../clusterModel.ts'
import * as nav from '../../shell/nav.ts'
import { href } from '../../shell/route.ts'
import { useStore } from '../../shell/services.ts'
import { Feedback, TopBar, useFocusHeading, useTitle } from '../../ui/ui.tsx'
import type { GateWorker } from '../../workerGate.ts'
import { WorkerGates } from '../workers/WorkerGates.tsx'
import { DetailTimeline } from './DetailTimeline.tsx'
import { DashboardFeeds, POLL_MS, type FeedName } from './feeds.ts'
import { SIMPLE_START, SimpleTimetable, type SimpleState } from './SimpleTimetable.tsx'
import { DetailCard, SimpleCards } from './TaskCards.tsx'

const FEED_JA: Record<FeedName, string> = { signaller: 'タスクの状態', attempts: '最新の実行記録', workers: 'PC の接続状態', history: '過去の実行記録' }
const FEED_EN: Record<FeedName, string> = { signaller: 'tasks (signaller)', attempts: 'live attempts and queue (WFE)', workers: 'workers (WFE)', history: 'attempt history (WFE)' }
const clock = (t: number) => `${fmtTime(t, false)}:${String(new Date(t).getSeconds()).padStart(2, '0')}`

export function Dashboard({ detail }: { detail: boolean }) {
  const [f] = useState(() => new DashboardFeeds())
  const version = useStore(f.version)
  const [simple, setSimple] = useState<SimpleState>(SIMPLE_START)
  const [selected, setSelected] = useState<string[] | null>(null)
  const body = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useTitle('長期タスク')
  useFocusHeading(true)

  useEffect(() => { f.start(); return () => f.destroy() }, [f])
  // Simple's window start is asked of its state (the feeds read history from there).
  const simpleRef = useRef(simple)
  simpleRef.current = simple
  useEffect(() => { f.simpleStart = () => { const s = simpleRef.current; return scaleWindow(s.scale, Date.now(), s.anchor).start } }, [f])
  const needHistory = useCallback((from: number) => f.wantHistory(from), [f])
  // The Simple timetable's lane follows the page's width (a phone keeps a readable lane and scrolls inside).
  useLayoutEffect(() => {
    const b = body.current
    if (!b) return
    setWidth(b.clientWidth)
    let t: number | undefined
    const ro = new ResizeObserver(() => { clearTimeout(t); t = window.setTimeout(() => setWidth(w => Math.abs(b.clientWidth - w) > 8 ? b.clientWidth : w), 150) })
    ro.observe(b)
    return () => { ro.disconnect(); clearTimeout(t) }
  }, [])

  const now = Date.now()
  const observed = f.observed ?? now
  const tasks = f.overview ? orderTasks(f.overview.tasks) : []
  const colors = taskColors(tasks)
  const all = f.allAttempts()
  const main = tasks.filter(isMain)

  const setMode = (d: boolean) => {
    if (d === detail) return
    nav.replaceUrl(`${location.pathname}?cluster${d ? '&view=detail' : ''}`)
  }

  // One line per failed or stale feed: what is affected and when it was last read.
  const feedLines = (Object.keys(f.feeds) as FeedName[]).filter(k => k !== 'history').flatMap(k => {
    const s = f.feeds[k]
    const stale = s.ok && s.at && now - s.at > 3 * POLL_MS + 15_000
    if (s.ok !== false && !stale) return []
    return [{ k, text: `${FEED_JA[k]}を${s.ok === false ? '読めません' : '更新できていません'}（${s.at ? `最終取得 ${clock(s.at)}` : 'まだ取得できていません'}）`, error: s.error, phase: s.ok === false ? 'bad' as const : 'stale' as const }]
  })

  // A history read that failed, or one still on its way after a window moved back: said at the timeline.
  const hs = f.feeds.history
  const historyNote = hs.ok === false
    ? <Feedback phase="stale" retry={() => f.retry()}><span title={hs.error ?? ''}>過去の実行記録を読めません（{hs.at ? `最終取得 ${clock(hs.at)}` : 'まだ取得できていません'}）。読めない区間は「履歴なし」と表示しています</span></Feedback>
    : f.covered === null ? <Feedback phase="pending">実行記録を読んでいます…</Feedback> : null
  const rel = relations(tasks, f.delegations, colors)
  const n = f.names
  const start = f.viewStart, end = start + SPAN_DAYS * DAY
  const c = counters(all, f.queued, start, end, observed)
  const haveAttempts = f.covered !== null
  const nix = (n: number | null, word: string, unit: string) => (
    <div className="cl-nixie"><output className="cl-digit" aria-label={`${word}: ${n ?? 'unavailable'} ${unit}`}>{n === null ? '–' : String(n)}</output><span className="cl-nixie-word">{word}</span><span className="cl-nixie-unit">{unit}</span></div>)
  const [ended, setEnded] = useState(false)

  return (
    <main className="cluster-page ag-dashboard">
      <TopBar back={{ label: 'aghangout', go: () => nav.back(href({ lobby: true })) }} title="長期タスク"
        sub={<span className="cs-obs">{f.observed ? `観測 ${fmtTime(f.observed, false)}` : '読込中'} · {ZONE}</span>}>
        <div className="ag-seg cs-switch" role="group" aria-label="表示モード">
          <button type="button" className="ag-chip" aria-pressed={!detail} onClick={() => setMode(false)}>Simple</button>
          <button type="button" className="ag-chip" aria-pressed={detail} onClick={() => setMode(true)}>Detail</button>
        </div>
      </TopBar>
      <div className="cl-body" ref={body}>
        {detail ? <>
          <header className="cl-head">
            <span className="cl-hanko" aria-hidden="true">調</span>
            <div className="cl-titles"><h2 className="cl-h">Long-Running Tasks on the Cluster</h2>
              <p>What the recurring tasks have accumulated, what happens now, and which machines did the work. <span className="cl-zone">Times: {ZONE}.</span></p></div>
            <div className="cl-counters" role="group" aria-label="Counters">
              {nix(haveAttempts ? c.running : null, '実行中', 'attempts now')}{nix(haveAttempts ? c.queued : null, '待機中', 'jobs now')}
              {nix(haveAttempts ? c.completed : null, '済', 'attempts in view')}{nix(haveAttempts ? c.interrupted : null, '中断', 'attempts in view')}
            </div>
          </header>
          <div className="cl-feeds" role="status" aria-live="polite">
            <ul>{(Object.keys(f.feeds) as FeedName[]).map(k => {
              const s = f.feeds[k]
              const age = s.at ? `${clock(s.at)} (${Math.round((now - s.at) / 1000)} s ago)` : 'never'
              return <li key={k} className={s.ok === false ? 'cl-feed-bad' : 'cl-feed-ok'}><i className={`cl-lamp${s.ok === false ? ' off' : s.ok ? ' on' : ''}`} />
                {s.ok === false ? `${FEED_EN[k]}: unavailable — ${s.error}; last good ${age}` : `${FEED_EN[k]}: ${s.ok ? `read ${age}` : 'reading…'}`}</li>
            })}</ul>
            {feedLines.length ? <button type="button" className="cl-retry" onClick={() => f.retry()}>Retry now</button> : null}
          </div>
        </> : feedLines.length ? <div className="cs-notices">
          {feedLines.map((l, i) => <Feedback key={l.k} phase={l.phase} retry={i === feedLines.length - 1 ? () => f.retry() : undefined}><span title={l.error ?? ''}>{l.text}</span></Feedback>)}
        </div> : null}
        <WorkerGates workers={f.feeds.workers.ok === null ? null : f.workers as GateWorker[]} wfe={f.wfe} person={f.person} reread={async () => (await f.rereadWorkers()) as GateWorker[] | null} />
        {detail ? (
          <section className="cl-types" aria-labelledby="cl-h-types">
            <h2 id="cl-h-types">Long-Running Tasks</h2>
            {!f.overview ? <p className="cl-empty" role="status">{f.feeds.signaller.ok === false ? `The tasks cannot be read: ${f.feeds.signaller.error}` : 'Reading the tasks…'}</p> : <>
              {main.length ? <div className="cl-cards">{main.map(t => <DetailCard key={t.id} f={f} t={t} color={colors.get(t.id)!} all={all} now={now} />)}</div> : <p className="cl-empty">No active recurring task.</p>}
              {tasks.length > main.length ? <details className="cl-more" open={ended} onToggle={e => setEnded((e.currentTarget as HTMLDetailsElement).open)}>
                <summary>Ended tasks ({tasks.length - main.length})</summary>
                <div className="cl-cards cl-cards-small">{tasks.filter(t => !isMain(t)).map(t => <DetailCard key={t.id} f={f} t={t} color={colors.get(t.id)!} all={all} now={now} />)}</div>
              </details> : null}
            </>}
          </section>
        ) : <SimpleCards f={f} tasks={tasks} main={main} colors={colors} all={all} now={now} />}
        {detail ? <DetailTimeline f={f} selected={selected} select={setSelected} historyNote={historyNote} />
          : width ? <SimpleTimetable set={setSimple} st={simple} needHistory={needHistory} historyNote={historyNote}
            x={{ now, observed, tasks, main, colors, rel, all, queued: f.queued, workers: f.workers, plans: f.plans,
              names: { project: ws => n?.projects.get(ws) ?? ws, workflow: (ws, wf) => n?.workflows.get(`${ws}/${wf}`) ?? wf },
              covered: f.covered, gaps: f.gaps, attemptsDown: f.feeds.attempts.ok === false, width: width - 32 }} /> : null}
      </div>
    </main>
  )
}
