// The room's ギルド依頼 panel (agguild p5): this site's incoming guild requests, each with its source, excerpt,
// revision, input names and this site's state, to cite with the next message or not. Citing takes nothing: the
// revision chosen is read and frozen into the message when it is sent (Composer), and whoever the message reaches
// may discuss it. Acceptance stays the person's decision. Without a guild service the panel says so; nothing else
// in the room depends on it. The quoted card of a sent message (GuildQuote) reads the same request again to say
// where it stands now: a later edit, a withdrawal, another site's acceptance, or this site's own acceptance.
import { useCallback, useEffect, useState } from 'react'
import { citation, excerpt, guildUrl, incoming, stateJa, type GuildCitation, type GuildRow, type QuotedRequest } from '../../guild.ts'
import * as local from '../../local.ts'
import { agoJa } from '../../reading.ts'
import { services } from '../../shell/services.ts'
import { bumpTrays, useTrays } from './trays.ts'

const sourceJa = (r: GuildRow) => r.guest ? `ゲスト ${r.guest}` : `ギルドチャンネル${r.author_site ? `・${r.author_site}` : ''}`
const ENDED = new Set(['passed', 'withdrawn', 'other-site', 'closed', 'not-selected', 'too-late', 'taken'])

export function GuildPicker({ conv, toComposer }: { conv: string; toComposer: () => void }) {
  useTrays()
  const [list, setList] = useState<GuildRow[] | null>(null)
  const [base, setBase] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [all, setAll] = useState(false)
  const load = useCallback(async () => {
    setProblem(null)
    try { setBase(await guildUrl(services.home)); setList(await incoming(services.home)) } catch (e) { setProblem((e as Error).message) }
  }, [])
  useEffect(() => { void load() }, [load])
  const cited = local.guildCited(conv)
  const toggle = (r: GuildRow, on: boolean) => {
    local.setGuildCited(conv, on ? cited.filter(c => c.id !== r.id) : [...cited, { id: r.id, revision: r.revision, title: excerpt(r.body, 40) }])
    bumpTrays()
  }
  const needle = q.trim().toLowerCase()
  const rows = (list ?? []).filter(r => (all || !ENDED.has(r.state) || cited.some(c => c.id === r.id)) && (!needle || `${r.body} ${r.author_name ?? ''} ${r.guest ?? ''} ${r.author_site ?? ''}`.toLowerCase().includes(needle)))
  const hidden = (list ?? []).length - (list ?? []).filter(r => all || !ENDED.has(r.state)).length
  return <div className="cite-panel guild-panel">
    <p className="cite-help">このサイトに届いたギルド依頼を、発言に引用して相談できます。送信時点で選んだ版の本文と入力ファイル名が発言に固定されます。引用しても引き受け・Slack への投稿・予約にはなりません。引き受けるときは、会話の中であなたがそう伝えてください（ギルドのページの Accept は従来どおり自動の受付で進みます）。</p>
    <div className="cite-tools">
      <input className="cite-filter" type="search" placeholder="絞り込み" aria-label="ギルド依頼を絞り込む" value={q} onChange={e => setQ(e.target.value)} />
      {base ? <a href={base} target="_blank" rel="noopener">ギルドのページ ↗</a> : null}
      <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" onClick={() => void load()}>再読込</button>
      {cited.length ? <button type="button" className="ag-btn ag-btn-secondary ag-btn-small cite-to-composer" onClick={toComposer}>送信欄へ戻る（引用 {cited.length}件）</button> : null}
    </div>
    {problem ? <p className="ag-fb ag-fb-stale" role="alert">ギルド依頼を読めませんでした：{problem} <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" onClick={() => void load()}>再試行</button></p> : null}
    {!problem && list === null ? <p className="cite-help">読み込み中…</p> : null}
    {rows.map(r => {
      const on = cited.some(c => c.id === r.id)
      return <article key={r.id} className="cite-item guild-item" data-id={r.id}>
        <div className="cite-head">{r.parent ? <span className="guild-state gs-followup">追加依頼</span> : null}<strong>{excerpt(r.body, 60)}</strong><code>r{r.revision}</code><span className={`guild-state gs-${r.state}`}>{stateJa(r.state)}</span></div>
        <div className="cite-help">{sourceJa(r)} · {r.author_name ?? r.author ?? '?'} · {agoJa(new Date(Number(r.reply_ts ?? r.root_ts) * 1000).toISOString())}{r.mode ? ` · ${r.mode}` : ''}{r.parent ? ' · 納品後の返信（元の依頼と前回の結果は引用に添えられます）' : ''}</div>
        <p className="cite-excerpt">{excerpt(r.body, 240)}</p>
        {base ? <a className="cite-help" href={`${base}request/${encodeURIComponent(r.id)}`} target="_blank" rel="noopener">ギルドのページで開く ↗</a> : null}
        <button type="button" className="cite-toggle" aria-pressed={on} onClick={() => toggle(r, on)}>{on ? '引用を外す' : `r${r.revision} を引用する`}</button>
      </article>
    })}
    {list && !rows.length ? <p className="cite-help">{needle ? '該当するギルド依頼はありません' : '引用できるギルド依頼はありません'}</p> : null}
    {hidden > 0 ? <label className="cite-help"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} /> 終わった依頼も表示（{hidden}件）</label> : null}
  </div>
}

// A quoted request in a sent message: what was frozen then, and where the request stands now.
export function GuildQuote({ q }: { q: QuotedRequest }) {
  const [now, setNow] = useState<GuildCitation | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const read = useCallback(() => { setProblem(null); citation(services.home, q.id, q.revision).then(setNow, e => setProblem((e as Error).message)) }, [q.id, q.revision])
  useEffect(() => { read() }, [read])
  const head = q.lines.find(l => l.startsWith('From: '))?.slice(6) ?? ''
  const page = q.lines.find(l => l.startsWith('Local page: '))?.slice(12) ?? null
  const inputs = q.lines.filter(l => l.startsWith('Input of '))
  const acc = now?.acceptance
  const status = !now ? null
    : now.deleted ? '依頼者が投稿を削除しました'
      : acc?.route === 'conversation' ? `このサイトが会話で引き受け済み（r${acc.revision}${acc.conversation?.room ? `・会話 ${acc.conversation.room}` : ''}${acc.conversation?.message ? ` #${acc.conversation.message}` : ''}）・${stateJa(now.state)}`
        : acc ? `このサイトが引き受け済み（r${acc.revision}・自動の受付 ${acc.intake ?? ''}）・${stateJa(now.state)}`
          : now.takenBy ? `${now.takenBy} が先に引き受けました` : stateJa(now.state)
  return <div className="guild-quote" data-id={q.id} data-revision={q.revision}>
    <div className="gq-head">
      <span className="gq-label">🔖 {q.lines.some(l => l.startsWith('Follow-up of: ')) ? 'ギルドの追加依頼の引用' : 'ギルド依頼の引用'} r{q.revision}</span>
      {page ? <a href={page} target="_blank" rel="noopener">ギルドのページ ↗</a> : null}
      <button type="button" className="small-btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '本文を閉じる' : '引用した本文'}</button>
    </div>
    <div className="gq-meta">{head}</div>
    <p className="gq-excerpt">{open ? q.body : excerpt(q.body, 160)}</p>
    {open && inputs.length ? <ul className="gq-inputs">{inputs.map(l => <li key={l}>{l}</li>)}</ul> : null}
    <div className="gq-now" role="status">
      {now ? <>いま: {status}{now.stale ? `・引用後に投稿が編集されました（現在 r${now.current}）` : ''}</> : problem ? <>いまの状態を読めませんでした：{problem}</> : '状態を確認中…'}
      <button type="button" className="small-btn" onClick={read}>更新</button>
    </div>
  </div>
}
