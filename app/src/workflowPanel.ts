// The workflow panel of a meeting room (argue p4 ex3): one shared, read-only
// view of the workflow a card names, beside the conversation (a bottom sheet
// on a narrow screen). It opens on the version WFE recorded for that turn
// (このターン時点); 現在 is a separate read, labelled as the current target,
// and never stands in for the recorded one. An edit shows after and before,
// with the change as text. The graph is WFE's own renderer
// (/wfe/embed/graph.js), loaded on first use; when it cannot be loaded the
// node list and the change list still say everything. Nothing here writes,
// and nothing starts work.

import type { Api, Message, GraphSide, NodeStates, WorkflowCurrent, WorkflowGraph, WorkflowRecord } from './api.ts'
import { clear, h } from './dom.ts'
import { agoJa } from './reading.ts'
import { changeLines, changeSummary, evidenceJa, marksOf, messagesAbout, opTime, reasonJa, RELATION_JA, STATE_JA, targetJa, versionJa } from './workflows.ts'

interface EmbedGraph { update(o: unknown): void; select(node: string | null): void; reveal(node: string): void; fit(): void; dispose(): void }
type MountGraph = (host: HTMLElement, o: unknown) => EmbedGraph

export interface PanelOptions {
  api: Api
  discussion: string
  messages: () => Message[]
  nameOf: (participant: string) => string
  jump: (message: number) => void
  close: () => void
}

let embed: Promise<MountGraph> | null = null
function loadEmbed(url: string): Promise<MountGraph> {
  embed ??= import(/* @vite-ignore */ url).then((m: { mountGraph?: MountGraph }) => {
    if (typeof m.mountGraph !== 'function') throw new Error('the module has no mountGraph')
    return m.mountGraph
  }).catch(e => { embed = null; throw e })
  return embed
}

export class WorkflowPanel {
  readonly el = h('section.wf-panel', { 'aria-label': 'ワークフロー' })
  private o: PanelOptions
  private record: WorkflowRecord | null = null
  private view: 'pinned' | 'current' = 'pinned'
  private side: 'after' | 'before' = 'after'
  private node: string | null = null
  private graphs = new Map<number, WorkflowGraph | { error: string }>()
  private currents = new Map<number, WorkflowCurrent | { error: string }>()
  private host = h('div.wf-graph', { role: 'img' })
  private graph: EmbedGraph | null = null
  private graphError: string | null = null
  private token = 0

  constructor(o: PanelOptions) { this.o = o }

  get shown(): number | null { return this.record?.id ?? null }

  // Opens a record on its recorded version (after an edit: the version after).
  open(r: WorkflowRecord) {
    if (this.record?.id !== r.id) { this.view = 'pinned'; this.side = 'after'; this.node = null }
    this.record = r
    this.render()
    void this.load()
    this.el.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
  }
  // A newer read of the same record (a message association added).
  refresh(records: WorkflowRecord[]) {
    const r = this.record && records.find(x => x.id === this.record!.id)
    if (r && JSON.stringify(r) !== JSON.stringify(this.record)) { this.record = r; this.render() }
  }
  dispose() { this.graph?.dispose(); this.graph = null }

  private async load() {
    const r = this.record
    if (!r) return
    const t = ++this.token
    const id = r.id
    if (this.view === 'current' ? this.currents.has(id) : this.graphs.has(id)) return
    if (this.view === 'current') {
      try { this.currents.set(id, await this.o.api.workflowCurrent(this.o.discussion, id)) } catch (e) { this.currents.set(id, { error: (e as Error).message }) }
    } else {
      try { this.graphs.set(id, await this.o.api.workflowGraph(this.o.discussion, id)) } catch (e) { this.graphs.set(id, { error: (e as Error).message }) }
    }
    if (t === this.token) this.render()
  }

  // What is drawn now: the side and version chosen, its states and marks.
  private shownSide(): { side: GraphSide | null; states: NodeStates | null; label: string; error: string | null; same?: boolean } {
    const r = this.record!
    if (this.view === 'current') {
      const c = this.currents.get(r.id)
      if (!c) return { side: null, states: null, label: '現在の版を読み込んでいます…', error: null }
      if ('error' in c) return { side: null, states: null, label: '', error: c.error }
      const cur = c.current
      if (!cur.available) return { side: null, states: null, label: '', error: `現在の版は読めません：${reasonJa(cur.unavailable)}` }
      return { side: cur as GraphSide, states: (cur as { state?: NodeStates }).state ?? null, label: `現在（${agoJa((cur as { at?: string }).at ?? new Date().toISOString())}時点に読んだもの。この議論で記録された版ではありません）`, error: null, same: (cur as { same?: boolean }).same }
    }
    const g = this.graphs.get(r.id)
    if (!g) return { side: null, states: null, label: '記録された版を読み込んでいます…', error: null }
    if ('error' in g) return { side: null, states: null, label: '', error: g.error }
    const side = this.side === 'before' ? g.before : g.after
    return { side, states: this.side === 'after' ? g.state : null, label: this.side === 'before' ? 'このターン時点・変更前' : r.relation === 'edited' ? 'このターン時点・変更後' : 'このターン時点', error: null }
  }

  // A redraw (the record's data arriving, a toggle) keeps the keyboard's
  // place: the element with the same role and words gets focus back.
  private render() {
    const a = document.activeElement instanceof HTMLElement && this.el.contains(document.activeElement) ? document.activeElement : null
    const again = a ? { tag: a.tagName, cls: a.className.split(' ')[0] ?? '', text: a.textContent ?? '' } : null
    this.build()
    if (again) {
      const hit = [...this.el.querySelectorAll<HTMLElement>(again.tag.toLowerCase())].find(e => (e.className.split(' ')[0] ?? '') === again.cls && (e.textContent ?? '') === again.text)
      ;(hit ?? this.el.querySelector<HTMLElement>('h2'))?.focus({ preventScroll: true })
    }
  }
  private build() {
    clear(this.el)
    const r = this.record
    if (!r) { this.el.append(h('p.empty', null, 'カードを選ぶと、ここにワークフローが表示されます。')); return }
    const g = this.graphs.get(r.id)
    const pinned = g && !('error' in g) ? g : null
    const shown = this.shownSide()
    const turn = r.messages.length ? r.messages : []
    const toggle = (label: string, on: boolean, act: () => void, extra = {}) => h('button.wf-toggle', { type: 'button', 'aria-pressed': String(on), onclick: act, ...extra }, label)
    this.el.append(
      h('h2', { tabindex: '-1' }, h(`span.wf-rel.rel-${r.relation}` as 'span', null, RELATION_JA[r.relation]), ' ', r.name || r.workflow),
      h('p.wf-id', null, `${r.project} / ${r.workflow} · ${targetJa(r)}${r.target.kind === 'run' ? `：${r.target.run}` : ''}`),
      h('div.wf-switch', { role: 'group', 'aria-label': '表示する版' },
        toggle('このターン時点', this.view === 'pinned', () => { this.view = 'pinned'; this.render(); void this.load() }),
        toggle('現在', this.view === 'current', () => { this.view = 'current'; this.render(); void this.load() }),
        r.relation === 'edited' && this.view === 'pinned' ? h('span.wf-sep', null, '｜') : null,
        r.relation === 'edited' && this.view === 'pinned' ? toggle('変更後', this.side === 'after', () => { this.side = 'after'; this.render() }) : null,
        r.relation === 'edited' && this.view === 'pinned' ? toggle('変更前', this.side === 'before', () => { this.side = 'before'; this.render() }, { disabled: r.beforeAvailable === false }) : null),
      h('p.wf-basis', null, shown.label, shown.same === true ? '　— 記録された版と同じ内容です' : shown.same === false ? '　— 記録された版から変わっています' : ''),
      this.sourceLine(r, turn),
      h('p.wf-version', null, `版：${versionJa(this.view === 'pinned' ? (this.side === 'before' ? r.before : r.after) : (shown.side?.version ?? null))}`, ' · ', evidenceJa(r), r.note ? ` · ${r.note}` : ''))
    if (shown.error) this.el.append(h('p.wf-unavailable', { role: 'status' }, shown.error))
    else if (this.view === 'pinned' && pinned && !shown.side?.available) this.el.append(h('p.wf-unavailable', { role: 'status' }, `この版は表示できません：${reasonJa(shown.side?.unavailable)}。現在の版で代わりに表示することはしません。`))
    this.el.append(this.stateLine(shown.states, r))
    // The graph: WFE's renderer in its own shadow root; a failure leaves the text.
    this.el.append(this.host)
    if (this.graphError && shown.side?.available) this.el.append(h('p.wf-unavailable.wf-nograph', { role: 'status' }, `グラフを表示できませんでした（${this.graphError}）。下のノード一覧と変更一覧で内容を確認できます。`))
    if (shown.side?.available && shown.side.workflow) void this.draw(shown.side, shown.states)
    else { this.graph?.dispose(); this.graph = null; this.host.hidden = true }
    // The change, as text.
    if (r.relation === 'edited' && this.view === 'pinned') {
      const c = pinned?.changes ?? r.changes
      this.el.append(h('h3', null, '変更点'), h('p.small', null, changeSummary(r, c ?? null) ?? ''))
      if (c) {
        const nm = (id: string) => pinned?.after.workflow?.nodes[id]?.name || pinned?.before?.workflow?.nodes[id]?.name || id
        const lines = changeLines(c, nm)
        this.el.append(h('ul.wf-changes', null, lines.map(l => h('li', null, h('span.wf-sign', { 'aria-hidden': 'true' }, l.sign), ' ',
          l.node ? h('button.linklike', { type: 'button', onclick: () => this.selectNode(l.node!) }, l.text) : l.text,
          l.detail ? h('pre.wf-detail', null, l.detail) : null))))
      }
    }
    this.el.append(this.nodeList(shown.side), this.nodeDetail(shown.side, shown.states))
    if (r.editorUrl) this.el.append(h('p.small.wf-editor', null, h('a', { href: r.editorUrl, target: '_blank', rel: 'noopener' }, 'エディタで開く（現在の内容） ↗')))
  }

  private sourceLine(r: WorkflowRecord, turn: number[]): HTMLElement {
    const who = r.run ? `${this.o.nameOf(r.run.split('/')[0]!)}（${r.run}）` : r.actor
    return h('p.wf-source', null, '出典：', who, r.origin ? ` · ${r.origin} のための作業` : '', r.invitation ? ` · 招待 ${r.invitation}` : '', ` · ${agoJa(opTime(r))}`, opTime(r) !== r.at && r.evidence === 'backfill' ? `（記録は${agoJa(r.at)}）` : '', ' ',
      ...(turn.length ? turn.map(n => h('button.cite', { type: 'button', onclick: () => this.o.jump(n), 'aria-label': `発言 #${n} へ移動` }, `#${n} へ移動`))
        : [h('span.muted', null, '発言との対応は記録されていません（このターンの操作）')]))
  }

  private stateLine(states: NodeStates | null, r: WorkflowRecord): HTMLElement {
    if (this.view === 'pinned' && this.side === 'before') return h('p.small.wf-state', null, '変更前の版：実行状態は表示しません')
    if (!states) return h('p.small.wf-state', null, r.target.kind === 'definition' ? '定義のため実行状態はありません' : '')
    if ('unavailable' in states) return h('p.small.wf-state', null, `実行状態：${states.unavailable === 'a definition has no execution state: it is not a run' ? '定義のため実行状態はありません' : `記録から再現できません（${states.unavailable}）`}`)
    return h('p.small.wf-state', null, this.view === 'current' ? `実行状態：現在の状態（${agoJa(states.at || new Date().toISOString())}の記録まで）` : `実行状態：記録時点（ランの記録 ${states.seq} 番目、${agoJa(states.at)}）の状態`)
  }

  private async draw(side: GraphSide, states: NodeStates | null) {
    const r = this.record!
    const g = this.graphs.get(r.id)
    const changes = g && !('error' in g) ? g.changes : null
    const { marks, edgeMarks } = this.view === 'pinned' ? marksOf(r, changes, this.side) : { marks: {}, edgeMarks: {} }
    const st = states && !('unavailable' in states) ? Object.fromEntries(Object.entries(states.nodes).filter(([id]) => id in side.workflow!.nodes).map(([id, s]) => [id, { state: s, label: STATE_JA[s] ?? s }])) : undefined
    const focus = [...Object.keys(marks), ...(this.node ? [this.node] : [])]
    const opts = { workflow: side.workflow, effective: side.effective ?? null, states: st, marks, edgeMarks, focus, selected: this.node, onSelect: (n: string | null) => { this.node = n; this.renderDetailOnly() } }
    this.host.hidden = false
    this.host.setAttribute('aria-label', `ワークフローのグラフ：${side.workflow!.name || r.workflow}。内容は下のノード一覧にもあります。`)
    try {
      const mount = await loadEmbed(this.o.api.embedUrl())
      if (this.record?.id !== r.id) return
      if (this.graph) this.graph.update(opts)
      else this.graph = mount(this.host, opts)
      this.graphError = null
    } catch (e) {
      const first = this.graphError === null
      this.graphError = (e as Error).message || 'unknown'
      this.host.hidden = true
      if (first) this.render()
    }
  }

  private selectNode(id: string) {
    this.node = id
    this.graph?.select(id)
    this.renderDetailOnly()
  }
  // The node list and the details change with a selection; the graph keeps its view.
  private renderDetailOnly() {
    const shown = this.shownSide()
    this.el.querySelector('.wf-nodes')?.replaceWith(this.nodeList(shown.side))
    this.el.querySelector('.wf-node')?.replaceWith(this.nodeDetail(shown.side, shown.states))
  }

  // Every node as text: the graph's accessible equivalent and its fallback.
  private nodeList(side: GraphSide | null): HTMLElement {
    const w = side?.available ? side.workflow : undefined
    if (!w) return h('div.wf-nodes')
    const r = this.record!
    const g = this.graphs.get(r.id)
    const { marks } = this.view === 'pinned' ? marksOf(r, g && !('error' in g) ? g.changes : null, this.side) : { marks: {} as Record<string, { label: string }> }
    const order = Object.keys(w.nodes)
    const into = (id: string) => w.edges.filter(e => e.to === id).map(e => w.nodes[e.from]?.name || e.from)
    return h('div.wf-nodes', null, h('h3', null, `ノード（${order.length}）`),
      h('ol', null, order.map(id => h('li', null, h('button.wf-node-btn', { type: 'button', 'aria-pressed': String(this.node === id), onclick: () => this.selectNode(id) },
        marks[id] ? h('span.wf-mark', null, `［${marks[id]!.label}］`) : null, w.nodes[id]!.name || id, h('span.muted', null, ` ${id}`),
        into(id).length ? h('span.muted', null, ` ← ${into(id).join('、')}`) : null)))))
  }

  private nodeDetail(side: GraphSide | null, states: NodeStates | null): HTMLElement {
    const id = this.node
    const n = id ? side?.workflow?.nodes[id] : undefined
    if (!id || !n) return h('div.wf-node', null, h('p.small.muted', null, 'ノードを選ぶと詳細が表示されます。'))
    const r = this.record!
    const about = messagesAbout(r, id, this.o.messages())
    const st = states && !('unavailable' in states) ? states.nodes[id] : undefined
    return h('div.wf-node', { role: 'region', 'aria-label': `ノード ${n.name || id} の詳細` }, h('h3', null, n.name || id),
      h('dl.facts', null,
        h('dt', null, 'ID'), h('dd', null, h('code', null, id)),
        h('dt', null, '種類'), h('dd', null, `${n.type}${n.activity ? `（議論の${n.activity}）` : ''}${n.workflow ? ` → ${n.project ? `${n.project}/` : ''}${n.workflow}` : ''}`),
        st ? h('dt', null, '状態') : null, st ? h('dd', null, STATE_JA[st] ?? st) : null,
        h('dt', null, '説明'), h('dd', null, h('div.wf-desc', null, n.description || '—'))),
      h('p.small', null, about.length ? '記録されている関連発言：' : 'このノードについて記録された発言はありません。', ...about.map(m => h('button.cite', { type: 'button', onclick: () => this.o.jump(m) }, `#${m}`))))
  }
}
