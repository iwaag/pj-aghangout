// The Detail diagram in React (design B, "station timetable"; big_long_task p7; refactor_aghangout p2): a
// seven-day operation diagram of the workers that ran attempts, the queue, and the selected attempt's detail.
// The seven-day window is the feeds' (`viewStart`, moved by its buttons); the selected attempt lives in the
// dashboard and survives every feed arrival; the scroll container is one element for the page's life. A
// history read that failed or has not arrived is drawn over the interval it affects.
import { useLayoutEffect, useRef } from 'react'
import {
  addDays, attemptLabel, barState, DAY, fmtDuration, fmtTime, futures, isMain, kindOf,
  KIND_COLOR, orderTasks, pct, place, queuedWords, relations, runKey, SPAN_DAYS, taskColors, WEEKDAY, wfeRunUrl,
  type Attempt, type Drawn, type Relation,
} from '../../clusterModel.ts'
import type { DashboardFeeds } from './feeds.ts'

const KANJI = ['壱', '弐', '参', '四', '伍', '六', '七', '八']

export function DetailTimeline({ f, selected, select, historyNote }: { f: DashboardFeeds; selected: string[] | null; select: (ids: string[] | null) => void; historyNote: React.ReactNode }) {
  const body = useRef<HTMLDivElement>(null)
  const focusKey = useRef<string | null>(null)
  const now = Date.now()
  const observed = f.observed ?? now
  const tasks = f.overview ? orderTasks(f.overview.tasks) : []
  const colors = taskColors(tasks)
  const rel = relations(tasks, f.delegations, colors)
  const all = f.allAttempts()
  const start = f.viewStart, span = SPAN_DAYS * DAY, end = start + span
  const today = new Date(now).toDateString()
  useLayoutEffect(() => {
    if (focusKey.current && (document.activeElement === document.body || !document.activeElement)) body.current?.closest('.cl-timeline')?.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(focusKey.current)}"]`)?.focus({ preventScroll: true })
  })
  const onFocus = (e: React.FocusEvent) => { focusKey.current = (e.target as HTMLElement).dataset.focusKey ?? null }
  const move = (days: number) => { select(null); f.moveDetail(days) }

  const fut = futures(tasks, f.queued, colors, rel, f.plans)
  const futureEl = (x: { at: number; text: string; href: string; color: string; stopped?: boolean }, i: number) => <a key={i} className={`cl-future${x.stopped ? ' cl-stopped' : ''}`}
    href={x.href} target="_blank" rel="noopener" style={{ left: `${pct(x.at, start, span)}%`, ['--c' as string]: x.color }} title={`${x.text} — ${fmtTime(x.at)}`} aria-label={`${x.text}, ${fmtTime(x.at)}`}>
    <i className="cl-diamond" /><span className="cl-future-label">{fmtTime(x.at, false)} {x.text.split(':')[0]}</span></a>
  const inView = (x: { at: number }) => x.at >= start && x.at < end
  const unassigned = fut.filter(x => !x.worker)
  const later = unassigned.filter(x => x.at >= end).length, earlier = unassigned.filter(x => x.at < start).length
  const overlays = () => <>
    {f.gaps.filter(g => g.to > start && g.from < end).map((g, i) => <div key={`g${i}`} className="cl-gap" style={{ left: `${pct(g.from, start, span)}%`, width: `${pct(g.to, start, span) - pct(g.from, start, span)}%` }} title={`History unavailable: ${g.error}`}><span>history unavailable</span></div>)}
    {f.feeds.attempts.ok === false && f.observed && now > start && f.observed < end ? <div className="cl-gap" style={{ left: `${pct(f.observed, start, span)}%`, width: `${pct(now, start, span) - pct(f.observed, start, span)}%` }} title={`Live attempts unavailable since ${fmtTime(f.observed)}`}><span>live feed unavailable</span></div> : null}
    {f.covered && f.covered.from > start ? <div className="cl-gap cl-gap-unread" style={{ left: 0, width: `${pct(f.covered.from, start, span)}%` }}><span>not read yet</span></div> : null}
  </>

  const bar = (d: Drawn, track: number) => {
    const ids = d.items.map(i => i.a.id)
    const sel = !!selected && selected.length === ids.length && selected.every((x, i) => x === ids[i])
    const toggle = () => select(sel ? null : ids)
    if (d.items.length > 1) {
      const first = d.items[0]!.a, last = d.items[d.items.length - 1]!.a
      const sts = new Set(d.items.map(i => barState(i.a)))
      const st = sts.has('running') ? 'running' : sts.has('interrupted') ? 'interrupted' : sts.has('unknown') ? 'unknown' : 'completed'
      const kinds = new Set(d.items.map(i => kindOf(i.a, rel)))
      const r = d.items.map(i => rel.get(runKey(i.a.workspace, i.a.workflow, i.a.run))).find(Boolean)
      const color = r?.color ?? KIND_COLOR[[...kinds][0] as Exclude<ReturnType<typeof kindOf>, 'task'>] ?? KIND_COLOR.oneoff
      const full = `${d.items.length} short attempts on ${first.worker}, ${fmtTime(first.began)} – ${last.ended ? fmtTime(last.ended) : 'now'} (${[...kinds].join(', ')}); ${d.items.filter(i => barState(i.a) === 'interrupted').length} interrupted. Select to list them.`
      return <button key={ids.join(',')} type="button" className={`cl-bar cl-${st} cl-form-group cl-kind-${kinds.size === 1 ? [...kinds][0] : 'mixed'}${sel ? ' cl-sel' : ''}`}
        style={{ left: `${d.left}%`, width: `max(${d.width}%, 24px)`, ['--track' as string]: track, ['--c' as string]: color }} title={full} aria-label={full} aria-pressed={sel}
        data-attempt={ids.join(',')} data-focus-key={`a:${ids.join(',')}`} data-state={st} onClick={toggle}><span className="cl-count">×{d.items.length}</span></button>
    }
    const p = d.items[0]!
    const a = p.a
    const r = rel.get(runKey(a.workspace, a.workflow, a.run))
    const kind = kindOf(a, rel)
    const color = r?.color ?? KIND_COLOR[kind as Exclude<typeof kind, 'task'>] ?? KIND_COLOR.oneoff
    const st = barState(a)
    const label = attemptLabel(a, rel)
    const full = `${label}; ${a.worker}; ${st}; ${fmtTime(a.began)} – ${a.ended ? fmtTime(a.ended) : 'now'}${p.clipL || p.clipR ? ' (continues beyond the view)' : ''}`
    return <button key={a.id} type="button" className={`cl-bar cl-${st} cl-form-${p.form} cl-kind-${kind}${p.clipL ? ' cl-clip-l' : ''}${p.clipR ? ' cl-clip-r' : ''}${sel ? ' cl-sel' : ''}`}
      style={p.form === 'marker' ? { left: `${p.left}%`, ['--track' as string]: track, ['--c' as string]: color } : { left: `${p.left}%`, width: `${p.width}%`, ['--track' as string]: track, ['--c' as string]: color }}
      title={full} aria-label={full} aria-pressed={sel} data-attempt={a.id} data-focus-key={`a:${a.id}`} data-state={st} onClick={toggle}>
      {p.form === 'bar' ? <><span className="cl-main">{st === 'completed' ? <span className="cl-check" aria-hidden="true">✓</span> : null}<span className="cl-label">{label}</span></span>
        {p.width >= 14 ? <span className="cl-stub"><i className="cl-lamp" /><span className="cl-word">{st === 'running' ? 'Running' : st === 'interrupted' ? '中断' : st === 'unknown' ? '?' : '済'}</span></span> : null}</> : null}
    </button>
  }

  const workerIds = [...new Set([...f.workers.map(w => w.id), ...all.map(a => a.worker)])]
  const xs = (selected ?? []).map(id => f.attempts.get(id)?.a).filter((x): x is Attempt => !!x)
  return (
    <section className="cl-timeline" aria-labelledby="cl-h-tl" onFocus={onFocus}>
      <div className="cl-tl-top">
        <div className="cl-tl-head"><h2 id="cl-h-tl">Cluster Timeline</h2>
          <div className="cl-nav" role="group" aria-label="Move the seven-day view">
            <button type="button" data-focus-key="m-7" onClick={() => move(-SPAN_DAYS)}>« 7 d</button>
            <button type="button" data-focus-key="m-1" onClick={() => move(-1)}>‹ 1 d</button>
            <button type="button" data-focus-key="now" onClick={() => { select(null); f.detailNow() }}>Now</button>
            <button type="button" data-focus-key="m+1" onClick={() => move(1)}>1 d ›</button>
            <button type="button" data-focus-key="m+7" onClick={() => move(SPAN_DAYS)}>7 d »</button>
            <span className="cl-range">{fmtTime(start)} – {fmtTime(end - 60_000)}</span>
          </div>
        </div>
        {historyNote}
        <ul className="cl-legend" aria-label="Legend">
          <li className="cl-running"><i className="cl-lamp" />実行中 running (to the observation time)</li>
          <li className="cl-completed"><i className="cl-lamp" />済 completed</li>
          <li className="cl-interrupted"><i className="cl-lamp" />中断 interrupted</li>
          <li className="cl-unknownst"><i className="cl-lamp" />ended, outcome unknown</li>
          <li><i className="cl-diamond" />scheduled (trigger, reconsideration)</li>
          {tasks.filter(isMain).map(t => <li key={t.id}><i className="cl-swatch" style={{ ['--c' as string]: colors.get(t.id) }} />{t.id.replace(/-cycles$/, '')}</li>)}
          <li><i className="cl-swatch" style={{ ['--c' as string]: KIND_COLOR.oneoff }} />other runs (no task recorded)</li>
          <li><i className="cl-swatch" style={{ ['--c' as string]: KIND_COLOR.coordination }} />warden coordination turns</li>
          <li><i className="cl-swatch" style={{ ['--c' as string]: KIND_COLOR.conversation }} />conversations</li>
        </ul>
        <section className="cl-queue" aria-labelledby="cl-h-queue">
          <h3 id="cl-h-queue">待機列 — queued or deferred now</h3>
          {!f.covered ? <p className="cl-unknown">{f.feeds.attempts.ok === false ? `Unavailable: ${f.feeds.attempts.error}` : 'Reading…'}</p>
            : f.queued.length ? <ul>{f.queued.map(j => { const r = rel.get(runKey(j.workspace, j.workflow, j.run)); return <li key={`${j.workspace}/${j.workflow}/${j.run}/${j.created}`} style={{ ['--c' as string]: r?.color ?? KIND_COLOR.oneoff }}><i className="cl-lamp cl-queued-lamp" />
              <a href={wfeRunUrl(j.workspace, j.workflow, j.run)} target="_blank" rel="noopener">{j.workspace}/{j.workflow}/{j.run}</a>{r ? ` (${r.title} c${r.cycle})` : ' (no task recorded)'}{` — ${queuedWords(j)}; queued ${fmtTime(j.created)}${j.worker ? `, node ${j.worker}` : ''}`}</li> })}</ul>
              : <p className="cl-note">Nothing is queued (observed {fmtTime(f.observed)}).</p>}
        </section>
      </div>
      <div className="cl-tl-body" ref={body}>
        <ul className="cl-rail" aria-hidden="true">{[['running', '実行中'], ['queued', '待機中'], ['completed', '済'], ['interrupted', '中断']].map(([s, ja]) => <li key={s} className={`cl-${s}`}><i className="cl-lamp" /><span className="cl-tate">{ja}</span></li>)}</ul>
        <div className="cl-grid">
          <div className="cl-days" aria-hidden="true">{Array.from({ length: SPAN_DAYS }, (_, i) => {
            const d = new Date(addDays(start, i))
            const isToday = d.toDateString() === today
            return <div key={i} className={`cl-day${isToday ? ' cl-day-today' : ''}`} style={{ left: `${(i / SPAN_DAYS) * 100}%`, width: `${100 / SPAN_DAYS}%` }}>
              {isToday ? <span className="cl-today">Today</span> : null}<span className="cl-date">{d.getMonth() + 1}/{d.getDate()} ({WEEKDAY[d.getDay()]})</span></div>
          })}</div>
          <div className="cl-tracks">
            {now >= start && now < end ? <div className="cl-todayline" style={{ left: `calc(132px + (100% - 132px) * ${pct(observed, start, span) / 100})` }} title={`Observation time ${fmtTime(observed)}`} aria-hidden="true" /> : null}
            <div className="cl-track cl-sched">
              <div className="cl-plate"><span className="cl-no">予</span><span className="cl-pcname">Scheduled</span><span className="seal" aria-hidden="true">定</span></div>
              <div className="cl-lane" aria-label="Scheduled events with no worker">{unassigned.filter(inView).map(futureEl)}
                {earlier ? <span className="cl-off cl-off-l">‹ {earlier} earlier</span> : null}
                {later ? <span className="cl-off cl-off-r">{later} later ›</span> : null}
                {!unassigned.length ? <span className="cl-lane-note">No timed trigger or reconsideration is recorded.</span> : null}</div>
            </div>
            {workerIds.map((id, i) => {
              const w = f.workers.find(x => x.id === id)
              const mine = all.filter(a => a.worker === id)
              const order = [...tasks.map(t => t.id), 'oneoff', 'conversation', 'coordination']
              const catOf = (a: Attempt) => rel.get(runKey(a.workspace, a.workflow, a.run))?.task ?? kindOf(a, rel)
              const cats = [...new Set(mine.map(catOf))].sort((x, y) => order.indexOf(x) - order.indexOf(y))
              let tracks = 0, count = 0
              const bars: React.ReactNode[] = []
              for (const cat of cats) {
                const pl = place(mine.filter(a => catOf(a) === cat), start, span, observed)
                if (!pl.count) continue
                bars.push(...pl.drawn.map(d => bar(d, tracks + d.track)))
                tracks += pl.tracks; count += pl.count
              }
              tracks = Math.max(1, tracks)
              const covered = f.covered && f.covered.from <= start
              const avail = w ? w.state === 'available' : false
              return <div key={id} className="cl-track" data-worker={id}>
                <div className="cl-plate" title={w?.label ?? id}><span className="cl-no">{String(i + 1).padStart(2, '0')}</span><span className="cl-pcname">{id}</span><span className="seal" aria-hidden="true">{KANJI[i % KANJI.length]}</span>
                  <span className={`cl-wstate ${avail ? 'on' : 'off'}`}><i className="cl-lamp" />{w ? (avail ? 'contact' : `no contact${w.at ? ` since ${fmtTime(w.at)}` : ''}`) : 'not configured'}</span></div>
                <div className="cl-lane" style={{ ['--tracks' as string]: tracks }} aria-label={`${id}: ${count} attempts in view`}>
                  {bars}{fut.filter(x => x.worker === id && inView(x)).map(futureEl)}{overlays()}
                  {!bars.length ? <span className="cl-lane-note">{covered ? 'No recorded attempt in this view.' : f.feeds.history.ok === false ? 'History unavailable for part of this view.' : 'Reading…'}</span> : null}
                </div>
              </div>
            })}
          </div>
        </div>
      </div>
      <section className="cl-detail" aria-live="polite" aria-label="Selected attempt">
        {!xs.length ? <p className="cl-note">Select a bar or marker for its actual times, worker, task and the decision that placed it.</p>
          : xs.length === 1 ? <AttemptDetail x={xs[0]!} rel={rel} observed={observed} />
            : <div className="cl-detail-body"><h3>{xs.length} short attempts drawn as one marker</h3>
              <ol className="cl-group-list">{xs.map(x => <li key={x.id}><button type="button" className="cl-linkbtn" onClick={() => select([x.id])}>{attemptLabel(x, rel)}</button>
                {` — ${fmtTime(x.began)} – ${x.ended ? fmtTime(x.ended, false) : 'now'} (${fmtDuration((x.ended ? Date.parse(x.ended) : observed) - Date.parse(x.began))}), ${barState(x)}`}</li>)}</ol></div>}
      </section>
    </section>
  )
}

function AttemptDetail({ x, rel, observed }: { x: Attempt; rel: Map<string, Relation>; observed: number }) {
  const r = rel.get(runKey(x.workspace, x.workflow, x.run))
  const e = x.ended ? Date.parse(x.ended) : observed
  return (
    <div className="cl-detail-body">
      <h3>{attemptLabel(x, rel)}</h3>
      <dl>
        <dt>Run</dt><dd><a className="cl-run-link" href={wfeRunUrl(x.workspace, x.workflow, x.run)} target="_blank" rel="noopener">{x.workspace}/{x.workflow}/{x.run}</a></dd>
        <dt>Task</dt><dd>{r ? `${r.task}, cycle ${r.cycle}, ${r.role === 'planning' ? 'ponderer’s cycle run' : `delegated work “${r.action}”`}` : 'none recorded (no cycle or delegation names this run)'}</dd>
        <dt>Worker</dt><dd>{x.worker}{x.lane !== 'default' ? ` (lane ${x.lane})` : ''}</dd>
        <dt>Time</dt><dd>{fmtTime(x.began)} – {x.ended ? fmtTime(x.ended) : `still running at ${fmtTime(observed)}`} ({fmtDuration(e - Date.parse(x.began))})</dd>
        <dt>State</dt><dd>{x.state}{x.outcome ? `, ${x.outcome}` : ''}{x.stopRequested ? `, stop requested ${fmtTime(x.stopRequested)}` : ''}</dd>
        <dt>Placed by</dt><dd>{x.decision ? `decision ${x.decision.id} (${x.decision.by ?? '?'}, ${fmtTime(x.decision.at)}): ${x.decision.reason ?? 'no reason recorded'}` : 'no coordination decision recorded (admitted by its lane or before coordination)'}</dd>
        <dt>Attempt</dt><dd><code>{x.id}</code></dd>
      </dl>
    </div>
  )
}
