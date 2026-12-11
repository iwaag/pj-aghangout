// The room's progression (workflow_editor p18) in React: ponderer's one run for the room's life, its
// stretches (the current one and open work unfolded, completed ones folded in a line each), each step with
// its messages one click away and the commissions it made (their runs on demand). From the room's 進行
// panel (refactor_aghangout p2). The folds the reader changed are kept while the room is open.
import { useState } from 'react'
import type { ConversationView, ProgressNode, WorkflowRecord } from '../../api.ts'
import { ACTIVITY_JA, conductorWords, NODE_STATE_JA, recipientWords, stretchLine, unfolded } from '../../conversation.ts'
import { isProgression } from '../../workflows.ts'
import { REVIEW_STATE_JA } from './ReviewAction.tsx'

export function Progression({ v, records, nameOf, jump, openRecord }: { v: ConversationView; records: WorkflowRecord[]; nameOf: (p: string) => string; jump: (id: number) => void; openRecord: (r: WorkflowRecord) => void }) {
  const [toggled, setToggled] = useState<Map<number, boolean>>(() => new Map())
  const p = v.progression
  const c = p?.conductor
  if (!p || !c) return <p className="empty">進行の run はまだありません。</p>
  const words = conductorWords(c.status)
  const shown = unfolded(p)
  const latest = records.filter(isProgression).at(-1)
  const stand = c.standing
  const cite = (n: number) => <button key={n} type="button" className="cite" onClick={() => jump(n)} aria-label={`発言 #${n} を開く`}>#{n}</button>
  return (
    <div className="prog prog-panel">
      <div className="prog-head">
        <span className={`st-word tone-${words.tone}`} title={c.status?.text ?? ''}>{nameOf(c.run.split('/')[0]!)}：{words.text}</span>
        <span className="prog-meta">ひとつの run（{c.run}）がこの会話の進行を最後まで受け持ちます{stand?.wakes.length ? `・後の発言で続行 ${stand.wakes.length}回` : ''}</span>
        {c.url ? <a className="prog-link" href={c.url} target="_blank" rel="noopener">run ↗</a> : null}
        {latest ? <button type="button" className="linklike prog-graph" onClick={() => openRecord(latest)}>グラフで見る</button> : null}
      </div>
      {stand?.held.length ? <p className="prog-held">会話を閉じていた間に届いたもの（{stand.held.join('、')}）は保留中です。「再開」で進行役に渡します。</p> : null}
      {p.stretches.map(st => {
        const open = toggled.get(st.n) ?? shown.has(st.n)
        return (
          <details key={st.n} className={`stretch${st.open ? ' has-open' : ''}`} open={open} data-n={st.n}
            onToggle={e => { const o = (e.currentTarget as HTMLDetailsElement).open; if (o !== open) setToggled(m => new Map(m).set(st.n, o)) }}>
            <summary><span className="stretch-line">{stretchLine(st)}</span>{st.open ? <span className="st-word tone-busy">未完了あり</span> : null}</summary>
            <ol className="steps">{st.nodes.map(n => <Step key={n.id} n={n} nameOf={nameOf} cite={cite} />)}</ol>
          </details>)
      })}
      {p.earlier.length ? <details className="prog-earlier"><summary>以前の進行 run（{p.earlier.length}件）</summary>
        <ul className="small">{p.earlier.map(e => <li key={e.run}>{e.url ? <a href={e.url} target="_blank" rel="noopener">{e.run} ↗</a> : e.run}
          {` · ${e.relation === 'replaced' ? '取り消され、今の進行 run に交代しました' : '以前（応答ごとに run を作っていた頃）の進行'}${e.status ? ` · ${conductorWords(e.status).text}` : ''}`}</li>)}</ul>
      </details> : null}
    </div>
  )
}

function Step({ n, nameOf, cite }: { n: ProgressNode; nameOf: (p: string) => string; cite: (n: number) => React.ReactNode }) {
  const kind = n.type === 'review' ? 'review' : n.type === 'delegate' ? 'delegate' : n.activity ?? n.type
  const kindWord = ACTIVITY_JA[kind] ?? kind
  return (
    <li className={`step ns-${n.state}`} data-node={n.id}>
      <div className="step-head">
        <span className={`step-state ns-${n.state}`}>{NODE_STATE_JA[n.state] ?? n.state}</span>
        <span className="step-kind">{kindWord}</span>
        {n.name !== kindWord ? <strong className="step-name">{n.name}</strong> : null}
        {n.topic ? <span className="step-topic">{n.topic}</span> : null}
        {n.messages.length ? <span className="step-msgs">{n.messages.slice(-6).map(cite)}</span> : null}
      </div>
      {n.outcome && n.state === 'completed' ? <div className="step-out">{n.outcome}</div> : null}
      {n.wait && n.state === 'waiting' ? <div className="step-wait">{n.wait}</div> : null}
      {n.review ? <div className="step-review">Human review {n.review.id}：{REVIEW_STATE_JA[n.review.state] ?? n.review.state}</div> : null}
      {n.recipients.length ? <ul className="recipients">{n.recipients.map((r, i) => <li key={i} className="rcp"><details>
        <summary><strong>{nameOf(r.participant)}</strong> {r.kind === 'delegation' ? `への依頼（${r.workflow}）` : r.kind === 'await' ? 'の結果待ち' : 'への問いかけ'} · <span className="rcp-state">{recipientWords(r)}</span>
          {r.purpose ? <span className="rcp-purpose"> — {r.purpose.length > 80 ? `${r.purpose.slice(0, 80)}…` : r.purpose}</span> : null}</summary>
        <div className="rcp-body">
          {r.purpose ? <p className="small">{r.purpose}</p> : null}
          <p className="small">{r.run ? `依頼先の run: ${r.run}` : 'まだ run になっていません'}{r.status ? ` · ${r.status.text}` : ''}{r.answeredBy ? <> · 回答 {cite(r.answeredBy)}</> : null}</p>
          {r.corrections ? <p className="small">結果を同じ依頼先へ {r.corrections}回 戻して直してもらいました（新しい依頼ではありません）。</p> : null}
          {r.url ? <a className="small-btn" href={r.url} target="_blank" rel="noopener">依頼先の run を開く ↗</a> : null}
        </div>
      </details></li>)}</ul> : null}
    </li>
  )
}
