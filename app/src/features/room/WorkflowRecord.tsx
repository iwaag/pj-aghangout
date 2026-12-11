// One workflow record of the room (argue p4 ex3; refactor_aghangout p3), read-only, in the ワークフロー panel.
// It opens on the version WFE recorded for that turn (このターン時点); 現在 is a separate read, labelled as the
// current target, and never stands in for the recorded one. An edit shows after and before, with the change
// as text. The graph is WFE's own renderer (/wfe/embed/graph.js), loaded on first use and mounted in its own
// element (GraphHost), updated in place and disposed when the view changes or the panel closes; when it
// cannot be loaded, the node list and the change list still say everything. Each source message is a jump
// to that message in the room. Nothing here writes, and nothing starts work.
import { useEffect, useRef, useState } from 'react'
import type { GraphSide, Message, NodeStates, WorkflowCurrent, WorkflowGraph, WorkflowRecord } from '../../api.ts'
import { agoJa } from '../../reading.ts'
import { services } from '../../shell/services.ts'
import { changeLines, changeSummary, evidenceJa, marksOf, messagesAbout, opTime, reasonJa, RELATION_JA, STATE_JA, targetJa, versionJa } from '../../workflows.ts'

interface EmbedGraph { update(o: unknown): void; select(node: string | null): void; reveal(node: string): void; fit(): void; dispose(): void }
type MountGraph = (host: HTMLElement, o: unknown) => EmbedGraph

let embed: Promise<MountGraph> | null = null
function loadEmbed(url: string): Promise<MountGraph> {
  embed ??= import(/* @vite-ignore */ url).then((m: { mountGraph?: MountGraph }) => {
    if (typeof m.mountGraph !== 'function') throw new Error('the module has no mountGraph')
    return m.mountGraph
  }).catch(e => { embed = null; throw e })
  return embed
}

// What was read, per room and record, for the tab's life (records never change their recorded version).
type Read<T> = T | { error: string }
const graphs = new Map<string, Read<WorkflowGraph>>()
const currents = new Map<string, Read<WorkflowCurrent>>()

interface Shown { side: GraphSide | null; states: NodeStates | null; label: string; error: string | null; same?: boolean }

export function WorkflowRecordView({ r, conv, messages, nameOf, jump, back }: {
  r: WorkflowRecord; conv: string; messages: Message[]; nameOf: (p: string) => string; jump: (message: number) => void; back: () => void
}) {
  const api = services.api
  const key = `${conv}:${r.id}`
  const [view, setView] = useState<'pinned' | 'current'>('pinned')
  const [side, setSide] = useState<'after' | 'before'>('after')
  const [node, setNode] = useState<string | null>(null)
  const [, setTick] = useState(0)
  const [graphError, setGraphError] = useState<string | null>(null)
  const head = useRef<HTMLHeadingElement>(null)
  useEffect(() => { head.current?.focus({ preventScroll: true }) }, [r.id])

  useEffect(() => {
    let gone = false
    const store = view === 'current' ? currents : graphs
    if (store.has(key)) return
    const read = view === 'current' ? api.workflowCurrent(conv, r.id) : api.workflowGraph(conv, r.id)
    void (read as Promise<WorkflowGraph | WorkflowCurrent>).then(x => { (store as Map<string, unknown>).set(key, x) }, e => { (store as Map<string, unknown>).set(key, { error: (e as Error).message }) })
      .then(() => { if (!gone) setTick(t => t + 1) })
    return () => { gone = true }
  }, [api, conv, r.id, key, view])

  const g = graphs.get(key)
  const pinned = g && !('error' in g) ? g : null
  const shown: Shown = (() => {
    if (view === 'current') {
      const c = currents.get(key)
      if (!c) return { side: null, states: null, label: '現在の版を読み込んでいます…', error: null }
      if ('error' in c) return { side: null, states: null, label: '', error: c.error }
      const cur = c.current
      if (!cur.available) return { side: null, states: null, label: '', error: `現在の版は読めません：${reasonJa(cur.unavailable)}` }
      return { side: cur as GraphSide, states: (cur as { state?: NodeStates }).state ?? null, label: `現在（${agoJa((cur as { at?: string }).at ?? new Date().toISOString())}時点に読んだもの。この議論で記録された版ではありません）`, error: null, same: (cur as { same?: boolean }).same }
    }
    if (!g) return { side: null, states: null, label: '記録された版を読み込んでいます…', error: null }
    if ('error' in g) return { side: null, states: null, label: '', error: g.error }
    const s = side === 'before' ? g.before : g.after
    return { side: s, states: side === 'after' ? g.state : null, label: side === 'before' ? 'このターン時点・変更前' : r.relation === 'edited' ? 'このターン時点・変更後' : 'このターン時点', error: null }
  })()
  const { marks, edgeMarks } = view === 'pinned' ? marksOf(r, pinned?.changes ?? null, side) : { marks: {} as Record<string, { label: string }>, edgeMarks: {} }
  const w = shown.side?.available ? shown.side.workflow : undefined
  const turn = r.messages
  const who = r.run ? `${nameOf(r.run.split('/')[0]!)}（${r.run}）` : r.actor
  const changes = pinned?.changes ?? r.changes

  const stateLine = (): string => {
    const st = shown.states
    if (view === 'pinned' && side === 'before') return '変更前の版：実行状態は表示しません'
    if (!st) return r.target.kind === 'definition' ? '定義のため実行状態はありません' : ''
    if ('unavailable' in st) return `実行状態：${st.unavailable === 'a definition has no execution state: it is not a run' ? '定義のため実行状態はありません' : `記録から再現できません（${st.unavailable}）`}`
    return view === 'current' ? `実行状態：現在の状態（${agoJa(st.at || new Date().toISOString())}の記録まで）` : `実行状態：記録時点（ランの記録 ${st.seq} 番目、${agoJa(st.at)}）の状態`
  }
  const states = shown.states && !('unavailable' in shown.states) ? shown.states : null
  const n = node && w ? w.nodes[node] : undefined
  const about = node ? messagesAbout(r, node, messages) : []
  const toggle = (label: string, on: boolean, act: () => void, disabled = false) => <button type="button" className="wf-toggle" aria-pressed={on} disabled={disabled} onClick={act}>{label}</button>

  return <section className="wf-panel" aria-label="ワークフロー" data-record={r.id}>
    <button type="button" className="ch-back wf-back" onClick={back}>‹ ワークフロー一覧</button>
    <h2 ref={head} tabIndex={-1}><span className={`wf-rel rel-${r.relation}`}>{RELATION_JA[r.relation]}</span> {r.name || r.workflow}</h2>
    <p className="wf-id">{r.project} / {r.workflow} · {targetJa(r)}{r.target.kind === 'run' ? `：${r.target.run}` : ''}</p>
    <div className="wf-switch" role="group" aria-label="表示する版">
      {toggle('このターン時点', view === 'pinned', () => setView('pinned'))}
      {toggle('現在', view === 'current', () => setView('current'))}
      {r.relation === 'edited' && view === 'pinned' ? <><span className="wf-sep">｜</span>{toggle('変更後', side === 'after', () => setSide('after'))}{toggle('変更前', side === 'before', () => setSide('before'), r.beforeAvailable === false)}</> : null}
    </div>
    <p className="wf-basis">{shown.label}{shown.same === true ? '　— 記録された版と同じ内容です' : shown.same === false ? '　— 記録された版から変わっています' : ''}</p>
    <p className="wf-source">出典：{who}{r.origin ? ` · ${r.origin} のための作業` : ''}{r.invitation ? ` · 招待 ${r.invitation}` : ''} · {agoJa(opTime(r))}{opTime(r) !== r.at && r.evidence === 'backfill' ? `（記録は${agoJa(r.at)}）` : ''}{' '}
      {turn.length ? turn.map(m => <button key={m} type="button" className="cite wf-jump" onClick={() => jump(m)} aria-label={`発言 #${m} へ移動`}>#{m} へ移動</button>)
        : <span className="muted">発言との対応は記録されていません（このターンの操作）</span>}</p>
    <p className="wf-version">版：{versionJa(view === 'pinned' ? (side === 'before' ? r.before : r.after) : (shown.side?.version ?? null))} · {evidenceJa(r)}{r.note ? ` · ${r.note}` : ''}</p>
    {shown.error ? <p className="wf-unavailable" role="status">{shown.error}</p>
      : view === 'pinned' && pinned && !shown.side?.available ? <p className="wf-unavailable" role="status">この版は表示できません：{reasonJa(shown.side?.unavailable)}。現在の版で代わりに表示することはしません。</p> : null}
    <p className="small wf-state">{stateLine()}</p>
    {w && !graphError ? <GraphHost key={`${r.id}:${view}:${side}`} url={api.embedUrl()} label={`ワークフローのグラフ：${w.name || r.workflow}。内容は下のノード一覧にもあります。`}
      opts={{ workflow: w, effective: shown.side?.effective ?? null, states: states ? Object.fromEntries(Object.entries(states.nodes).filter(([id]) => id in w.nodes).map(([id, s]) => [id, { state: s, label: STATE_JA[s] ?? s }])) : undefined, marks, edgeMarks, focus: [...Object.keys(marks), ...(node ? [node] : [])], selected: node }}
      onSelect={setNode} onError={setGraphError} /> : null}
    {graphError && w ? <p className="wf-unavailable wf-nograph" role="status">グラフを表示できませんでした（{graphError}）。下のノード一覧と変更一覧で内容を確認できます。</p> : null}
    {r.relation === 'edited' && view === 'pinned' ? <>
      <h3>変更点</h3>
      <p className="small">{changeSummary(r, changes ?? null) ?? ''}</p>
      {changes ? <ul className="wf-changes">{changeLines(changes, id => pinned?.after.workflow?.nodes[id]?.name || pinned?.before?.workflow?.nodes[id]?.name || id).map((l, i) => <li key={i}>
        <span className="wf-sign" aria-hidden="true">{l.sign}</span>{' '}
        {l.node ? <button type="button" className="linklike" onClick={() => setNode(l.node!)}>{l.text}</button> : l.text}
        {l.detail ? <pre className="wf-detail">{l.detail}</pre> : null}</li>)}</ul> : null}
    </> : null}
    {w ? <div className="wf-nodes"><h3>ノード（{Object.keys(w.nodes).length}）</h3>
      <ol>{Object.keys(w.nodes).map(id => {
        const into = w.edges.filter(e => e.to === id).map(e => w.nodes[e.from]?.name || e.from)
        return <li key={id}><button type="button" className="wf-node-btn" aria-pressed={node === id} onClick={() => setNode(node === id ? null : id)}>
          {marks[id] ? <span className="wf-mark">［{marks[id]!.label}］</span> : null}{w.nodes[id]!.name || id}<span className="muted"> {id}</span>
          {into.length ? <span className="muted"> ← {into.join('、')}</span> : null}</button></li>
      })}</ol></div> : null}
    {node && n ? <div className="wf-node" role="region" aria-label={`ノード ${n.name || node} の詳細`}><h3>{n.name || node}</h3>
      <dl className="facts">
        <dt>ID</dt><dd><code>{node}</code></dd>
        <dt>種類</dt><dd>{n.type}{n.activity ? `（議論の${n.activity}）` : ''}{n.workflow ? ` → ${n.project ? `${n.project}/` : ''}${n.workflow}` : ''}</dd>
        {states?.nodes[node] ? <><dt>状態</dt><dd>{STATE_JA[states.nodes[node]!] ?? states.nodes[node]}</dd></> : null}
        <dt>説明</dt><dd><div className="wf-desc">{n.description || '—'}</div></dd>
      </dl>
      <p className="small">{about.length ? '記録されている関連発言：' : 'このノードについて記録された発言はありません。'}{about.map(m => <button key={m} type="button" className="cite wf-jump" onClick={() => jump(m)}>#{m}</button>)}</p>
    </div> : <div className="wf-node"><p className="small muted">ノードを選ぶと詳細が表示されます。</p></div>}
    {r.editorUrl ? <p className="small wf-editor"><a href={r.editorUrl} target="_blank" rel="noopener">エディタで開く（現在の内容） ↗</a></p> : null}
  </section>
}

// WFE's graph renderer in the element given to it: mounted once per side shown, updated with selection and
// marks, disposed when React removes the element.
function GraphHost({ url, label, opts, onSelect, onError }: { url: string; label: string; opts: Record<string, unknown>; onSelect: (n: string | null) => void; onError: (e: string) => void }) {
  const host = useRef<HTMLDivElement>(null)
  const graph = useRef<EmbedGraph | null>(null)
  const latest = useRef({ opts, onSelect })
  latest.current = { opts, onSelect }
  const withSelect = () => ({ ...latest.current.opts, onSelect: (n: string | null) => latest.current.onSelect(n) })
  useEffect(() => {
    let gone = false
    void loadEmbed(url).then(mount => {
      if (gone || !host.current) return
      graph.current = mount(host.current, withSelect())
    }).catch(e => { if (!gone) onError((e as Error).message || 'unknown') })
    return () => { gone = true; graph.current?.dispose(); graph.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url])
  const sig = JSON.stringify(opts)
  useEffect(() => { graph.current?.update(withSelect()) }, [sig]) // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={host} className="wf-graph" role="img" aria-label={label} />
}
