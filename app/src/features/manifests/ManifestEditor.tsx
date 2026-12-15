// One manifest's draft, edited directly (big_long_task p3, p4; WFE docs/manifests.md), as a React
// feature keyed by manifest id (refactor_aghangout p3). It owns the text on screen, the draft revision
// that text was made on (its base) and the save state; the conversation beside it owns its own words.
//
// - An edit is saved on its base. When the draft moved meanwhile (ponderer revised it, or another tab),
//   WFE answers 409 `draft-moved` with the newer text and the base's: a change that does not overlap is
//   carried onto the newer draft (textmerge.ts) and saved again; an overlap keeps the person's text on
//   screen and offers an explicit choice. Words typed while a save is on its way stay and are saved next.
// - Until WFE has it, the person's text is kept in this browser with its base (local.ts manifestEdit),
//   so leaving for another document, a reload or a failed save loses nothing.
// - An agent's proposal made on an older draft is shown as its change against the text on screen and
//   applied onto it. The review policy accepted with the text is shown before the button; accepting
//   freezes exactly the saved text on screen; the accepted versions and the tasks using them are read
//   from WFE's and signaller's records.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, type Manifest, type ManifestProposal, type ReviewPolicy } from '../../api.ts'
import { CLAUSES, SECTIONS, SKELETON, insertClause } from '../../clauses.ts'
import * as local from '../../local.ts'
import { agoJa } from '../../reading.ts'
import { href } from '../../shell/route.ts'
import { services, useStore } from '../../shell/services.ts'
import { diffLines, merge3 } from '../../textmerge.ts'
import { Feedback } from '../../ui/ui.tsx'
import { manifestUsage, sha256, stateWords, useManifest } from './useManifest.ts'

const SAVE_DELAY_MS = 900

type Save =
  | { kind: 'saved' } | { kind: 'dirty' } | { kind: 'saving' }
  | { kind: 'error'; text: string }
  | { kind: 'conflict'; server: string; revision: number; overlaps: number }
type Notice = { text: string; tone: 'ok' | 'bad' | 'quiet' }

const SAVE_WORDS: Record<Save['kind'], string> = { saved: '保存済み', dirty: '未保存', saving: '記録しています…', error: '保存できません', conflict: '競合' }

export function ManifestEditor({ id, conv, onRead }: { id: string; conv: string | null; onRead?: (m: Manifest | null) => void }) {
  const api = services.api
  const person = useStore(services.listing).listing?.person ?? null
  const mf = useManifest(api, id)
  const m = mf.m && mf.m.id === id ? mf.m : null
  const [text, setTextState] = useState('')
  const [save, setSaveState] = useState<Save>({ kind: 'saved' })
  const [notice, setNotice] = useState<Notice | null>(null)
  const [accepting, setAccepting] = useState(false)
  const [usage, setUsage] = useState<string[]>([])
  const [put, setPut] = useState<string | null>(null) // the person's text set aside when they took the server's draft
  const [base, setBaseState] = useState(0)
  const textRef = useRef(''), baseRef = useRef(0), baseTextRef = useRef(''), saveRef = useRef<Save>({ kind: 'saved' })
  const clauseRef = useRef<string | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const started = useRef(false)
  const area = useRef<HTMLTextAreaElement>(null)

  const setText = (t: string) => { textRef.current = t; setTextState(t) }
  const setSave = (s: Save) => { saveRef.current = s; setSaveState(s) }
  const setBase = (rev: number, t: string) => { baseRef.current = rev; baseTextRef.current = t; setBaseState(rev) }
  const say = (text: string, tone: Notice['tone']) => setNotice({ text, tone })
  // The person's text not on WFE yet, kept with its base.
  const keep = () => local.setManifestEdit(id, { text: textRef.current, base: baseRef.current, baseText: baseTextRef.current, at: new Date().toISOString() })

  useEffect(() => { onRead?.(m) }, [m, onRead])

  // ---- writing -------------------------------------------------------------------------------
  const saveNow = useCallback(async (o: { note?: string; clause?: string; resolves?: string; force?: boolean } = {}): Promise<void> => {
    clearTimeout(timer.current)
    const s = saveRef.current
    if (!started.current || s.kind === 'saving') return
    if (s.kind === 'saved' && !o.resolves) return
    if (s.kind === 'conflict' && !o.force) return
    const sent = textRef.current
    setSave({ kind: 'saving' })
    const clause = o.clause ?? clauseRef.current ?? undefined
    try {
      const next = await api.saveManifest(id, { text: sent, base: baseRef.current, ...(o.note ? { note: o.note } : {}), ...(clause ? { clause } : {}), ...(o.resolves ? { resolves: o.resolves } : {}) })
      clauseRef.current = null
      setBase(next.draft.revision, next.draft.text)
      mf.take(next)
      // Words typed while the save was on its way stay, and are saved next.
      if (textRef.current === sent) { setSave({ kind: 'saved' }); local.setManifestEdit(id, null) }
      else { setSave({ kind: 'dirty' }); keep(); timer.current = window.setTimeout(() => void saveNow(), SAVE_DELAY_MS) }
    } catch (e) {
      const err = e as ApiError
      if (err.code === 'draft-moved' && err.detail) {
        const server = String(err.detail.text ?? '')
        const revision = Number(err.detail.revision)
        const was = typeof err.detail.base === 'string' ? err.detail.base : baseTextRef.current
        const mine = textRef.current
        const r = merge3(was, server, mine)
        if (!r.conflicts.length) {
          setBase(revision, server)
          setText(r.text)
          setSave({ kind: 'dirty' }); keep()
          say(`草稿が r${revision} に更新されていたので、あなたの編集をその上に重ねました。`, 'quiet')
          return saveNow(o)
        }
        setSave({ kind: 'conflict', server, revision, overlaps: r.conflicts.length }); keep()
        say(`r${revision} の改訂とあなたの編集が ${r.conflicts.length} 箇所で重なりました。あなたの全文は残してあります。下で選んでください。`, 'bad')
        return
      }
      setSave({ kind: 'error', text: err.message }); keep()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, id])
  const queue = () => { clearTimeout(timer.current); timer.current = window.setTimeout(() => void saveNow(), SAVE_DELAY_MS) }

  // ---- reading -------------------------------------------------------------------------------
  // WFE's record arrived. The first read places the text: the person's unsaved text (with its own base)
  // when one is kept, else the draft. Later, the text follows a newer draft only when nothing is unsaved;
  // an unsaved edit is carried onto it when it is saved, and the move is said.
  useEffect(() => {
    if (!m) return
    if (!started.current) {
      started.current = true
      const kept = local.manifestEdit(id)
      if (kept && kept.text !== m.draft.text) {
        setBase(kept.base, kept.baseText); setText(kept.text); setSave({ kind: 'dirty' })
        say(`保存されていなかった編集を戻しました（r${kept.base} の上で${agoJa(kept.at)}に書いたもの）。続けて保存します。`, 'quiet')
        queue()
      } else {
        local.setManifestEdit(id, null)
        setBase(m.draft.revision, m.draft.text); setText(m.draft.text)
      }
      void manifestUsage(id).then(setUsage).catch(() => setUsage([]))
      return
    }
    if (m.draft.revision === baseRef.current) return
    const by = m.edits.filter(e => e.revision > baseRef.current && e.by !== person)
    if (saveRef.current.kind === 'saved') {
      setBase(m.draft.revision, m.draft.text); setText(m.draft.text)
      if (by.length) say(by.map(e => `${e.by} が改訂しました（r${e.revision}${e.note ? `：${e.note}` : ''}）`).join(' / '), 'ok')
    } else if (saveRef.current.kind === 'dirty' || saveRef.current.kind === 'error') {
      if (by.length) say(`草稿は r${m.draft.revision} に進んでいます（${by.map(e => e.by).join('、')}）。保存するとあなたの編集をその上に重ねます。`, 'quiet')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m])

  // Leaving (another document, another place): an unsaved edit is saved; it is kept here until WFE has it.
  useEffect(() => () => { clearTimeout(timer.current); if (saveRef.current.kind === 'dirty') void saveNow() }, [saveNow])
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => { const k = saveRef.current.kind; if (k === 'dirty' || k === 'saving' || k === 'conflict' || k === 'error') { void saveNow(); e.preventDefault() } }
    window.addEventListener('beforeunload', onUnload)
    return () => window.removeEventListener('beforeunload', onUnload)
  }, [saveNow])

  const edit = (t: string) => { setText(t); clauseRef.current = null; if (saveRef.current.kind !== 'conflict') setSave({ kind: 'dirty' }); keep(); if (saveRef.current.kind !== 'conflict') queue() }

  const insert = (cid: string) => {
    const c = CLAUSES.find(x => x.id === cid)
    if (!c || saveRef.current.kind === 'conflict') return
    const next = insertClause(textRef.current || SKELETON, c)
    setText(next); setSave({ kind: 'dirty' }); keep()
    clauseRef.current = c.id
    requestAnimationFrame(() => { const at = next.indexOf(c.text); if (at >= 0 && area.current) { area.current.focus(); area.current.setSelectionRange(at, at + c.text.length) } })
    void saveNow({ clause: c.id, note: `clause: ${c.id}` })
  }

  // A proposal made on an older draft: its change, carried onto the text on screen.
  const apply = async (p: ManifestProposal) => {
    if (p.baseText === null) { say('この提案の元になった版がもう残っていません。内容を見て手で反映してください。', 'bad'); return }
    const r = merge3(p.baseText, textRef.current, p.text)
    setText(r.text); setSave({ kind: 'dirty' }); keep()
    if (r.conflicts.length) say(`提案のうち ${r.conflicts.length} 箇所はあなたの編集と重なるため反映していません（提案の表示を見て手で直せます）。`, 'bad')
    await saveNow({ resolves: p.id, note: `applied ${p.id} from ${p.by}` })
  }
  const dismiss = async (p: ManifestProposal) => {
    try { mf.take(await api.dismissProposal(id, p.id)) } catch (e) { say(`記録できませんでした：${(e as Error).message}`, 'bad') }
  }
  const rename = async () => {
    if (!m) return
    const t = prompt('マニフェストの題名（表示名です。id と承認版は変わりません）', m.title)
    if (!t || t.trim() === m.title) return
    try { mf.take(await api.renameManifest(m.id, t.trim())) } catch (e) { say(`記録できませんでした：${(e as Error).message}`, 'bad') }
  }
  // An overlap: the person's text over the newer revision, or the newer draft (the person's text set aside, still readable).
  const keepMine = () => {
    const s = saveRef.current
    if (s.kind !== 'conflict') return
    setBase(s.revision, s.server); setSave({ kind: 'dirty' }); keep()
    void saveNow({ force: true, note: 'kept the person\'s text over a concurrent revision' })
  }
  const takeServer = () => {
    const s = saveRef.current
    if (s.kind !== 'conflict') return
    setPut(textRef.current)
    setBase(s.revision, s.server); setText(s.server); setSave({ kind: 'saved' }); local.setManifestEdit(id, null)
    say(`r${s.revision} の草稿を表示しています。あなたの全文は下に残してあります。`, 'quiet')
  }

  const accept = async () => {
    if (!m || saveRef.current.kind !== 'saved' || accepting) return
    const t = textRef.current
    if (!t.trim()) return
    if (!confirm(`「${m.title}」（${m.id}）を、画面に表示中のこの全文（r${baseRef.current}）で承認しますか？ 承認するとカタログに版として固定されます（タスクはまだ始まりません。この会話の他のマニフェストは変わりません）。`)) return
    setAccepting(true)
    try {
      const r = await api.acceptManifest(id, baseRef.current, await sha256(t), m.policy?.sha256 ?? null)
      const got = await mf.refresh()
      const v = got?.versions.find(x => x.version === r.version?.version) ?? got?.versions.at(-1)
      say(v ? `承認しました：${v.ref}（sha256 ${v.sha256.slice(0, 12)}…、カタログ ${v.catalog.commit.slice(0, 7)}）。` : '承認しました。', 'ok')
      void manifestUsage(id).then(setUsage).catch(() => setUsage([]))
    } catch (e) {
      const err = e as ApiError
      say(err.code === 'draft-moved' ? '承認の直前に草稿が更新されました。表示を確認してからもう一度承認してください。'
        : err.code === 'policy-unseen' ? 'レビューの取り決めが変わっていました。表示を確認してからもう一度承認してください。'
          : `承認できませんでした：${err.message}`, 'bad')
      void mf.refresh()
    } finally { setAccepting(false) }
  }

  // ---- drawing -------------------------------------------------------------------------------
  if (!m) {
    return <section className="mf-pane" aria-label="マニフェスト">
      {mf.error ? <Feedback phase="stale" retry={() => void mf.refresh()}>マニフェストを読めませんでした（{mf.error}）</Feedback>
        : mf.loaded ? <><p>マニフェスト <code>{id}</code> はありません。</p>{conv ? <p><a className="ag-btn ag-btn-secondary ag-btn-small" href={href({ manifests: conv })}>この会話のマニフェスト一覧</a></p> : null}</>
          : <p className="ag-loading" role="status">読み込み中…</p>}
    </section>
  }
  const conflict = save.kind === 'conflict' ? save : null
  const ready = save.kind === 'saved' && !!text.trim()
  const done = m.state === 'accepted' && m.draft.accepted
  const pol: ReviewPolicy | undefined = m.policy?.policy ?? m.versions.at(-1)?.reviewPolicy
  const pending = m.proposals.filter(p => p.state === 'pending')
  return (
    <section className="mf-pane" aria-label="マニフェスト" data-manifest={id} data-base={base}>
      <div className="mf-head">
        <div className="mf-title">
          <code className="mf-id">{m.id}</code><span className="mf-lang">English</span>
          <button type="button" className="ag-btn ag-btn-quiet ag-btn-small mf-rename" title="題名を変えます（id と承認版はそのまま）" onClick={() => void rename()}>題名を変更</button>
          <span className={`mf-state ${m.state}`}>{stateWords({ state: m.state, draft: m.draft, accepted: m.accepted })}</span>
          <span className={`mf-save ${save.kind}`} role="status">{SAVE_WORDS[save.kind]}</span>
        </div>
        <div className="mf-sub">最終更新 {m.draft.by}・{agoJa(m.draft.at)} · <span className="mf-base">r{base} の上で編集{base !== m.draft.revision ? `（最新は r${m.draft.revision}）` : ''}</span></div>
      </div>
      {mf.error ? <Feedback phase="stale" retry={() => void mf.refresh()}>マニフェストを更新できていません（{mf.error}）</Feedback> : null}
      {save.kind === 'error' ? <Feedback phase="bad" retry={() => { setSave({ kind: 'dirty' }); void saveNow() }}>保存できませんでした（入力は残してあります）：{save.text}</Feedback> : null}
      {notice ? <p className={`mf-note ${notice.tone}`} role="status">{notice.text} <button type="button" className="ag-btn ag-btn-quiet ag-btn-small" aria-label="閉じる" onClick={() => setNotice(null)}>×</button></p> : null}
      {conflict ? <div className="mf-conflict" role="group" aria-label="競合の解決">
        <p>サーバーの草稿は r{conflict.revision} です。あなたの全文（画面のまま）との違い：</p>
        <Diff from={conflict.server} to={text} />
        <button type="button" className="ag-btn ag-btn-primary ag-btn-small mf-keep-mine" onClick={keepMine}>あなたの全文で r{conflict.revision} を上書き</button>
        <button type="button" className="ag-btn ag-btn-secondary ag-btn-small mf-take-server" onClick={takeServer}>r{conflict.revision} の草稿を表示（あなたの全文は残します）</button>
      </div> : null}
      {put !== null ? <details className="mf-put" open><summary>取り置いたあなたの全文</summary><pre className="mf-frozen">{put}</pre>
        <button type="button" className="ag-btn ag-btn-quiet ag-btn-small" onClick={() => setPut(null)}>取り置きを消す</button></details> : null}
      {pending.map(p => {
        const preview = p.baseText === null ? null : merge3(p.baseText, text, p.text)
        return <section key={p.id} className="mf-proposal" aria-label={`提案 ${p.id}`}>
          <header><strong>{p.by} の提案</strong> r{p.base} を見て作成・{agoJa(p.at)}<p className="mf-why">{p.note}</p></header>
          <p className="small">今の全文に対する変更：</p>
          <Diff from={text} to={preview ? preview.text : p.text} />
          {preview?.conflicts.length ? <p className="mf-note bad">{preview.conflicts.length} 箇所はあなたの編集と重なるため、適用しても反映されません。</p> : null}
          <div className="mf-actions">
            <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" disabled={!!conflict} onClick={() => void apply(p)}>今の草稿に適用</button>
            <button type="button" className="ag-btn ag-btn-quiet ag-btn-small" onClick={() => void dismiss(p)}>採用しない</button>
          </div>
        </section>
      })}
      <div className="mf-editor">
        <textarea ref={area} className="mf-text" spellCheck={false} lang="en" aria-label={`マニフェスト全文（英語）、r${base} の上で編集`} value={text}
          onChange={e => edit(e.target.value)} onBlur={() => { if (saveRef.current.kind === 'dirty') void saveNow() }} />
      </div>
      <details className="mf-clause-box" open>
        <summary>定型文を挿入（英語で入ります。挿入後も自由に編集できます）</summary>
        <div className="mf-clauses">{SECTIONS.map(s => {
          const cs = CLAUSES.filter(c => c.section === s)
          return cs.length ? <div key={s} className="mf-clause-group"><span className="mf-section">{s}</span>
            {cs.map(c => <button key={c.id} type="button" className="mf-clause" title={c.text} disabled={!!conflict} onClick={() => insert(c.id)}><strong>{c.label}</strong><span>{c.note}</span></button>)}</div> : null
        })}</div>
      </details>
      <div className="mf-foot">
        {(m.acceptance ?? []).filter(q => q.now === 'open').map(q => <p key={q.id} className="mf-asked small">
          <strong>承認を依頼されています</strong>（r{q.revision}、{q.by}）: {q.why}{q.revision !== base ? ` — 依頼後に草稿が r${base} へ変わったため、依頼は無効です` : ''}</p>)}
        {pol ? <PolicyBlock p={pol} note={m.policy && !done ? '承認すると、この内容とあわせて固定されます' : `v${m.versions.at(-1)?.version ?? '?'} の取り決め${m.versions.at(-1)?.reviewPolicy?.basis === 'bound' ? '（承認済みの条文に後から結び付け）' : ''}`} /> : null}
        <button type="button" className="mf-accept" disabled={!ready || accepting || done} aria-busy={accepting} title={ready ? '' : '保存が済むと承認できます'} onClick={() => void accept()}>
          {accepting ? '記録しています…' : done ? `承認済み（v${m.versions.at(-1)!.version}）` : `この内容（r${base}）で承認する`}</button>
        <span className="small">{done ? '編集すると新しい草稿になり、もう一度承認するまで承認版は変わりません。' : '承認しても作業は始まりません。開始は会話で ponderer に伝えてください。'}</span>
      </div>
      {m.versions.length && usage.length ? <ul className="mf-usage-list">{usage.map(u => <li key={u}>{u}</li>)}</ul> : null}
      {m.versions.length ? <div className="mf-versions">
        <h3>承認版</h3>
        <ul>{m.versions.slice().reverse().map(v => <li key={v.version}>
          <a href={href({ manifest: id, ...(conv ? { conv } : {}), v: v.version })}>v{v.version}</a>
          {` ${v.by}・${new Date(v.at).toLocaleString('ja-JP')}・sha256 ${v.sha256.slice(0, 12)}…・カタログ ${v.catalog.commit.slice(0, 7)} `}
          {v.web ? <a href={v.web} target="_blank" rel="noopener">Gitea</a> : null}{' '}
          <a href={api.manifestRawUrl(id, v.version)} target="_blank" rel="noopener">manifest.md</a>
          <code className="mf-ref"> {v.ref}</code>
          {v.reviewPolicy ? <div className="small">定常サイクルのレビュー: {v.reviewPolicy.ordinaryCycle === 'delegated' ? '委任（結果を届けて待たない）' : '毎サイクル人間がレビュー'}{v.reviewPolicy.points.length ? `・人間に留保: ${v.reviewPolicy.points.map(p => p.id).join(', ')}` : ''}</div> : null}
        </li>)}</ul>
      </div> : null}
    </section>
  )
}

// Line changes from one text to another, with one unchanged line of context around each.
export function Diff({ from, to }: { from: string; to: string }) {
  const ops = diffLines(from, to)
  const shown = ops.filter((d, i, a) => d.op !== 'eq' || a.slice(Math.max(0, i - 1), i + 2).some(x => x.op !== 'eq'))
  return <pre className="mf-diff">{shown.length ? shown.map((d, i) => <span key={i} className={d.op}>{`${d.op === 'add' ? '＋│' : d.op === 'del' ? '－│' : '　│'}${d.line}\n`}</span>) : '（違いはありません）'}</pre>
}

// situation_aware_workflow p1: the review the person agrees to for the ordinary cycle, and the points reserved for them.
function PolicyBlock({ p, note }: { p: ReviewPolicy; note: string }) {
  return <div className="mf-policy">
    <div><strong>定常サイクルのレビュー: </strong>{p.ordinaryCycle === 'delegated' ? '委任 — 各サイクルの結果は閲覧できる形で届け、人間のレビューを待たずに進む' : '毎サイクル、人間がレビューする'}<span className="small"> （{note}）</span></div>
    <div className="small">根拠の条文: “{p.clause}”</div>
    {p.points.length ? <ul className="small">{p.points.map(x => <li key={x.id}>{x.kind === 'milestone' ? 'レビューの節目' : '人間だけが決めること'} {x.id}: {x.needs} — “{x.clause}”</li>)}</ul> : null}
  </div>
}
