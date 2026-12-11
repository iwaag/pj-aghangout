// The owner's tasks as cards, keyed by task id (design.md *The dashboard*). Simple groups them by what
// to look at first; Detail adds the cycle history and the account of who acts next. Both carry the same
// controls — the run/stop switch, the execution profiles and the instruction editor — whose drafts and
// pending sends are the task's (drafts.ts), so switching mode or a feed arriving changes none of them.
import { useState } from 'react'
import {
  account, currentWork, firstUrl, fmtDuration, fmtTime, headline, inFlightProfiles, latestResult, lookedLine, pendingLine, profilesWords, runSwitch, settled, simpleState, taskName,
  type Attempt, type RecurringTask, type SimpleState, type Tone,
} from '../../clusterModel.ts'
import { Feedback } from '../../ui/ui.tsx'
import { edits, patch, profileDraft, sendProfiles, sendWords, setRun, useEdits } from './drafts.ts'
import type { DashboardFeeds } from './feeds.ts'

const NOTE_MS = 15 * 60_000

// ---- shared controls ----------------------------------------------------------------------------

export function RunSwitch({ f, t }: { f: DashboardFeeds; t: RecurringTask }) {
  const e = useEdits(t.id)
  const r = runSwitch(t)
  if (!r.settable) return null
  return (
    <button type="button" role="switch" className="cl-switch" aria-checked={r.on} aria-busy={e.flagBusy} disabled={e.flagBusy || !f.signaller}
      title={r.title} aria-label={`${taskName(t)} の実行フラグ: ${r.on ? '実行' : '停止'}。${r.title}`} data-task={t.id} onClick={() => void setRun(f, t, !r.on)}>
      <span className="cl-switch-track" aria-hidden="true"><i className="cl-switch-knob" /></span>
      <span className="cl-switch-word">{e.flagBusy ? '…' : r.on ? '実行' : '停止'}</span>
    </button>
  )
}
export function RunNotes({ t }: { t: RecurringTask }) {
  const e = useEdits(t.id)
  const r = runSwitch(t)
  if (!r.settable) return null
  const n = e.flagNote && Date.now() - e.flagNote.at < NOTE_MS ? e.flagNote : null
  return <>
    {!r.on && r.finish ? <p className="cl-run-note cl-run-finish">実行にすると ponderer の提案どおり終了します: {r.finish}</p> : null}
    {n ? <p className={`cl-run-note${n.bad ? ' cl-run-bad' : ''}`} role="status" title={n.detail}>{n.text}</p> : null}
  </>
}

// The instruction editor (このタスクへの要望): a stable textarea whose text is the task's draft.
export function InstructionEditor({ f, t }: { f: DashboardFeeds; t: RecurringTask }) {
  const e = useEdits(t.id)
  const ended = t.state === 'ended'
  const list = f.wordsOf.get(t.id) ?? t.words ?? []
  if (ended && !list.length) return null
  const note = e.wordsNote && Date.now() - e.wordsNote.at < NOTE_MS ? e.wordsNote : null
  const open = e.wordsOpen || e.wordsBusy || (!ended && !!e.words)
  return (
    <details className="cl-words" data-words-for={t.id} open={open} onToggle={ev => { const o = (ev.currentTarget as HTMLDetailsElement).open; if (o !== edits(t.id).wordsOpen) patch(t.id, { wordsOpen: o }) }}>
      <summary>{ended ? `これまでの要望 (${list.length})` : `このタスクへの要望${list.length ? ` (${list.length})` : ''}`}</summary>
      {!ended ? <>
        <p className="cl-run-note">実行中のサイクルは変わりません。次のサイクルの依頼に入ります。</p>
        <textarea rows={3} maxLength={4000} placeholder="例: 次のサイクルでは◯◯を優先してください" aria-label={`${taskName(t)} への要望`} data-words-task={t.id}
          value={e.words} onChange={ev => patch(t.id, { words: ev.target.value })} />
        <div className="cl-words-row">
          <button type="button" className="ag-btn ag-btn-primary ag-btn-small cl-words-send" aria-busy={e.wordsBusy} disabled={e.wordsBusy || !e.words.trim() || !f.signaller} onClick={() => void sendWords(f, t)}>{e.wordsBusy ? '送信中…' : '送る'}</button>
          {e.wordsBusy ? <Feedback phase="pending">送信中…</Feedback>
            : note ? <Feedback phase={note.bad ? 'bad' : 'ok'} retry={note.bad && !note.refused && e.words.trim() ? () => void sendWords(f, t) : undefined}>{note.text}</Feedback> : null}
        </div>
      </> : <p className="cl-run-note">終了したタスクには要望を送れません。</p>}
      {list.length ? <ul className="cl-words-list">{[...list].reverse().map((w, i) => (
        <li key={w.receipt ?? w.id ?? i} data-applied={w.applied_from == null ? 'no' : 'yes'} title={[w.source, w.by].filter(Boolean).join(' · ')}>
          <time dateTime={w.given ?? ''}>{w.given ? fmtTime(Date.parse(w.given)) : ''}</time>{' '}
          <span className="cl-words-state">{w.applied_from == null ? '反映待ち' : `サイクル ${w.applied_from} に反映`}</span><span className="cl-words-text">{w.words}</span>
        </li>))}</ul> : null}
    </details>
  )
}

export function ProfilesEditor({ f, t }: { f: DashboardFeeds; t: RecurringTask }) {
  const e = useEdits(t.id)
  const [add, setAdd] = useState('')
  const ended = t.state === 'ended'
  const cur = f.profilesOf(t)
  const fl = inFlightProfiles({ ...t, profiles: cur })
  const d = profileDraft(f, t)
  const names = [...new Set([...f.workers.flatMap(w => w.profiles ?? []), ...(cur?.support ? [cur.support] : []), ...Object.values(cur?.projects ?? {})])].sort()
  const set = (next: typeof d) => patch(t.id, { prof: next })
  const note = e.profNote && Date.now() - e.profNote.at < NOTE_MS ? e.profNote : null
  const field = (label: string, value: string, onValue: (v: string) => void) => (
    <label className="cl-prof-row" key={label}><span>{label}</span>
      <input type="text" list={`cl-pl-${t.id}`} value={value} placeholder="ワークフローの既定" aria-label={`${taskName(t)} ${label} のプロファイル`} data-prof-key={`${t.id}|${label}`} onChange={ev => onValue(ev.target.value.trim())} />
    </label>)
  return (
    <details className="cl-prof" data-prof-for={t.id} data-prof-default={cur ? undefined : '1'} open={e.profOpen || e.profBusy}
      onToggle={ev => { const o = (ev.currentTarget as HTMLDetailsElement).open; if (o !== edits(t.id).profOpen) patch(t.id, { profOpen: o }) }}>
      <summary>実行プロファイル<span className="cl-prof-colon">: </span><span className="cl-prof-now">{profilesWords(cur)}</span></summary>
      {fl ? <p className="cl-run-note cl-prof-flight">実行中のサイクル {fl.n} は {fl.words} のままです（変更は次のサイクルから）。</p> : null}
      {e.profBusy ? <Feedback phase="pending">送信中…</Feedback> : note ? <Feedback phase={note.bad ? 'bad' : 'ok'} retry={note.bad && !note.refused ? () => void sendProfiles(f, t, false) : undefined}>{note.text}</Feedback> : null}
      {ended ? <p className="cl-run-note">終了したタスクのプロファイルは変えられません。</p> : <>
        <p className="cl-run-note">変更は次のサイクルから反映されます。実行中のサイクルは今のプロファイルのままです。</p>
        <datalist id={`cl-pl-${t.id}`}>{names.map(n => <option key={n} value={n} />)}</datalist>
        <div className="cl-prof-rows">
          {field('計画・指揮 (support)', d.support, v => set({ ...d, support: v }))}
          {d.projects.map(([k, val], i) => field(`${k} (実装)`, val, v => set({ ...d, projects: d.projects.map((p, j) => j === i ? [p[0], v] : p) })))}
        </div>
        <div className="cl-prof-row">
          <input type="text" placeholder="プロジェクト名を追加" aria-label="プロファイルを足すプロジェクト" value={add} onChange={ev => setAdd(ev.target.value)} />
          <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" onClick={() => { const k = add.trim(); if (k && !d.projects.some(p => p[0] === k)) { set({ ...d, projects: [...d.projects, [k, '']] }); setAdd('') } }}>追加</button>
        </div>
        <div className="cl-prof-row">
          <button type="button" className="ag-btn ag-btn-primary ag-btn-small cl-prof-save" aria-busy={e.profBusy} disabled={e.profBusy || !f.signaller} onClick={() => void sendProfiles(f, t, false)}>{e.profBusy ? '送信中…' : '設定する'}</button>
          <button type="button" className="ag-btn ag-btn-secondary ag-btn-small cl-prof-clear" disabled={e.profBusy || !f.signaller || !cur} onClick={() => void sendProfiles(f, t, true)}>既定に戻す</button>
        </div>
      </>}
    </details>
  )
}

function Looked({ t, cls }: { t: RecurringTask; cls: string }) {
  const l = lookedLine(t)
  return l ? <p className={`${cls}${l.none ? ' cl-looked-none' : ''}`}>{l.text}{l.ref ? <> <a href={l.ref} target="_blank" rel="noopener">記録</a></> : null}</p> : null
}

// ---- Simple ----------------------------------------------------------------------------------

const GROUPS: { id: string; title: string; tones: Tone[] }[] = [
  { id: 'now', title: '要対応・作業中・進行中', tones: ['attn', 'ask', 'recover', 'run', 'go'] },
  { id: 'next', title: '待機・次回予定', tones: ['queue', 'sched'] },
  { id: 'stopped', title: '停止中・判断待ち', tones: ['idle', 'ended'] },
]
const URGENCY: Tone[] = ['attn', 'ask', 'recover', 'run', 'go', 'queue', 'sched', 'idle', 'ended']

export function SimpleCards({ f, tasks, main, colors, all, now }: { f: DashboardFeeds; tasks: RecurringTask[]; main: RecurringTask[]; colors: Map<string, string>; all: Attempt[]; now: number }) {
  const [fold, setFold] = useState(false)
  if (!f.overview) return <section className="cs-list" aria-label="タスク"><p className="cl-empty" role="status">{f.feeds.signaller.ok === false ? `タスクを読めません: ${f.feeds.signaller.error}` : 'タスクを読んでいます…'}</p></section>
  // Within a group: the more urgent state first, then the nearer next run, then the title (stable between refreshes).
  const built = main.map(t => { const lv = f.taskLive(t, all, now); return { t, st: simpleState(t, lv.attention, lv.running, lv.queued, lv.obs, now) } })
    .sort((a, b) => URGENCY.indexOf(a.st.tone) - URGENCY.indexOf(b.st.tone) || (a.t.next?.at ? Date.parse(a.t.next.at) : Infinity) - (b.t.next?.at ? Date.parse(b.t.next.at) : Infinity) || taskName(a.t).localeCompare(taskName(b.t), 'ja'))
  const jump = (id: string) => {
    setFold(true)
    requestAnimationFrame(() => { const el = document.querySelector<HTMLElement>(`.cs-card[data-task="${CSS.escape(id)}"]`); el?.scrollIntoView({ block: 'center' }); el?.classList.add('cs-flash'); setTimeout(() => el?.classList.remove('cs-flash'), 1800) })
  }
  const more = tasks.length - main.length
  return (
    <div>
      <section className="cs-list" aria-label="タスク">
        {!main.length ? <p className="cl-empty">進行中の長期タスクはありません。</p> : null}
        <div className="cs-groups">
          {GROUPS.map(g => {
            const items = built.filter(b => g.tones.includes(b.st.tone))
            if (!items.length) return null
            const grid = <div className="cs-cards">{items.map(b => <SimpleCard key={b.t.id} f={f} t={b.t} st={b.st} color={colors.get(b.t.id)!} now={now} />)}</div>
            if (g.id === 'stopped' && items.length > 3) return (
              <details key={g.id} className="cs-fold" data-group={g.id} open={fold} onToggle={ev => setFold((ev.currentTarget as HTMLDetailsElement).open)}>
                <summary><span className="cs-gt">{g.title}</span><span className="cs-count">{items.length}</span>
                  <span className="cs-chips">{items.map(b => <span key={b.t.id} className="cs-chip" style={{ ['--c' as string]: colors.get(b.t.id) }} title={`${taskName(b.t)}（${b.st.word}）`} tabIndex={0} role="link"
                    onClick={ev => { ev.preventDefault(); jump(b.t.id) }} onKeyDown={ev => { if (ev.key === 'Enter') { ev.preventDefault(); jump(b.t.id) } }}>{taskName(b.t)}</span>)}</span>
                </summary>
                {grid}
              </details>)
            return <section key={g.id} className="cs-group" data-group={g.id}><h3 className="cs-ghead"><span className="cs-gt">{g.title}</span><span className="cs-count">{items.length}</span></h3>{grid}</section>
          })}
        </div>
      </section>
      {more > 0 ? <p className="cs-more">終了 {more} 件は Detail に</p> : null}
    </div>
  )
}

function SimpleCard({ f, t, st, color, now }: { f: DashboardFeeds; t: RecurringTask; st: SimpleState; color: string; now: number }) {
  const work = currentWork(t, now)
  const res = latestResult(t)
  const name = taskName(t)
  const looked = lookedLine(t)
  const pend = pendingLine(t)
  return (
    <article className="cs-card" style={{ ['--c' as string]: color }} data-task={t.id} data-tone={st.tone} aria-labelledby={`cs-t-${t.id}`}>
      <header className="cs-top">
        <h2 id={`cs-t-${t.id}`}><a href={t.url} target="_blank" rel="noopener" title={`${t.title} — タスクの詳細`}>{name}</a></h2>
        <div className={`cs-state cs-tone-${st.tone}`}><strong className="cs-word"><i className="cl-lamp" />{st.word}</strong></div>
        <RunSwitch f={f} t={t} />
      </header>
      <div className="cs-main">
        {st.reason || st.link || t.label ? <p className={`cs-why cs-tone-${st.tone}`}>
          {t.label ? <><span className="cl-tag" title={`ラベル: ${t.label}`}>{t.label}</span> </> : null}{st.reason ?? ''}
          {st.link ? <>{st.reason ? ' ' : ''}<a className="cs-act" href={st.link.href} target="_blank" rel="noopener">{st.link.text}</a></> : null}
        </p> : null}
        {t.open_cycle !== null ? <p className={`cs-work${work.known ? '' : ' cs-unknown'}`} title={work.text}>{work.text}</p> : null}
        <RunNotes t={t} />
        {res ? <p className="cs-result"><a href={res.href} target="_blank" rel="noopener" title={`cycle ${res.n} の成果: ${res.href}`}>{res.text} ›</a></p> : null}
        {looked && !looked.none ? <Looked t={t} cls="cl-looked cs-looked" /> : null}
        {pend ? <p className="cs-pending">{pend}</p> : null}
        <div className="cs-tools"><ProfilesEditor f={f} t={t} /><InstructionEditor f={f} t={t} /></div>
      </div>
    </article>
  )
}

// ---- Detail ----------------------------------------------------------------------------------

export function DetailCard({ f, t, color, all, now }: { f: DashboardFeeds; t: RecurringTask; color: string; all: Attempt[]; now: number }) {
  const { plan, running, queued, attention } = f.taskLive(t, all, now)
  const acc = account(t, plan, attention, running, queued)
  const prog = settled(t)
  const earlier = t.cycles.filter(c => c.state === 'ended' && c.outcome).length - prog.length
  const art = firstUrl(t.last_outcome?.artifact)
  const status = attention.length ? ['要確認', 'attn'] : t.state === 'ended' ? ['終了', 'ended'] : (t.state === 'paused' || t.state === 'idle') && t.open_cycle === null ? ['停止中', 'paused']
    : running.length ? ['作業中', 'run'] : t.open_cycle !== null ? ['待ち', 'wait'] : t.next?.kind === 'time' || t.next?.kind === 'free' ? ['次回予定', 'sched'] : ['判断待ち', 'wait']
  const pend = pendingLine(t)
  return (
    <article className="cl-card cl-task" style={{ ['--c' as string]: color }} data-task={t.id} data-status={status[1]} aria-labelledby={`cl-t-${t.id}`}>
      <header className="cl-task-head">
        <h3 id={`cl-t-${t.id}`}><a href={t.url} target="_blank" rel="noopener">{t.title}</a></h3>
        {t.label ? <span className="cl-tag" title={`ラベル: ${t.label}`}>{t.label}</span> : null}
        <span className={`cl-status cl-status-${status[1]}`}><i className="cl-lamp" />{status[0]}</span>
        <RunSwitch f={f} t={t} />
      </header>
      <RunNotes t={t} />
      <ProfilesEditor f={f} t={t} />
      <InstructionEditor f={f} t={t} />
      {pend ? <p className="cl-pending">{pend}</p> : null}
      <Looked t={t} cls="cl-looked" />
      <p className="cl-objective" title={t.objective ?? ''}>{t.objective ? t.objective : 'Objective: not recorded (manifest objective unavailable).'}</p>
      <section className="cl-prog" aria-label="What changed across cycles">
        <h4>これまで (settled cycles)</h4>
        {prog.length ? <ol>{prog.map(cy => <li key={cy.n} title={cy.outcome ?? ''}>
          <span className="cl-cy">c{cy.n}</span><time dateTime={cy.ended_at ?? ''}>{fmtTime(cy.ended_at)}</time>
          {cy.run_url ? <a className="cl-out" href={cy.run_url} target="_blank" rel="noopener">{headline(cy.outcome)}</a> : <span className="cl-out">{headline(cy.outcome)}</span>}
        </li>)}</ol> : <p className="cl-unknown">No settled cycle yet.</p>}
        {earlier > 0 ? <p className="cl-earlier">{earlier} earlier cycle{earlier > 1 ? 's' : ''} on <a href={t.url} target="_blank" rel="noopener">the task page</a></p> : null}
        <p className="cl-art">Latest artifact: {art ? <a href={art} target="_blank" rel="noopener">cycle {t.last_outcome?.n} — {art.replace(/^https?:\/\//, '').slice(0, 60)}</a> : <span className="cl-unknown">{t.last_outcome ? 'not recorded as a link' : 'none yet'}</span>}</p>
      </section>
      <dl className="cl-now">
        <dt>今</dt><dd>{acc.now}</dd>
        <dt>次の担い手</dt><dd>{acc.who}</dd>
        <dt>次の条件</dt><dd>{acc.next}</dd>
        <dt>あなたの対応</dt><dd><strong className={`cl-act cl-act-${acc.act}`}>{acc.act === 'yes' ? '必要' : acc.act === 'check' ? '要確認' : '不要'}</strong> — {acc.actWhy}</dd>
      </dl>
      {attention.map((a, i) => <div key={i} className="cl-attn" role="note">
        <strong>要確認</strong> {a.why}. <span>Blocked step: {a.blocked.length ? a.blocked.join(', ') : 'not recorded'}; last progress {fmtTime(a.lastProgress)}{a.lastProgress ? ` (${fmtDuration(now - Date.parse(a.lastProgress))} ago)` : ''}. </span>
        <a href={a.url} target="_blank" rel="noopener">{a.run}</a>
      </div>)}
      <p className="cl-links"><a href={t.url} target="_blank" rel="noopener">task page</a>
        {plan?.view ? <> · <a href={plan.view} target="_blank" rel="noopener">cycle {t.open_cycle} plan</a></> : null}
        {t.manifest?.ref ? <span className="cl-manifest"> · {t.manifest.ref}</span> : null}</p>
    </article>
  )
}
