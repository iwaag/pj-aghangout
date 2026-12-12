// The room's panels (refactor_aghangout p2, p3): one navigation for reading and playback, one panel at a time
// beside the conversation (full width on a phone). 進行, 依頼, 作業, メンバー, 会話 (a partner's other rooms),
// 記録 and 詳細 are drawn here from WFE's view. 課題 (features/challenges/), ブレインダンプ (BraindumpPicker)
// and a workflow record (WorkflowRecord) are features the room places here, with its own actions: attach to
// the composer and back to it, open a source message (the room jumps to it), and 閉じる, which returns focus
// to what opened the panel.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { newConversationId, type Category, type ConversationRow, type ConversationView, type Participant, type WorkflowRecord } from '../../api.ts'
import { activityWords, archiveWords, conductorOf, decisions, handoffs, invitationLines, openRequests, pendingActivities, projectMembers, syntheses, underWay, work } from '../../conversation.ts'
import * as local from '../../local.ts'
import { agoJa, titleOf } from '../../reading.ts'
import * as nav from '../../shell/nav.ts'
import { href } from '../../shell/route.ts'
import { services } from '../../shell/services.ts'
import { Feedback } from '../../ui/ui.tsx'
import { changeSummary, isProgression, RELATION_JA, targetJa, versionJa, reasonJa } from '../../workflows.ts'
import { Progression } from './Progression.tsx'
import { PENDING_REVIEW, REVIEW_STATE_JA, ReviewAction, roundOf } from './ReviewAction.tsx'
import { useTrays } from './trays.ts'

export type PanelId = 'progress' | 'requests' | 'work' | 'members' | 'talks' | 'records' | 'details' | 'challenges' | 'braindumps' | 'guild' | 'workflow'
const ROLE_JA: Record<string, string> = { converse: '1対1の応対', discuss: '複数での応対', conduct: '進行', deliver: '作業中のrunへ', await: '結果待ち' }


export function PanelTabs({ v, conv, partner, records, panel, toggle }: { v: ConversationView | null; conv: string; partner: string | null; records: WorkflowRecord[]; panel: PanelId | null; toggle: (p: PanelId) => void }) {
  useTrays()
  const open = openRequests(v).length
  const waiting = pendingActivities(v).length
  const active = work(v).filter(underWay).length
  const wfs = records.filter(r => !isProgression(r)).length
  const attached = local.attached(conv).length
  const cited = local.cited(conv).length
  const guilds = local.guildCited(conv).length
  const led = !!v?.conversation.facilitation || !!v?.activities?.length || !!v?.progression?.conductor
  const tab = (id: PanelId, label: string, badge = '') => <button key={id} type="button" className="ag-tab" data-panel={id} aria-pressed={panel === id} aria-controls="ag-panel" onClick={() => toggle(id)}>
    {label}{badge ? <span className="badge">{badge}</span> : null}</button>
  return (
    <nav className="ag-tabs" aria-label="パネル">
      {led ? tab('progress', '進行', waiting ? String(waiting) : '') : null}
      {tab('requests', '依頼', open ? String(open) : '')}
      {tab('work', '作業', active ? String(active) : '')}
      {tab('members', 'メンバー')}
      {partner ? tab('talks', '会話') : null}
      {tab('records', '記録')}
      {tab('details', '詳細')}
      {tab('challenges', '課題', attached ? `📎${attached}` : '')}
      {tab('braindumps', 'ブレインダンプ', cited ? `📎${cited}` : '')}
      {tab('guild', 'ギルド依頼', guilds ? `📎${guilds}` : '')}
      {records.length ? tab('workflow', 'ワークフロー', wfs ? String(wfs) : '') : null}
    </nav>
  )
}

export interface PanelProps {
  panel: PanelId; close: () => void
  v: ConversationView | null; conv: string; exists: boolean | null; partner: string | null
  participants: Participant[]; nameOf: (p: string) => string; person: string | null
  jump: (id: number) => void; refresh: () => Promise<void>
  records: WorkflowRecord[]; openRecord: (r: WorkflowRecord) => void
  openActions: () => void
  challenges: ReactNode // the shared challenge feature, placed by the room (features/challenges/)
  braindumps: ReactNode
  guild: ReactNode // the guild requests to cite (agguild p5)
  workflow: ReactNode // the record shown, else the index
}

export function Panel(p: PanelProps) {
  const box = useRef<HTMLElement>(null)
  // The panel's heading receives focus when it opens (its own controls keep it afterwards).
  // (A feature inside that placed the focus itself — a workflow record on its own heading — keeps it.)
  useEffect(() => { if (!box.current?.contains(document.activeElement)) box.current?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true }) }, [p.panel])
  const title: Record<PanelId, string> = { progress: '進行', requests: '依頼', work: '作業', members: 'メンバー', talks: '会話', records: '記録', details: '詳細', challenges: '課題', braindumps: 'ブレインダンプ', guild: 'ギルド依頼', workflow: 'ワークフロー' }
  return (
    <aside id="ag-panel" className={`ag-panel ag-panel-${p.panel}`} ref={box} aria-label={title[p.panel]}
      onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing && !(e.target as HTMLElement).matches('textarea, input')) { e.preventDefault(); p.close() } }}>
      <div className="ag-panel-head">
        <h2 tabIndex={-1}>{title[p.panel]}</h2>
        <button type="button" className="ag-btn ag-btn-secondary ag-btn-small ag-panel-close" onClick={p.close} aria-label="パネルを閉じて会話に戻る">閉じる ✕</button>
      </div>
      <div className="ag-panel-body">
        {p.panel === 'progress' ? <ProgressPanel {...p} />
          : p.panel === 'requests' ? <RequestsPanel {...p} />
            : p.panel === 'work' ? <WorkPanel {...p} />
              : p.panel === 'members' ? <MembersPanel {...p} />
                : p.panel === 'talks' ? <TalksPanel {...p} />
                  : p.panel === 'records' ? <RecordsPanel {...p} />
                    : p.panel === 'details' ? <DetailsPanel {...p} />
                      : p.panel === 'challenges' ? <><p className="small ag-panel-note">課題を探して開き、「この版を発言に添付」で送信欄に付けます。発言から記録するには、その発言の「課題に記録」から。</p>{p.challenges}</>
                        : p.panel === 'braindumps' ? <><p className="small ag-panel-note">引用するブレインダンプを選ぶと、送信欄に付きます。</p>{p.braindumps}</>
                          : p.panel === 'guild' ? <><p className="small ag-panel-note">引用するギルド依頼を選ぶと、送信欄に付きます。</p>{p.guild}</>
                          : <WorkflowPanelBody {...p} />}
      </div>
    </aside>
  )
}

const jumpBtn = (jump: (id: number) => void, id: number | null, label?: string) => id ? <button type="button" className="jump" onClick={() => jump(id)}>{label ?? `#${id}`}</button> : null

function ProgressPanel({ v, nameOf, jump, records, openRecord }: PanelProps) {
  if (!v) return <p className="empty">まだ作成されていません。</p>
  const c = conductorOf(v)
  const req = v.conversation.requester
  const pend = pendingActivities(v)
  const acts = v.activities ?? []
  const f = v.conversation.facilitation
  return <section>
    <Progression v={v} records={records} nameOf={nameOf} jump={jump} openRecord={openRecord} />
    <p className="small">{f ? `${nameOf(f.workspace)}が進行中（${f.by === v.person ? 'あなた' : f.by}の依頼・${agoJa(f.at)}・#${f.horizon}までを前提に）` : '今は誰も進行していません。'}</p>
    <p className="small">{c ? <span>進行の run: <strong>{nameOf(c.run.split('/')[0]!)}</strong> ({c.run}){c.linked?.status ? ` · ${c.linked.status.text}` : ''} {c.linked?.url ? <a href={c.linked.url} target="_blank" rel="noopener">run and graph ↗</a> : null}</span> : '進行の run はまだありません。'}</p>
    {req ? <p className="small">依頼者: {req.kind === 'person' ? (req.id === v.person ? 'あなた' : req.id) : `${req.agent ?? req.run} (${req.run})`}</p> : null}
    <h3>いま</h3>
    {pend.length ? <ul className="work">{pend.map((x, i) => <li key={i} className="inv">
      <div className="w-title">{x.activity.kind} · {x.activity.node}</div>
      <div className="w-status">{activityWords(x.activity, nameOf, v)}</div>
      {x.asked.length ? <div className="small">{x.asked.map((a, j) => <span key={j}>{nameOf(a.participant)}: {a.state} {jumpBtn(jump, a.answer)} </span>)}</div> : null}
      {x.activity.text && x.activity.kind !== 'ponder' ? <div className="h-text">{x.activity.text.length > 300 ? `${x.activity.text.slice(0, 300)}…` : x.activity.text}</div> : null}
    </li>)}</ul> : <p className="empty">{c ? '待っているものはありません（進行役が判断中か、会話が休んでいます）。' : 'まだありません。'}</p>}
    <h3>判断</h3>
    {decisions(v).length ? <ol className="history">{decisions(v).map((a, i) => <li key={i}>
      <div className="h-head">{a.node} · {agoJa(a.created)}{a.decision?.revision ? ` · revision ${a.decision.revision}` : ''}{a.sources.length ? ' · 根拠 ' : ''}{a.sources.map(n => <span key={n}>{jumpBtn(jump, n)}</span>)}</div>
      <div className="h-text">{a.text}</div>
      {a.decision?.next.length ? <div className="h-note">次: {a.decision.next.map(x => `${x.activity} ${x.node}`).join(' → ')}</div> : null}
    </li>)}</ol> : <p className="empty">まだ判断は記録されていません。</p>}
    <h3>活動</h3>
    {acts.length ? <ol className="small">{acts.map((a, i) => <li key={i}>{a.kind} {a.node}: {activityWords(a, nameOf, v)} {jumpBtn(jump, a.message)}</li>)}</ol> : <p className="empty">まだありません。</p>}
    <h3>まだ果たされていないこと</h3>
    {v.obligations?.length ? <ul className="talks">{v.obligations.map((o, i) => <li key={i}><span className="t-title">{o.ref}: {o.owes}</span><span className="t-meta">owner {o.owner} · later to {o.receiver} · {agoJa(o.since)}から</span></li>)}</ul> : <p className="empty">ありません。</p>}
  </section>
}

function RequestsPanel({ v, conv, nameOf, jump, refresh }: PanelProps) {
  const [said, setSaid] = useState<Record<number, { phase: 'pending' | 'bad'; text: string }>>({})
  const rows = invitationLines(v)
  const retry = async (id: number) => {
    setSaid(s => ({ ...s, [id]: { phase: 'pending', text: '再試行を記録しています…' } }))
    try { await services.api.retryRequest(conv, id); setSaid(s => { const { [id]: _, ...r } = s; return r }); await refresh() }
    catch (e) { setSaid(s => ({ ...s, [id]: { phase: 'bad', text: `記録できませんでした：${(e as Error).message}` } })) }
  }
  return <section>
    <p className="small">依頼は、あなたの発言や進行役の問いかけを相手に届け、作業を始めたり続けたりするものです。それぞれ何が起きたかを示します。</p>
    {rows.length ? <ul className="work">{[...rows].reverse().map(l => {
      const i = l.invitation
      return <li key={i.id} className={`inv phase-${l.phase}`}>
        <div className="w-title">{i.id} → {nameOf(i.participant)}<span className="w-key">{i.role ? `${ROLE_JA[i.role] ?? i.role} · ` : ''}{i.target}</span></div>
        <div className="w-status">{l.phase === 'idle' ? '受け取り済み・進行役は待機中' : l.phase}{i.late ? ' (late)' : ''}{l.run?.status ? ` · ${l.run.status.text}` : ''}{i.error ? ` — ${i.error}` : ''}{i.held ? ` — 続きは保留中（${i.held}）` : ''}</div>
        <div className="small">by {i.by === v?.person ? 'あなた' : i.byRun ? `${nameOf(i.byRun.split('/')[0]!)} (${i.byRun})` : i.by}{i.awaitedBy ? ', awaited' : ''} · about {i.source.map(n => <span key={n}>{jumpBtn(jump, n)}</span>)} · horizon #{i.horizon}</div>
        <div className="h-text">{i.question.length > 300 ? `${i.question.slice(0, 300)}…` : i.question}</div>
        <div className="w-links">{i.runUrl ? <a href={i.runUrl} target="_blank" rel="noopener">run view ↗</a> : null}
          {l.answer ? jumpBtn(jump, l.answer.id, `回答 #${l.answer.id}`) : null}
          {l.phase === 'failed' ? <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" disabled={said[i.id]?.phase === 'pending'} onClick={() => void retry(i.id)}>再試行</button> : null}</div>
        {said[i.id] ? <Feedback phase={said[i.id]!.phase}>{said[i.id]!.text}</Feedback> : null}
      </li>
    })}</ul> : <p className="empty">まだありません。</p>}
  </section>
}

function WorkPanel({ v, partner, person, refresh }: PanelProps) {
  const runs = work(v)
  const rounds = [...(v?.reviews ?? [])].sort((a, b) => Number(PENDING_REVIEW.has(b.state)) - Number(PENDING_REVIEW.has(a.state)) || b.prepared.at.localeCompare(a.prepared.at))
  return <section>
    {runs.length ? <ul className="work">{runs.map(r => <li key={r.key}>
      <div className="w-title">{r.title ?? `${r.workspace} ${r.workflow}`}<span className="w-key">{r.key}</span></div>
      <div className={`w-status${r.status?.tone ? ` tone-${r.status.tone}` : ''}`}>{r.status?.text ?? r.situation}{r.problem ? ` (${r.problem})` : ''} · {r.relation}</div>
      <div className="w-links">{r.url ? <a href={r.url} target="_blank" rel="noopener">run view ↗</a> : null}{r.presentations.map(x => <a key={x.url} href={x.url} target="_blank" rel="noopener">review {x.title} ↗</a>)}</div>
    </li>)}</ul> : <p className="empty">まだ作業はありません。</p>}
    {rounds.length ? <><h3>Human review · {rounds.length}件</h3><ul className="work">{rounds.map(r => <li key={`${r.runKey}/${r.id}`} className="human-review-card" data-review={`${r.runKey}/${r.id}`}>
      <div className="w-title">{r.subjects.map(x => x.title).join('、') || r.summary}<span className="w-key">{r.runKey} · {r.id}{r.decision ? ` · ${r.decision.by}${r.decision.synthetic ? '（動作確認）' : ''}` : ''}</span></div>
      <div className="w-status">{REVIEW_STATE_JA[r.state] ?? r.text}</div>
      <ReviewAction round={roundOf(r)} by={v?.person ?? person} done={() => void refresh()} />
    </li>)}</ul></> : null}
    <p className="small"><a href={`${services.home}#/home/context`} target="_blank" rel="noopener">Context in WFE ↗</a>{partner ? <> · <a href={`${services.home}#/ws/${encodeURIComponent(partner)}`} target="_blank" rel="noopener">{partner} in WFE ↗</a></> : null}</p>
  </section>
}

function MembersPanel({ v, nameOf, openActions }: PanelProps) {
  if (!v) return <p className="empty">まだ作成されていません。参加するプロジェクトは送信欄の上で選びます。</p>
  return <section>
    <ul className="talks">{v.members.map(m => <li key={m.participant}><span className="t-title">{nameOf(m.participant)}
      {v.conversation.facilitation?.workspace === m.participant ? <span className="to-kind">（進行役）</span> : null}
      {v.conversation.defaultTo === m.participant ? <span className="to-kind">（既定の宛先）</span> : null}</span>
      <span className="t-meta">{m.kind === 'person' ? 'person' : m.participant} · {agoJa(m.since)}から</span></li>)}</ul>
    <p className="small">{projectMembers(v).length}プロジェクト。招待・退出・既定の宛先・進行・終了は <button type="button" className="ag-btn ag-btn-quiet ag-btn-small" onClick={openActions}>会話の操作</button> から。</p>
    <h3>履歴</h3>
    <ol className="small">{v.membership.map((r, i) => <li key={i}>{agoJa(r.at)}: {nameOf(r.participant)} {r.action === 'join' ? '参加' : '退出'}（{r.by === v.person ? 'あなた' : r.by}{r.note ? `：${r.note}` : ''}）</li>)}</ol>
  </section>
}

function TalksPanel({ conv, partner, nameOf }: PanelProps) {
  const [rows, setRows] = useState<ConversationRow[] | null>(null)
  useEffect(() => { if (partner) void services.api.list({ with: partner, limit: 30 }).then(l => setRows(l.conversations)).catch(() => setRows([])) }, [partner])
  if (!partner) return null
  return <section>
    <h3>{nameOf(partner)}との会話</h3>
    <a className="ag-btn ag-btn-secondary ag-btn-small" href={href({ with: partner, conv: newConversationId() })}>＋ 新しい会話</a>
    {rows === null ? <p className="empty">読み込み中…</p> : rows.length ? <ul className="talks">{rows.map(r => <li key={r.id} className={r.id === conv ? 'current' : ''}>
      <a href={href({ conv: r.id })} aria-current={r.id === conv ? 'page' : undefined} onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); nav.go(href({ conv: r.id })) }}>
        <span className="t-title">{titleOf(r)}</span><span className="t-meta">{r.mode === 'direct' ? '' : r.mode === 'facilitated' ? '進行つき · ' : '複数 · '}{r.state === 'closed' ? '終了 · ' : ''}{r.count}件 · {agoJa(r.updated)}</span></a></li>)}</ul>
      : <p className="empty">まだありません。</p>}
  </section>
}

function RecordsPanel({ v, jump }: PanelProps) {
  const a = archiveWords(v)
  const pub = v?.archive.published
  const syn = syntheses(v)
  const hand = handoffs(v)
  return <section>
    <h3>アーカイブ</h3>
    <p className={`small tone-${a.tone}`}>{a.text}</p>
    {v ? <p className="small">場所: {v.archive.path}</p> : null}
    {pub?.url ? <p className="small"><a href={pub.url} target="_blank" rel="noopener">{v!.archive.path} at {pub.commit.slice(0, 7)} ↗</a></p> : null}
    {v?.archive.repository ? <p className="small">Repository: {/^https?:/.test(v.archive.repository) ? <a href={v.archive.repository} target="_blank" rel="noopener">{v.archive.repository} ↗</a> : v.archive.repository}</p> : null}
    <h3>要約（解釈）</h3>
    {syn.length ? <ul className="talks">{syn.map(m => <li key={m.id}><button type="button" onClick={() => jump(m.id)}>
      <span className="t-title">#{m.id} {m.text.split('\n')[0]!.slice(0, 90)}</span><span className="t-meta">{m.author}による解釈 · 根拠 {m.re.map(n => `#${n}`).join(' ') || 'なし'} · {agoJa(m.at)}</span></button></li>)}</ul> : <p className="empty">まだ要約はありません。発言の原文は会話にあります。</p>}
    <h3>発言の外の記録</h3>
    {v?.annotations?.length ? <ul className="talks">{v.annotations.map((x, i) => <li key={i}><span className="t-title">{x.kind} by {x.author}</span><span className="t-meta">{x.re.length ? `about ${x.re.map(n => `#${n}`).join(' ')} · ` : ''}{agoJa(x.at)}</span><div className="h-text">{x.text}</div></li>)}</ul> : <p className="empty">介入・復旧・評価の記録はありません。</p>}
    <h3>引き渡し</h3>
    {hand.length ? <ul className="talks">{hand.map((x, i) => <li key={i}>{x.url ? <a href={x.url} target="_blank" rel="noopener">{x.run} ↗</a> : x.run}<span className="t-meta"> {jumpBtn(jump, x.message)}: {x.note}</span></li>)}</ul> : <p className="empty">まだプロジェクトへの引き渡しはありません。</p>}
  </section>
}

// 詳細: how the conversation is listed (category, display title), correctable with a reason, sending nothing.
function DetailsPanel({ v, conv, exists, nameOf, refresh }: PanelProps) {
  const [note, setNote] = useState('')
  const [category, setCategory] = useState<Category | null>(null)
  const [title, setTitle] = useState<string | null>(null)
  const [said, setSaid] = useState<{ phase: 'pending' | 'ok' | 'bad'; text: string } | null>(null)
  if (!v) return <p className="empty">{exists === false ? 'まだ作成されていません。' : '読み込み中…'}</p>
  const d = v.conversation
  const req = d.requester
  const save = async (body: { category?: Category; displayTitle?: string | null }) => {
    if (!note.trim()) { setSaid({ phase: 'bad', text: '変更の理由を書いてください。' }); document.querySelector<HTMLElement>('.meta-note')?.focus(); return }
    setSaid({ phase: 'pending', text: '記録しています…' })
    try { await services.api.setMeta(conv, { ...body, note: note.trim() }); setSaid({ phase: 'ok', text: '記録しました。' }); setNote(''); setCategory(null); setTitle(null); await refresh() }
    catch (e) { setSaid({ phase: 'bad', text: `記録できませんでした（入力は残してあります）：${(e as Error).message}` }) }
  }
  const members = v.members.filter(m => m.kind !== 'person')
  return <section className="details">
    <dl className="facts">
      <dt>元のタイトル</dt><dd>{d.title}</dd>
      <dt>ID</dt><dd><code>{d.id}</code></dd>
      <dt>作成</dt><dd>{d.by === v.person ? 'あなた' : d.by}・{agoJa(d.created)}{d.origin === 'discussion' ? '（議論として作成）' : ''}</dd>
      <dt>進行</dt><dd>{d.facilitation ? `${nameOf(d.facilitation.workspace)}${d.conductor ? `（${d.conductor}）` : ''}` : 'なし'}</dd>
      <dt>既定の宛先</dt><dd>{d.defaultTo ? nameOf(d.defaultTo) : 'なし'}</dd>
      <dt>依頼者</dt><dd>{req ? req.kind === 'person' ? (req.id === v.person ? 'あなた' : req.id) : `${req.agent ?? req.run}（${req.run}）` : '記録なし'}</dd>
      <dt>参加</dt><dd>{members.map(m => nameOf(m.participant)).join('、') || 'なし'}</dd>
    </dl>
    <h3>一覧での表示</h3>
    <p className="small">ここでの変更は一覧での表示だけを変えます。発言・依頼・再開は行わず、誰がなぜ変えたかが記録に残ります。</p>
    <div className="meta-row"><label>種類 <select className="meta-category" aria-label="一覧での種類" value={category ?? d.category} onChange={e => setCategory(e.target.value as Category)}>
      <option value="conversation">会話</option><option value="check">動作確認</option></select></label>
      <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" data-save="category" onClick={() => void save({ category: category ?? d.category })}>保存</button></div>
    <div className="meta-row"><label>表示タイトル <input className="meta-title" type="text" maxLength={200} aria-label="表示タイトル" placeholder="（元のタイトルを表示）" value={title ?? d.displayTitle ?? ''} onChange={e => setTitle(e.target.value)} /></label>
      <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" data-save="title" onClick={() => void save({ displayTitle: (title ?? d.displayTitle ?? '').trim() || null })}>保存</button>
      {d.displayTitle ? <button type="button" className="ag-btn ag-btn-quiet ag-btn-small" onClick={() => void save({ displayTitle: null })}>元に戻す</button> : null}</div>
    <input className="meta-note" type="text" maxLength={200} placeholder="変更の理由（記録に残ります）" aria-label="変更の理由" value={note} onChange={e => setNote(e.target.value)} />
    {said ? <Feedback phase={said.phase}>{said.text}</Feedback> : null}
    {v.meta.length ? <details><summary>変更履歴（{v.meta.length}件）</summary><ol className="small">{v.meta.map((m, i) => <li key={i}>{agoJa(m.at)}：{m.field === 'category' ? '種類' : m.field === 'defaultTo' ? '既定の宛先' : '表示タイトル'} = {m.value ?? '（なし）'}（{m.by}{m.note ? `：${m.note}` : ''}）</li>)}</ol></details> : null}
  </section>
}

// ワークフロー: the record opened from a card, else the records' cards.
function WorkflowPanelBody({ records, workflow, openRecord }: PanelProps) {
  return <section>
    {workflow ?? <>
      <p className="small">この会話で参照・作成・編集・実行されたワークフローです。カードを選ぶと、そのターン時点の版を表示します。</p>
      <div className="wf-index">{records.map(r => <WorkflowCard key={r.id} r={r} selected={false} open={openRecord} />)}</div>
    </>}
  </section>
}

export function WorkflowCard({ r, selected, open, compact }: { r: WorkflowRecord; selected: boolean; open: (r: WorkflowRecord) => void; compact?: boolean }) {
  const summary = changeSummary(r)
  return (
    <button type="button" className={`wf-card rel-${r.relation}${compact ? ' compact' : ''}${selected ? ' selected' : ''}${r.state === 'unconfirmed' ? ' unconfirmed' : ''}`} data-record={r.id} aria-current={selected}
      aria-label={`${RELATION_JA[r.relation]}：${r.name || r.workflow}（${targetJa(r)}、${versionJa(r.after)}）${summary ? `。${summary}` : ''}。パネルで開く`} onClick={() => open(r)}>
      <span className="wf-card-head"><span className={`wf-rel rel-${r.relation}`}>{RELATION_JA[r.relation]}</span><strong className="wf-name">{r.name || r.workflow}</strong>
        <span className="wf-meta">{r.project}/{r.workflow} · {targetJa(r)} · {versionJa(r.after)}{r.relation === 'created' ? '（公開・実行はされていません）' : ''}</span></span>
      {summary ? <span className="wf-summary">{summary}</span> : r.note && !compact ? <span className="wf-summary">{r.note.length > 140 ? `${r.note.slice(0, 140)}…` : r.note}</span> : null}
      {r.state === 'unconfirmed' ? <span className="wf-summary">操作が最後まで記録されず、結果を確認できませんでした</span> : null}
      {!r.available ? <span className="wf-summary wf-missing">この版は表示できません（{reasonJa(r.unavailable)}）</span> : null}
      <span className="wf-open" aria-hidden="true">{selected ? <strong className="wf-showing">表示中 </strong> : null}開く ▸</span>
    </button>
  )
}
