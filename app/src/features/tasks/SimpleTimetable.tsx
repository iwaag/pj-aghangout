// The Simple timetable in React (big_long_task p7 ex1; refactor_aghangout p2): the workers' tickets in a 6 h /
// today / 7 d window below the task cards. Same feeds and attribution as Detail (clusterModel.ts); nothing is
// invented. The window, the open ticket and the scroll box are the reader's: they live in the dashboard
// (`SimpleState`) and survive every feed arrival; the scroll container is one element for the page's life.
// A history read that failed or is still on its way is drawn at the interval it affects; the rest stays usable.
import { useEffect, useLayoutEffect, useRef } from 'react'
import {
  fmtDuration, fmtTime, futures, kindOf, localMidnight, runKey, sameDay, scaleWindow, SCALES, shiftAnchor, spans, layoutTickets, taskName, WEEKDAY, wfeRunUrl, addDays, KIND_COLOR, DAY, summarize, rowBudget,
  type Attempt, type Plan, type QueuedJob, type RecurringTask, type Relation, type Scale, type Span, type Ticket, type Worker, type WorkRef,
} from '../../clusterModel.ts'

export interface SimpleState { scale: Scale; anchor: number | null; open: { worker: string; key: string } | null }
export const SIMPLE_START: SimpleState = { scale: '6h', anchor: null, open: null }
export interface SimpleInput {
  now: number; observed: number; tasks: RecurringTask[]; main: RecurringTask[]; colors: Map<string, string>; rel: Map<string, Relation>
  all: Attempt[]; queued: QueuedJob[]; workers: Worker[]; plans: Map<string, Plan>
  names: { project: (ws: string) => string; workflow: (ws: string, wf: string) => string }
  covered: { from: number; to: number } | null; gaps: { from: number; to: number; error: string }[]; attemptsDown: boolean
  width: number
}

let canvas: HTMLCanvasElement | null = null
let fontPx = 13.5
function measure(text: string): number {
  canvas ??= document.createElement('canvas')
  const c = canvas.getContext('2d')
  if (!c) return text.length * 7.5
  c.font = `600 ${fontPx}px ${getComputedStyle(document.body).fontFamily || 'sans-serif'}`
  return Math.ceil(c.measureText(text).width)
}
const geom = (x: SimpleInput, scale: Scale) => { const plate = x.width < 600 ? 84 : 112; return { plate, laneW: Math.max(x.width - plate - 8, scale === '6h' ? 640 : scale === 'today' ? 760 : 820) } }
const rankOf = (x: SimpleInput) => { const order = x.tasks.map(t => t.id); return (s: Span) => s.work.task ? (s.work.planning ? 60 : 0) + order.indexOf(s.work.task) : 50 }
function workOf(x: SimpleInput) {
  return (a: Attempt): WorkRef => {
    const key = runKey(a.workspace, a.workflow, a.run)
    const r = x.rel.get(key)
    const href = wfeRunUrl(a.workspace, a.workflow, a.run)
    if (r) return { key, label: `${r.title} · ${r.role === 'planning' ? '計画と判定' : r.work ?? r.action ?? a.workflow}`, color: r.color, kind: 'task', task: r.task, href, planning: r.role === 'planning', group: `task:${r.task}`, groupName: r.title, cycle: r.cycle }
    const kind = kindOf(a, x.rel)
    const proj = x.names.project(a.workspace).replace(/\s*\(.*\)$/, '')
    const label = kind === 'coordination' ? 'warden · 調整' : `${proj} · ${x.names.workflow(a.workspace, a.workflow)}`
    return { key, label, color: KIND_COLOR[kind as Exclude<typeof kind, 'task'>] ?? KIND_COLOR.oneoff, kind, task: null, href, group: kind === 'oneoff' ? `proj:${a.workspace}` : undefined, groupName: proj }
  }
}
const ticketKey = (s: Span) => `${s.work.key}|${s.start}`

export function SimpleTimetable({ x, st, set, needHistory, historyNote }: { x: SimpleInput; st: SimpleState; set: (s: SimpleState) => void; needHistory: (from: number) => void; historyNote: React.ReactNode }) {
  const scroll = useRef<HTMLDivElement>(null)
  const shown = useRef(false)
  const focusKey = useRef<string | null>(null)
  const { start, end } = scaleWindow(st.scale, x.now, st.anchor)
  const wants = !x.covered || x.covered.from > start
  useEffect(() => { if (wants) needHistory(start) }, [wants, start, needHistory])
  const span = end - start
  const { plate: PLATE, laneW } = geom(x, st.scale)
  const toPx = (ms: number) => ((Math.max(start, Math.min(end, ms)) - start) / span) * laneW
  const shownAttempts = x.all.filter(a => kindOf(a, x.rel) === 'task' || kindOf(a, x.rel) === 'oneoff')
  const hidden = x.all.filter(a => !shownAttempts.includes(a) && Date.parse(a.began) < end && (a.ended ? Date.parse(a.ended) : x.observed) >= start)
  const sp0 = spans(shownAttempts, workOf(x), start, end, x.observed, span)
  const budget = rowBudget(new Set([...x.workers.map(w => w.id), ...sp0.map(s => s.worker)]).size)
  fontPx = budget.font
  const sp = summarize(sp0, toPx, measure)
  const rank = rankOf(x)
  const go = (next: Partial<SimpleState>) => set({ ...st, ...next })

  // The present on first sight (the right end); afterwards the reader's place. A control that had the focus
  // keeps it when an update replaces what it stands for.
  useLayoutEffect(() => {
    const el = scroll.current
    if (el && !shown.current && el.scrollWidth > el.clientWidth) { el.scrollLeft = el.scrollWidth; shown.current = true }
    if (focusKey.current && (document.activeElement === document.body || !document.activeElement)) el?.parentElement?.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(focusKey.current)}"]`)?.focus({ preventScroll: true })
  })
  const onFocus = (e: React.FocusEvent) => { focusKey.current = (e.target as HTMLElement).dataset.focusKey ?? null }

  // axis
  const ticks: React.ReactNode[] = [], vlines: React.ReactNode[] = []
  const step = st.scale === '6h' ? 3600_000 : st.scale === 'today' ? 3 * 3600_000 : DAY
  let tk = st.scale === '7d' ? localMidnight(start) : Math.ceil(start / step) * step
  if (st.scale !== '7d') { const d = new Date(start); d.setMinutes(0, 0, 0); tk = d.getTime(); while (tk < start) tk += step; if (st.scale === 'today') tk = start }
  for (; tk <= end; tk = st.scale === '7d' ? addDays(tk, 1) : tk + step) {
    const d = new Date(tk)
    const label = st.scale === '7d' ? `${d.getMonth() + 1}/${d.getDate()}(${WEEKDAY[d.getDay()]})` : `${String(d.getHours()).padStart(2, '0')}:00`
    ticks.push(<span key={tk} className={`cs-tick${st.scale === '7d' ? ' cs-tick-day' : ''}`} style={{ left: toPx(tk) }}>{label}</span>)
    vlines.push(<i key={tk} className="cs-vline" style={{ left: PLATE + toPx(tk) }} aria-hidden="true" />)
  }
  const fut = futures(x.tasks, x.queued, x.colors, x.rel, x.plans).filter(f => f.at >= x.now - 60_000)
  const futIn = fut.filter(f => f.at >= start && f.at <= end), futLater = fut.filter(f => f.at > end).sort((a, b) => a.at - b.at)
  const nowIn = x.now >= start && x.now <= end
  const workerIds = [...new Set([...x.workers.map(w => w.id), ...sp.map(s => s.worker)])]
  const openSel = st.open

  return (
    <section className="cs-table" aria-labelledby="cs-h-table" onFocus={onFocus}>
      <div className="cs-table-head">
        <h2 id="cs-h-table">作業した PC</h2>
        <div className="cs-nav" role="group" aria-label="表示する時間">
          {(Object.keys(SCALES) as Scale[]).map(k => <button key={k} type="button" data-focus-key={`scale:${k}`} aria-pressed={st.scale === k} onClick={() => go({ scale: k, anchor: null, open: null })}>{SCALES[k]}</button>)}
          <span className="cs-sep" aria-hidden="true" />
          <button type="button" data-focus-key="prev" aria-label="前へ" onClick={() => go({ anchor: shiftAnchor(st.scale, x.now, st.anchor, -1) ?? x.now - 1, open: null })}>‹</button>
          <button type="button" data-focus-key="next" aria-label="次へ" disabled={st.anchor === null} onClick={() => go({ anchor: shiftAnchor(st.scale, x.now, st.anchor, 1), open: null })}>›</button>
          {st.anchor !== null ? <button type="button" data-focus-key="now" onClick={() => go({ anchor: null, open: null })}>現在</button> : null}
          <span className="cs-range">{fmtTime(start, !sameDay(start, x.now) || st.scale !== '6h')} – {fmtTime(end, !sameDay(end, x.now))}</span>
        </div>
        {historyNote}
        <ul className="cs-legend" aria-label="凡例">
          {x.main.map(t => <li key={t.id}><i className="cl-swatch" style={{ ['--c' as string]: x.colors.get(t.id) }} />{taskName(t)}</li>)}
          <li><i className="cl-swatch" style={{ ['--c' as string]: KIND_COLOR.oneoff }} />その他の依頼</li>
          <li className="cl-running"><i className="cl-lamp" />実行中</li><li className="cl-interrupted"><i className="cl-lamp" />中断</li>
          {hidden.length ? <li className="cs-hidden">会話・調整 {hidden.length} 件は Detail</li> : null}
        </ul>
      </div>
      <div className="cs-scroll" ref={scroll}>
        <div className="cs-grid" style={{ width: PLATE + laneW, ['--pitch' as string]: `${budget.pitch}px`, ['--tfont' as string]: `${budget.font}px` }}>
          <div className="cs-axisrow"><div className="cs-corner" />
            <div className="cs-axis" style={{ width: laneW }}>{ticks}
              {futIn.map((f, i) => <a key={`f${i}`} className={`cs-future${f.stopped ? ' cl-stopped' : ''}`} href={f.href} target="_blank" rel="noopener" style={{ left: toPx(f.at), ['--c' as string]: f.color }} title={`${f.text} — ${fmtTime(f.at)}`}><i className="cl-diamond" /><span>{fmtTime(f.at, false)} {f.text.split(':')[0]}</span></a>)}
              {futLater.length ? <a className="cs-future-later" href={futLater[0]!.href} target="_blank" rel="noopener" title={futLater.map(f => `${f.text} — ${fmtTime(f.at)}`).join('\n')}>予定 {fmtTime(futLater[0]!.at, !sameDay(futLater[0]!.at, x.now))} {futLater[0]!.text.split(':')[0]} ›</a> : null}
              {nowIn ? <span className="cs-nowlabel" style={{ left: toPx(x.now) }}>今 {fmtTime(x.now, false)}</span> : null}
            </div>
          </div>
          {vlines}
          {nowIn ? <div className="cs-nowline" style={{ left: PLATE + toPx(x.now) }} aria-hidden="true" /> : null}
          {workerIds.map((id, i) => {
            const w = x.workers.find(v => v.id === id)
            const mine = sp.filter(s => s.worker === id)
            const lay = layoutTickets(mine, toPx, laneW, measure, rank, budget.maxTracks)
            const avail = w ? w.state === 'available' : true
            const lastContact = w?.at ? Date.parse(w.at) : null
            const offFrom = lastContact && lastContact > start ? lastContact : start
            const idle = !mine.length && avail && x.covered && x.covered.from <= start
            return (
              <div key={id} className="cs-row" data-worker={id} style={{ ['--tracks' as string]: lay.tracks }}>
                <div className="cs-plate" title={w?.label ?? id}>
                  <span className="cl-no">{String(i + 1).padStart(2, '0')}</span><span className="cs-pcname">{id}</span>
                  <span className={`cs-contact ${avail ? 'on' : 'off'}`}><i className={`cl-lamp ${avail ? 'on' : 'off'}`} />{avail ? '接続中' : '未接続'}</span>
                </div>
                <div className="cs-lane" style={{ width: laneW }} aria-label={`${id}: ${mine.length} 件の作業`}>
                  {!avail && offFrom < end ? <div className="cs-off" style={{ left: toPx(offFrom), width: toPx(Math.min(end, x.now)) - toPx(offFrom) }} title={`${id}: 接続なし${lastContact ? `（最終接続 ${fmtTime(lastContact)}）` : ''}`}><span>未接続{lastContact ? ` · ${fmtTime(lastContact)} から` : ''}</span></div> : null}
                  {x.gaps.filter(g => g.to > start && g.from < end).map((g, j) => <div key={`g${j}`} className="cs-gap" style={{ left: toPx(g.from), width: toPx(g.to) - toPx(g.from) }} title={`履歴を読めません: ${g.error}`}><span>履歴なし（読めません）</span></div>)}
                  {x.covered && x.covered.from > start ? <div className="cs-gap cs-gap-unread" style={{ left: 0, width: toPx(x.covered.from) }}><span>読込中</span></div> : null}
                  {x.attemptsDown && x.covered && x.covered.to < end ? <div className="cs-gap" style={{ left: toPx(x.covered.to), width: toPx(Math.min(end, x.now)) - toPx(x.covered.to) }} title={`最新の実行記録を読めません（最終取得 ${fmtTime(x.covered.to)}）`}><span>更新不可</span></div> : null}
                  {lay.ticks.map((s, j) => <i key={`t${j}`} className="cs-tick-mark" style={{ left: toPx(s.start), width: Math.max(2, toPx(s.end) - toPx(s.start)), ['--c' as string]: s.work.color }} aria-hidden="true" />)}
                  {lay.tickets.map(t => <TicketEl key={`${ticketKey(t.s)}`} t={t} x={x} isOpen={openSel?.worker === t.s.worker && openSel.key === ticketKey(t.s)}
                    toggle={open => go({ open: open ? { worker: t.s.worker, key: ticketKey(t.s) } : null })} />)}
                  {fut.filter(f => f.worker === id && f.at >= start && f.at <= end).map((f, j) => <a key={`m${j}`} className={`cs-future cs-future-row${f.stopped ? ' cl-stopped' : ''}`} href={f.href} target="_blank" rel="noopener" style={{ left: toPx(f.at), ['--c' as string]: f.color }} title={`${f.text} — ${fmtTime(f.at)}`}><i className="cl-diamond" /></a>)}
                  {idle ? <span className="cs-note">この時間の作業なし</span> : null}
                </div>
              </div>)
          })}
        </div>
      </div>
      <section className="cs-drill" aria-live="polite" aria-label="選んだ作業"><Drill x={x} st={st} close={() => go({ open: null })} /></section>
    </section>
  )
}

function TicketEl({ t, x, isOpen, toggle }: { t: Ticket; x: SimpleInput; isOpen: boolean; toggle: (open: boolean) => void }) {
  const s = t.s
  const time = `${fmtTime(s.start, !sameDay(s.start, x.now))}–${s.open ? '実行中' : fmtTime(s.end, false)}`
  const full = `${s.work.label} · ${s.worker} · ${time}${s.attempts.length > 1 ? `（${s.attempts.length} 回の試行）` : ''}${s.state === 'interrupted' ? ' · 中断' : ''}`
  const label = <span className="cs-label">{s.work.label}</span>
  const k = `ticket:${s.worker}|${ticketKey(s)}`
  return (
    <div className={`cs-ticket cs-at-${t.labelAt} cs-st-${s.state} cs-kind-${s.work.kind}${isOpen ? ' cs-open' : ''}`} style={{ left: t.x, ['--w' as string]: `${t.w}px`, ['--track' as string]: t.track, ['--c' as string]: s.work.color }}>
      <button type="button" className="cs-mark" data-focus-key={k} title={full} aria-label={full} aria-expanded={isOpen} onClick={() => toggle(!isOpen)}>
        <i className={`cl-lamp cl-${s.state}`} />{t.labelAt === 'in' ? label : null}
      </button>
      {t.labelAt !== 'in' ? label : null}
      {t.extra.length ? <button type="button" className="cs-more-btn" data-focus-key={`${k}:more`} title={`近くの他の作業 ${t.extra.length} 件を表示`} aria-label={`${s.work.label} の近くの他の作業 ${t.extra.length} 件を表示`} onClick={() => toggle(!isOpen)}>+{t.extra.length}</button> : null}
    </div>
  )
}

function Drill({ x, st, close }: { x: SimpleInput; st: SimpleState; close: () => void }) {
  if (!st.open) return null
  const { start, end } = scaleWindow(st.scale, x.now, st.anchor)
  const span = end - start
  const all0 = spans(x.all.filter(a => ['task', 'oneoff'].includes(kindOf(a, x.rel))), workOf(x), start, end, x.observed, span)
  const { laneW } = geom(x, st.scale)
  const toPx = (ms: number) => ((Math.max(start, Math.min(end, ms)) - start) / span) * laneW
  const budget = rowBudget(new Set([...x.workers.map(w => w.id), ...all0.map(s => s.worker)]).size)
  fontPx = budget.font
  const all = summarize(all0, toPx, measure)
  const lay = layoutTickets(all.filter(s => s.worker === st.open!.worker), toPx, laneW, measure, rankOf(x), budget.maxTracks)
  const t = lay.tickets.find(k => ticketKey(k.s) === st.open!.key)
  if (!t) return <div className="cs-drill-body"><p className="cl-note">選んだ作業はこの時間の表示にありません。</p></div>
  const flat = (xs: Span[]) => xs.flatMap(s => s.members ?? [s])
  const line = (s: Span, i: number) => <li key={i}>
    <i className="cl-swatch" style={{ ['--c' as string]: s.work.color }} /><strong>{s.work.label}</strong>{` · ${s.worker} · ${fmtTime(s.start)}–${s.open ? '実行中' : fmtTime(s.end, false)}（${fmtDuration((s.open ? x.observed : s.end) - s.start)}${s.attempts.length > 1 ? `、${s.attempts.length} 回の試行` : ''}${s.state === 'interrupted' ? '、中断' : ''}） `}
    <a href={s.work.href} target="_blank" rel="noopener">{s.work.key}</a></li>
  return (
    <div className="cs-drill-body">
      <button type="button" className="cs-close" aria-label="閉じる" onClick={close}>×</button>
      {t.s.members ? <h3>{t.s.work.label} の内訳</h3> : null}
      <ul>{(t.s.members ?? [t.s]).map(line)}</ul>
      {t.extra.length ? <><h3>近くの他の作業（{flat(t.extra).length}）</h3><ul>{flat(t.extra).sort((a, b) => a.start - b.start).map(line)}</ul></> : null}
    </div>
  )
}
