// すべての会話 in React (argue p4 ex2, challenge p2, fix p2; refactor_aghangout p2): every conversation in
// lanes by where it stands, filtered by kind and state, paged with さらに表示, and closed several at once
// with a report per id. The list's place (kind, state, how many rows) is the address (`?list=…&state=…&n=…`,
// reading.ts); the lobby keeps the scroll. Reading the list starts nothing.
import { useEffect, useRef, useState } from 'react'
import { ApiError, type ConversationRow } from '../../api.ts'
import { characterOf } from '../../characters.ts'
import * as local from '../../local.ts'
import { actionWord, agoJa, closeReport, FILTER_WORDS, PAGE, statusWords, summaryOf, titleOf, VIEW_WORDS, type CloseReport, type CloseResult, type Filter, type ListState } from '../../reading.ts'
import * as nav from '../../shell/nav.ts'
import { href } from '../../shell/route.ts'
import { services, useStore } from '../../shell/services.ts'
import { seamOf, sealChar } from '../../ui.ts'
import { Feedback } from '../../ui/ui.tsx'
import { lobby, readList, version } from './feeds.ts'

type Lane = 'wait' | 'run' | 'idle' | 'done'
const LANES: { id: Lane; label: string }[] = [{ id: 'wait', label: 'あなたの番' }, { id: 'run', label: '進行中' }, { id: 'idle', label: '待機中' }, { id: 'done', label: '終了' }]
const nameOf = (workspace: string) => characterOf({ workspace }).name
function laneOf(d: ConversationRow): Lane {
  const tones = statusWords(d.status, nameOf).map(w => w.tone)
  if (tones.includes('you')) return 'wait'
  if (tones.some(t => t === 'other' || t === 'busy' || t === 'bad' || t === 'owed')) return 'run'
  return d.status.room === 'open' ? 'idle' : 'done'
}

export function ConversationList({ state, moved }: { state: ListState; moved: (s: ListState) => void }) {
  useStore(version)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [closing, setClosing] = useState(false)
  const [report, setReport] = useState<CloseReport | null>(null)
  const [loading, setLoading] = useState(false)
  const focusAfter = useRef<string | null>(null)
  const key = JSON.stringify(state)
  // The rows of the place shown; a place already read is shown at once while it reads again.
  useEffect(() => {
    setLoading(true)
    void readList(state).finally(() => {
      setLoading(false)
      if (focusAfter.current) { document.querySelector<HTMLElement>(`.discussions [data-control="${focusAfter.current}"]`)?.focus(); focusAfter.current = null }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const f = lobby.list
  const d = f.data
  // Rows of another place are shown while this one reads, without its paging.
  const current = f.state === key
  const go = (next: Partial<ListState>, control: string) => { focusAfter.current = control; moved({ ...state, ...next }) }

  const closeSelected = async () => {
    if (closing || !selected.size) return
    setClosing(true); setReport(null)
    const rows = d?.conversations ?? []
    const ids = rows.map(r => r.id).filter(id => selected.has(id)).concat([...selected].filter(id => !rows.some(r => r.id === id)))
    const results: CloseResult[] = []
    const left = new Set(selected)
    for (const id of ids) {
      const title = titleOf(rows.find(r => r.id === id) ?? { title: id, displayTitle: null })
      try {
        const r = await services.api.setOpen(id, false, 'aghangout: 一覧でまとめて終了')
        if (r.conversation?.state !== 'closed') throw new Error(`WFE の記録は ${r.conversation?.state ?? '不明'} のままです`)
        results.push({ id, title, ok: true, already: !!r.already, withdrawn: r.withdrawn?.length ?? 0, error: null })
        left.delete(id)
      } catch (e) { results.push({ id, title, ok: false, already: false, withdrawn: 0, error: e instanceof ApiError ? e.message : (e as Error).message }) }
    }
    setSelected(left); setReport(closeReport(results)); setClosing(false)
    await readList(state)
  }

  if (d?.disabled) return <section className="discussions"><p className="notice small">会話は WFE で設定されていません: {d.disabled}</p></section>
  const counts = d?.counts
  const total = (v: 'conversation' | 'check') => counts ? counts[v].open + counts[v].closed : null
  const inView = counts?.[state.view]
  const n = (x: Filter) => !inView ? null : x === 'all' ? inView.open + inView.closed : inView[x]
  const groups: Record<Lane, ConversationRow[]> = { wait: [], run: [], idle: [], done: [] }
  for (const r of d?.conversations ?? []) groups[laneOf(r)].push(r)
  const rest = d ? d.total - d.conversations.length : 0
  return (
    <section className="discussions" aria-labelledby="disc-heading" aria-busy={loading || !current}>
      <div className="disc-head">
        <h2 id="disc-heading">会話</h2>
        <button type="button" className="select-toggle" aria-pressed={selecting} data-control="select" title="会話を選んでまとめて終了します。終了しても作業は止まりません"
          onClick={() => { setSelecting(!selecting); if (selecting) { setSelected(new Set()); setReport(null) } }}>{selecting ? '選択をやめる' : '選んで終了'}</button>
      </div>
      <div className="disc-views" role="group" aria-label="一覧の種類">
        {(['conversation', 'check'] as const).map(v => <button key={v} type="button" className="view" aria-pressed={state.view === v} data-control={`view-${v}`}
          onClick={() => state.view !== v && go({ view: v, filter: 'all', n: PAGE }, `view-${v}`)}>{VIEW_WORDS[v]}{total(v) !== null ? <span className="count"> {total(v)}</span> : null}</button>)}
      </div>
      <div className="disc-filters" role="group" aria-label="状態で絞り込む">
        {(['all', 'open', 'closed'] as const).map(x => <button key={x} type="button" className="filter" aria-pressed={state.filter === x} data-control={`filter-${x}`}
          onClick={() => state.filter !== x && go({ filter: x, n: PAGE }, `filter-${x}`)}>{FILTER_WORDS[x]}{n(x) !== null ? <span className="count"> {n(x)}</span> : null}</button>)}
      </div>
      {state.view === 'check' ? <p className="disc-note">動作確認：システムの確認やフィクスチャのために開かれた会話です。普段の会話とは分けて表示しています。</p> : null}
      {selecting ? <div className="sel-bar" role="region" aria-label="まとめて終了">
        <p className="sel-count">{closing ? '終了を記録しています…' : `${selected.size}件を選択中`}</p>
        <div className="sel-actions">
          <button type="button" className="sel-close" disabled={!selected.size || closing} data-control="close-selected" onClick={() => void closeSelected()}>
            {report?.failed.length && [...selected].every(id => report.failed.includes(id)) ? '失敗した会話を再試行' : '選択した会話を終了'}</button>
          <span className="small">終了しても、始まっている作業は止まりません。未着手の依頼は取り下げられます。</span>
        </div>
        {report ? <ul className="sel-report" role="status">{report.lines.map((l, i) => <li key={i} className={`tone-${l.tone}`}>{l.text}</li>)}</ul> : null}
      </div> : null}
      {f.error ? <Feedback phase="stale" retry={() => void readList(state)}>WFE が応答しません（{f.error}）。{d ? '前回読んだ一覧を表示しています。' : '再試行します。'}</Feedback> : null}
      {!d ? (f.error ? null : <p className="empty">一覧を読み込んでいます…</p>)
        : !d.conversations.length ? <p className="empty">{state.view === 'check' ? 'この条件の動作確認はありません。' : state.filter === 'all' ? 'まだ会話はありません。上のPondererに話しかけるか、「＋ 新しい会話」から始めてください。' : 'この条件の会話はありません。'}</p>
          : <>
            <p className="visually-hidden" role="status">{d.total}件中 {d.conversations.length}件を表示</p>
            <div className="lanes">{LANES.filter(l => groups[l.id].length).map(l => (
              <section key={l.id} className={`lane lane-${l.id}`} data-lane={l.id} aria-label={l.label}>
                <div className="spine" aria-hidden="true">{l.label}<i>{groups[l.id].length}</i></div>
                <ol className="disc-list">{groups[l.id].map(r => <ListRow key={r.id} d={r} selecting={selecting} selected={selected.has(r.id)} closing={closing}
                  toggle={on => setSelected(s => { const x = new Set(s); if (on) x.add(r.id); else x.delete(r.id); return x })} />)}</ol>
              </section>))}</div>
            {rest > 0 && current ? <button type="button" className="more" data-control="more" disabled={loading} onClick={() => go({ n: state.n + PAGE }, 'more')}>さらに表示（残り{rest}件）</button> : null}
          </>}
    </section>
  )
}

function ListRow({ d, selecting, selected, closing, toggle }: { d: ConversationRow; selecting: boolean; selected: boolean; closing: boolean; toggle: (on: boolean) => void }) {
  const s = d.mode === 'direct' && !d.overview && d.last ? { label: null, text: `${d.last.role === 'agent' ? `${nameOf(d.last.participant ?? d.last.author)}: ` : 'あなた: '}${d.last.text.split('\n')[0]!.slice(0, 120)}`, coverage: null } : summaryOf(d)
  const to = href({ conv: d.id })
  const words = statusWords(d.status, nameOf)
  const action = actionWord(d, local.seen(d.id))
  const shape = d.mode === 'direct' ? `${d.participants.map(nameOf).join('')}と1対1` : d.mode === 'facilitated' ? `${d.facilitation ? nameOf(d.facilitation.workspace) : '進行役'}が進行` : '複数のプロジェクト'
  const taking = d.participants.filter(p => p !== d.facilitation?.workspace)
  return (
    <li className={`disc-row${selecting ? ' selecting' : ''}${selected ? ' is-selected' : ''}`} data-conversation={d.id} data-mode={d.mode}
      style={{ ['--c' as string]: seamOf(d.participants[0] ?? ''), ['--c2' as string]: seamOf(d.participants[1] ?? d.participants[0] ?? '') }}>
      {selecting ? <label className="sel" title={d.state === 'closed' ? 'すでに終了しています' : '終了する会話に含める'}>
        <input className="sel-box" type="checkbox" checked={selected} disabled={closing} aria-label={`「${titleOf(d)}」を選ぶ`} onChange={e => toggle(e.target.checked)} /></label> : null}
      <a className="disc-link" href={to} onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); nav.go(to) }}>
        <h3 className="d-title">{titleOf(d)}</h3>
        <p className="d-summary">{s.label ? <span className={`d-label${s.label === '依頼文の抜粋' ? ' is-brief' : ''}`}>{s.label}</span> : null}<span className="d-text">{s.text}</span></p>
        {s.coverage ? <p className="d-coverage">{s.coverage}</p> : null}
        <p className="d-who">{d.participants.map(p => <i key={p} className="seal" aria-hidden="true" style={{ ['--c' as string]: seamOf(p) }}>{sealChar(p, nameOf(p))}</i>)}<span className="d-who-names">{d.participants.map(nameOf).join(' · ')}</span></p>
        <p className="d-status">{words.map((w, i) => <span key={i} className={`st-word tone-${w.tone}`}>{w.text}</span>)}</p>
        <p className="d-meta">
          <span className="d-shape">{shape}</span>
          {d.mode !== 'direct' && taking.length ? <span>{taking.map(nameOf).join('、')}</span> : null}
          <span>発言 {d.count}</span>
          <span><time dateTime={d.updated}>更新 {agoJa(d.updated)}</time></span>
          <span className="d-action" aria-hidden="true">{action} →</span>
        </p>
        <span className="stub" aria-hidden="true"><time dateTime={d.updated} className={Date.now() - Date.parse(d.updated) > 86400000 ? 'late' : ''}>{agoJa(d.updated)}</time><b>{words.find(w => w.tone === 'you')?.text ?? words[0]!.text}</b><span className="no">№{String(d.count).padStart(4, '0')}</span></span>
        <span className="visually-hidden">（{action}）</span>
      </a>
    </li>
  )
}
