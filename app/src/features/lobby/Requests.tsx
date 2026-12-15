// あなたの対応待ち in React (situation_aware_workflow p2; refactor_aghangout p2): every request waiting for
// the person, across projects, read from WFE's `GET api/person/requests`. Rows are keyed by request id and
// grouped by the source they come from; a source WFE could not read is said in its own group. Derivation
// is requests.ts (`rowOf`, `headOf`).
//
// The action follows the owner's contract:
// - a review opens the exact round (and starts it when not started), as in the room (ReviewAction);
// - a question asked in an open room is a room reply naming the source message, by the room's own
//   delivery (the stored outbox and token); a run-only question is answered by the run's route with a
//   receipt and the open-question guard (`ifOpen`);
// - a decision opens the signaller task's page.
// Before an answer is sent the list is read again; a request resolved elsewhere says what happened and
// keeps the typed words for copying or editing.
import { useEffect, useRef, useState } from 'react'
import { ApiError, newToken, type PersonRequest } from '../../api.ts'
import * as local from '../../local.ts'
import { headOf, kindJa, ORIGIN_STATE_JA, rowOf, sourceJa, type Row } from '../../requests.ts'
import { services, Store, useStore } from '../../shell/services.ts'
import { Feedback } from '../../ui/ui.tsx'
import { deliver, put } from '../room/outbox.ts'
import { ReviewAction } from '../room/ReviewAction.tsx'
import { lobby, readRequests, version } from './feeds.ts'

const KNOWN = new Set(['wfe-review', 'wfe-question', 'wfe-handoff', 'conversation', 'signaller', 'manual', 'service', 'peer'])
// ensure_notification p3: `scopes` names the reader scopes whose failure is said in the group (default: its id)
const GROUPS: { id: string; title: string; of: (r: PersonRequest) => boolean; scopes?: (k: string) => boolean }[] = [
  { id: 'workers', title: 'ワーカーのログイン', of: r => r.scope === 'workers' },
  { id: 'runs', title: 'WFEのrun', of: r => (r.source === 'wfe-review' || r.source === 'wfe-question' || r.source === 'wfe-handoff') && r.scope !== 'workers' },
  { id: 'conversations', title: '会話', of: r => r.source === 'conversation' },
  { id: 'signaller', title: '長期タスク（signaller）', of: r => r.source === 'signaller' },
  { id: 'manual', title: '手動で登録された依頼', of: r => r.source === 'manual' },
  { id: 'service', title: 'サービス（ギルド・expo・バックアップなど）', of: r => r.source === 'service', scopes: k => k.startsWith('service.') },
  // ensure_notification p4: other installations' requests (WFE's combined view), acted on at their source
  { id: 'remote', title: '別の環境', of: r => r.source === 'peer' || !!r.remote },
  // ensure_notification p1: a source this page does not know yet is still listed (same IDs as the badge)
  { id: 'other', title: 'その他', of: r => !KNOWN.has(r.source) },
]
type Said = { phase: 'pending' | 'ok' | 'bad'; text: string; at: number; retry?: boolean }
// What happened to a request the person acted on, kept after its row is gone (two minutes, or until dismissed).
type Gone = { label: string; text: string; bad: boolean; at: number; words: string | null }
const said = new Store<Record<string, Said>>({})
const gone = new Store<Record<string, Gone>>({})
const setIn = <T,>(s: Store<Record<string, T>>, k: string, v: T | null) => { const { [k]: _, ...rest } = s.get(); s.set(v ? { ...rest, [k]: v } : rest) }
// ensure_notification p4: a link from another installation's list focuses one request here (`?view=requests&focus=<id>&opening=<n>`)
const focusOf = (() => { try { const q = new URLSearchParams(location.search); const id = q.get('focus'); return id ? { id, opening: q.get('opening') } : null } catch { return null } })()
let lastFocusRead = 0

export function Requests({ person }: { person: string | null }) {
  useStore(version)
  const g = useStore(gone)
  const f = lobby.requests
  const v = f.data
  const head = headOf(v, f.error)
  const listed = new Set(v?.items.map(i => i.id) ?? [])
  const goneNow = Object.entries(g).filter(([id, x]) => !listed.has(id) && (x.words || Date.now() - x.at < 120_000))
  const now = Date.now()
  // Back from acting on another page (a review page, a service, another installation): a fresh list
  useEffect(() => {
    const onFocus = () => { if (Date.now() - lastFocusRead > 5_000) { lastFocusRead = Date.now(); void readRequests(0) } }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [])
  const focused = focusOf && v ? v.items.find(i => i.id === focusOf.id) ?? null : null
  useEffect(() => { if (focused) document.querySelector(`[data-request="${CSS.escape(focused.id)}"]`)?.scrollIntoView({ block: 'center' }) }, [focused?.id])
  const focusNote = !focusOf || !v ? null
    : !focused ? (v.complete ? `リンク先の依頼（${focusOf.id}）は、この環境ではもう待っていません（対応済み・取り下げ・差し替え）。` : `リンク先の依頼（${focusOf.id}）は一覧にありません。一覧が不完全なため、まだ確かめられません。`)
    : focusOf.opening && focused.opened && String(focused.opened.seq) !== focusOf.opening ? `リンク先の依頼は差し替えられています（開始 ${focusOf.opening} → ${focused.opened.seq}）。いまの内容を確かめてから対応してください。` : null
  const originProblems = Object.values(v?.origins ?? {}).filter(o => o.state !== 'ok' || o.stale || (o.health && !o.health.complete))
  return (
    <section className="requests" aria-labelledby="requests-heading">
      <div className="rq-head">
        <h2 id="requests-heading">あなたの対応待ち</h2>
        {v ? <span className="rq-count" data-count={head.count}>{head.count}件</span> : null}
      </div>
      {f.error ? <Feedback phase="stale" retry={() => void readRequests(0)}>{v ? `最新の読み込みに失敗しました（${f.error}）。前回の一覧を表示しています。` : `読み込めませんでした（${f.error}）。再試行します。`}</Feedback> : null}
      {!v ? (f.error ? null : <p className="empty">読み込んでいます…</p>) : <>
        {goneNow.map(([id, x]) => <GoneNote key={id} id={id} x={x} />)}
        {focusNote ? <div className="rq-note" role="status" data-focus={focusOf?.id}><p>{focusNote}</p></div> : null}
        {v.faults?.length ? <div className="rq-group rq-faults" data-source="faults" role="alert">
          <h3 className="rq-group-head">宛先の誤りで届いていない可能性があるもの<span className="ag-muted"> {v.faults.length}件</span></h3>
          <p className="small">エージェント宛てとして記録されているため、ここに依頼として出せません。システム側で宛先を確認・修正します（あなたの操作は不要です）。</p>
          <ul className="rq-list">{v.faults.map(x => <li key={x.id} className="rq-row rq-fault" data-fault={x.id}><p className="rq-text">{x.reason}</p>{x.run?.url ? <a className="rq-where" href={x.run.url} target="_blank" rel="noopener">{x.run.project}/{x.run.workflow}/{x.run.run}</a> : null}</li>)}</ul>
        </div> : null}
        {head.allClear ? <p className="empty rq-clear"><img className="empty-ic" src={new URL('icons/nav/done.png', document.baseURI).href} alt="" width={48} height={48} />いま対応を待っているものはありません。</p> : GROUPS.map(gr => {
          const items = v.items.filter(gr.of)
          const badScopes = Object.entries(v.sources).filter(([k, s]) => (gr.scopes ? gr.scopes(k) : k === gr.id) && s.state !== 'ok' && s.state !== 'unconfigured')
          const originBad = gr.id === 'remote' ? originProblems.map(o => `${o.label}: ${o.state !== 'ok' ? `${ORIGIN_STATE_JA[o.state] ?? o.state}${o.error ? `（${o.error}）` : ''}` : o.stale ? `最後に読めたのは ${o.lastOk ?? '不明'}` : `その環境の一部の情報源（${o.health?.failed.join('、')}）`}`) : []
          const bad = badScopes.length > 0 || originBad.length > 0
          const src = { error: [...badScopes.map(([k, s]) => `${sourceJa(k)}: ${s.error ?? s.state}`), ...originBad].join('、'), state: 'failed' }
          if (!items.length && !bad) return null
          return (
            <div key={gr.id} className="rq-group" data-source={gr.id}>
              <h3 className="rq-group-head">{gr.title}{items.length ? <span className="ag-muted"> {items.length}件</span> : null}</h3>
              {bad ? <Feedback phase="stale" retry={() => void readRequests(0)}>{gr.title}を読めませんでした（{src.error ?? src.state}）。ここからの対応待ちは一覧にない可能性があります。</Feedback> : null}
              {items.length ? <ol className="rq-list">{items.map(r => <RequestRow key={r.id} r={r} x={rowOf(r, now)} person={person} />)}</ol> : null}
            </div>)
        })}
      </>}
    </section>
  )
}

function GoneNote({ id, x }: { id: string; x: Gone }) {
  const key = `request:${id}`
  const [words, setWords] = useState(x.words ?? '')
  const [copied, setCopied] = useState(false)
  return (
    <div className={`rq-note rq-gone${x.bad ? ' bad' : ''}`} role={x.bad ? 'alert' : 'status'} data-request={id}>
      <p>「{x.label}」 — {x.text}</p>
      {x.words !== null ? <>
        <textarea className="rq-input rq-kept" rows={2} aria-label="書いた答え（送っていません）" value={words} onChange={e => { setWords(e.target.value); local.setDraft(key, e.target.value) }} />
        <div className="rq-buttons">
          <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" onClick={() => void navigator.clipboard?.writeText(words).then(() => setCopied(true)).catch(() => setCopied(false))}>{copied ? 'コピーしました' : 'コピー'}</button>
          <button type="button" className="ag-btn ag-btn-quiet ag-btn-small" onClick={() => { local.setDraft(key, ''); setIn(gone, id, null) }}>破棄する</button>
        </div>
      </> : null}
    </div>
  )
}

function RequestRow({ r, x, person }: { r: PersonRequest; x: Row; person: string | null }) {
  const long = x.text.length > 360
  return (
    <li className={`rq-row rq-${x.kind}${focusOf?.id === r.id ? ' rq-focus' : ''}`} data-request={r.id} data-kind={x.kind} data-origin={r.remote?.instance}>
      <div className="rq-top">
        <span className={`rq-kind rq-k-${x.kind}`}>{kindJa(x.kind)}</span>
        {long ? <details className="rq-text"><summary>{x.text.slice(0, 360)}…</summary><div className="rq-full">{x.text}</div></details> : <p className="rq-text">{x.text}</p>}
      </div>
      <div className="rq-meta">
        {x.where.map((w, i) => w.url ? <a key={i} className="rq-where" href={w.url} target={w.url.startsWith('?') ? undefined : '_blank'} rel="noopener">{w.label}</a> : <span key={i} className="rq-where">{w.label}</span>)}
        {x.waited ? <span className="rq-waited">{x.waited}から待っています</span> : null}
      </div>
      <div className="rq-work"><span className="rq-lab">待っている作業</span>{x.work}{x.reserved ? <div className="rq-reserved">{x.reserved}</div> : null}</div>
      {x.why ? <div className="rq-work rq-why"><span className="rq-lab">あなたが必要な理由</span>{x.why}</div> : null}
      {x.origin ? <div className="rq-work rq-origin"><span className="rq-lab">出所</span>{x.origin}</div> : null}
      <Action r={r} x={x} person={person} />
      {x.also ? <div className="rq-action rq-also"><a className="ag-btn ag-btn-quiet ag-btn-small" href={x.also.url} target="_blank" rel="noopener" data-also={r.id}>{x.also.label} ↗</a></div> : null}
    </li>
  )
}

function Action({ r, x, person }: { r: PersonRequest; x: Row; person: string | null }) {
  const a = x.action
  // ensure_notification p4: dispatched before every local handler: a remote ID never reaches this installation's routes
  if (a.kind === 'remote') return (
    <div className="rq-action rq-remote">
      {a.url ? <a className="ag-btn ag-btn-secondary ag-btn-small rq-go" href={a.url} target="_blank" rel="noopener" data-remote={r.id}>{a.label} ↗</a> : null}
      <p className="small rq-hint">{a.hint}</p>
    </div>)
  if (a.kind === 'review') {
    const id = r.id.split('/').at(-1)!
    return <div className="rq-action"><ReviewAction round={{ runKey: r.run ? `${r.run.workflow}/${r.run.run}` : r.id, id, state: r.state ?? 'awaiting', page: r.action.url, api: r.action.api ?? null }} by={person} done={() => void readRequests(0)} label={a.label} /></div>
  }
  if (a.kind === 'link') return (
    <div className="rq-action">
      {a.url ? <a className="ag-btn ag-btn-secondary ag-btn-small rq-go" href={a.url} target="_blank" rel="noopener" data-link={r.id}>{a.label} ↗</a> : null}
      {a.hint ? <p className="small rq-hint">{a.hint}</p> : null}
    </div>)
  if (a.kind === 'manual') return <ManualClose r={r} a={a} person={person} />
  if (a.kind === 'decision') return (
    <div className="rq-action">
      {a.url ? <a className="ag-btn ag-btn-secondary ag-btn-small rq-go" href={a.url} target="_blank" rel="noopener" data-decision={r.id}>{a.label} ↗</a> : <span className="rq-go">タスクの画面がありません</span>}
      <p className="small rq-hint">{a.hint}</p>
    </div>)
  return <Answer r={r} choices={a.choices} room={a.room} person={person} />
}

// A question: one box (a hand-back question also offers its answers). The editor is keyed by request.
function Answer({ r, choices, room, person }: { r: PersonRequest; choices: { value: string; label: string }[]; room: boolean; person: string | null }) {
  const key = `request:${r.id}`
  const [text, setText] = useState(() => local.draft(key))
  const all = useStore(said)
  const s = all[r.id] && (all[r.id]!.phase !== 'ok' || Date.now() - all[r.id]!.at < 120_000) ? all[r.id]! : null
  const busy = s?.phase === 'pending'
  const label = r.text.slice(0, 40)
  const last = useRef('')
  const answer = async (words: string) => {
    words = words.trim()
    if (!words || busy) return
    last.current = words
    setIn(said, r.id, { phase: 'pending', text: '最新の状態を確かめています…', at: Date.now() })
    try {
      // Read again first: an older tab must not answer what was answered elsewhere.
      const fresh = await readRequests(0)
      if (!fresh) throw new Error(lobby.requests.error ?? '対応待ちを読めません')
      if (!fresh.items.some(i => i.id === r.id)) {
        setIn(said, r.id, null)
        setIn(gone, r.id, { label, text: 'この依頼はすでに対応済みでした（別の画面で答えられたか、取り下げられました）。何も送っていません。書いた答えは下に残してあります。', bad: true, at: Date.now(), words })
        return
      }
      setIn(said, r.id, { phase: 'pending', text: '送信中…', at: Date.now() })
      const receipt = local.draft(`${key}:receipt`) || newToken()
      local.setDraft(`${key}:receipt`, receipt)
      const rm = r.action.room
      if (rm?.open) {
        // The room's delivery: the same outbox entry (and token) the room shows; the reply names the question.
        const out: local.Outgoing = local.outbox(rm.conversation).find(o => o.token === receipt) ?? { conv: rm.conversation, token: receipt, text: words, re: [rm.message], at: new Date().toISOString(), state: 'sending', error: null, refused: false }
        put(out)
        if (!await deliver(services.api, { ...out, text: words })) {
          const o = local.outbox(rm.conversation).find(x => x.token === receipt)
          throw Object.assign(new Error(o?.error ?? '理由不明'), { refused: !!o?.refused })
        }
      } else await services.api.answerRunQuestion(r.action.api!, { question: r.action.question!, text: words, by: person ?? 'person', receipt: `hangout:answer:${receipt}` })
      local.setDraft(key, ''); local.setDraft(`${key}:receipt`, '')
      setText('')
      const ok = rm?.open ? `答えを会話の返信（#${rm.message} への返信）として送りました。` : '答えを run の質問への回答として記録しました。'
      setIn(said, r.id, { phase: 'ok', text: ok, at: Date.now() })
      setIn(gone, r.id, { label, text: rm?.open ? `答えを会話の返信（#${rm.message} への返信）として送りました。` : '答えを run の質問への回答として記録しました。', bad: false, at: Date.now(), words: null })
      void readRequests(0)
    } catch (e) {
      const err = e as ApiError & { refused?: boolean }
      const done = err.code === 'question-answered' || err.code === 'question-closed'
      if (done) {
        local.setDraft(`${key}:receipt`, '')
        setIn(said, r.id, null)
        setIn(gone, r.id, { label, text: `すでに回答済みでした（${err.message}）。何も記録していません。書いた答えは下に残してあります。`, bad: true, at: Date.now(), words })
        void readRequests(0)
      } else setIn(said, r.id, { phase: 'bad', text: err.refused ? `送れません（再試行では解決しません）：${err.message}` : `送れませんでした（入力は残してあります）：${err.message}`, at: Date.now(), retry: !err.refused })
    }
  }
  return (
    <div className="rq-action rq-answer">
      <textarea className="rq-input" rows={2} data-req={r.id} aria-label="答え" value={text} disabled={busy}
        placeholder={choices.length ? '補足（任意）' : '答えを書く（Ctrl/⌘+Enterで送信）'}
        onChange={e => { setText(e.target.value); local.setDraft(key, e.target.value) }}
        onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) { e.preventDefault(); void answer(text) } }} />
      <div className="rq-buttons">
        {choices.length ? choices.map(c => <button key={c.value} type="button" className="ag-btn ag-btn-secondary ag-btn-small rq-send" disabled={busy} aria-busy={busy}
          onClick={() => void answer(`${c.value}${text.trim() ? `\n\n${text.trim()}` : ''}`)}>{c.label}</button>)
          : <button type="button" className="ag-btn ag-btn-primary ag-btn-small rq-send" disabled={busy || !text.trim()} aria-busy={busy} onClick={() => void answer(text)}>{busy ? '送信中…' : '答える'}</button>}
        <span className="small rq-route">{room ? `会話の返信（#${r.action.room?.message} への返信）として届けます` : 'runの質問への回答として記録します'}</span>
      </div>
      {s ? <Feedback phase={s.phase} retry={s.retry ? () => void answer(last.current || text) : undefined}>{s.text}</Feedback> : null}
    </div>
  )
}

// ensure_notification p3: a request registered by hand is closed here through WFE's checked close: Done needs what shows
// it done (no secret: a reference, not a key), Withdraw needs the reason. It is for work the person can attest; a
// decision someone needs an answer to is a run question or review, answered there, never a Done here.
function ManualClose({ r, a, person }: { r: PersonRequest; a: Extract<Row['action'], { kind: 'manual' }>; person: string | null }) {
  const key = `request:${r.id}:evidence`
  const [text, setText] = useState(() => local.draft(key) ?? '')
  const [busy, setBusy] = useState(false)
  const [s, setS] = useState<Said | null>(null)
  const receipt = useRef(newToken())
  const close = async (outcome: 'done' | 'withdrawn') => {
    const evidence = text.trim()
    if (!evidence) { setS({ phase: 'bad', text: outcome === 'done' ? '完了を示すもの（確認した結果、記録の場所など。鍵や秘密そのものは書かない）を書いてください。' : '取り下げる理由を書いてください。', at: Date.now() }); return }
    setBusy(true); setS({ phase: 'pending', text: '記録しています…', at: Date.now() })
    try {
      const out = await services.api.closeManual(a.api, { outcome, evidence, by: person ?? 'person', receipt: `hangout:manual:${r.id}:${receipt.current}` })
      local.setDraft(key, '')
      setIn(gone, r.id, { label: r.text.slice(0, 60), text: out.duplicate ? 'すでに記録されていました。' : outcome === 'done' ? '完了として記録しました。' : '取り下げとして記録しました。', bad: false, at: Date.now(), words: null })
      void readRequests(0)
    } catch (e) {
      const err = e as ApiError
      if (err.code === 'request-closed') { setIn(gone, r.id, { label: r.text.slice(0, 60), text: `ほかの場所で閉じられていました（${err.message}）。`, bad: false, at: Date.now(), words: null }); void readRequests(0) }
      else setS({ phase: 'bad', text: `記録できませんでした（${err.message}）。`, at: Date.now(), retry: true })
    } finally { setBusy(false) }
  }
  return (
    <div className="rq-action rq-manual">
      {a.url ? <a className="ag-btn ag-btn-secondary ag-btn-small rq-go" href={a.url} target="_blank" rel="noopener" data-link={r.id}>対応する画面を開く ↗</a> : null}
      {a.doneWhen ? <p className="small rq-hint">完了の条件：{a.doneWhen}</p> : <p className="small rq-hint">書かれた作業をしたら、完了を示すものを書いて記録します。判断の回答が必要なものはここでは完了にしません。</p>}
      <textarea className="rq-input" rows={2} aria-label="完了を示すもの、または取り下げの理由" placeholder="完了を示すもの（確認結果・記録の場所）／取り下げの理由" value={text} onChange={e => { setText(e.target.value); local.setDraft(key, e.target.value) }} />
      <div className="rq-buttons">
        <button type="button" className="ag-btn ag-btn-primary ag-btn-small" disabled={busy || !text.trim()} aria-busy={busy} onClick={() => void close('done')}>完了を記録</button>
        <button type="button" className="ag-btn ag-btn-quiet ag-btn-small" disabled={busy || !text.trim()} onClick={() => void close('withdrawn')}>取り下げる</button>
      </div>
      {s ? <Feedback phase={s.phase} retry={s.retry ? () => setS(null) : undefined}>{s.text}</Feedback> : null}
    </div>)
}
