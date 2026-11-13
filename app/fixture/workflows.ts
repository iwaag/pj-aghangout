// A stand-in for WFE's workflow records of a discussion (WFE
// docs/discussions.md *Workflows in a discussion*, argue p4 ex3), for the
// fixture discussion `fx-workflows`. The records, versions and states are
// written here by hand, with a small comparison and layout of its own: what
// the page must handle, not WFE's logic. Cases:
//   - a reference under forge's message, singling out one node;
//   - a creation of a draft in the same turn as a message that names none
//     (shown as the turn's operation);
//   - an edit (a review node added, a description changed) under its message,
//     before and after; later the definition changes again (POST
//     /fixture/workflow-later), which must not move the recorded version;
//   - an execution of a delegated run with no message in its turn (a row of
//     its own), with node states at the request;
//   - the conductor's progression (two revisions, folded);
//   - two cards under one message: a 40-node graph with long Japanese labels,
//     and a version never captured (unavailable);
//   - a layout-only edit.
// The embeddable renderer is WFE's: AGHANGOUT_WFE_EMBED names its built file
// (agdevworld workflow_editor/dist/embed/graph.js); without it, or after
// POST /fixture/embed {off: true}, it is missing and the page must fall back
// to text.

type Node = { type: string; name: string; description: string; repositories: string[]; workflow?: string; project?: string; activity?: string }
export interface Wf { schema: string; id: string; name: string; intent: string; nodes: Record<string, Node>; edges: { from: string; to: string }[]; repositories: Record<string, { path: string; access: string }>; layout: { nodes: Record<string, { x: number; y: number }> }; documentation: { policy: string }; execution: { agent: string; profile: string; guides: string[] }; intake: { zulip: string }; approvals: Record<string, unknown> }
const wf = (id: string, name: string, nodes: Record<string, Partial<Node> & { name: string }>, edges: [string, string][], layout: Record<string, { x: number; y: number }> = {}): Wf => ({
  schema: 'ag.workflow.v2', id, name, intent: `${name}（fixture）`, documentation: { policy: 'manual' }, execution: { agent: 'forge-agent', profile: '', guides: [] }, intake: { zulip: '' }, approvals: {},
  repositories: { root: { path: '.', access: 'editable' } },
  nodes: Object.fromEntries(Object.entries(nodes).map(([k, n]) => [k, { type: 'do', description: '', repositories: [], ...n }])), edges: edges.map(([from, to]) => ({ from, to })), layout: { nodes: layout },
})
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T

const PROVIDE = wf('provide', '画像の手配', { gather: { type: 'study', name: '参考資料を集める', description: '依頼に合う参考画像を集める。' }, make: { name: '画像を作る', description: '画像を作る。' }, deliver: { name: '納品する', description: '依頼者に渡す。' } }, [['gather', 'make'], ['make', 'deliver']])
const REVIEW_BEFORE = (() => { const w = clone(PROVIDE); w.id = 'provide-review'; w.name = '画像の手配（レビューつき）'; return w })()
const REVIEW_AFTER = (() => { const w = clone(REVIEW_BEFORE); w.nodes.review = { type: 'talk', name: '結果レビュー', description: '依頼者に結果を見せて確かめる。', repositories: [] }; w.edges = [{ from: 'gather', to: 'make' }, { from: 'make', to: 'review' }, { from: 'review', to: 'deliver' }]; w.nodes.make.description = '画像を作り、レビューに出す。'; return w })()
const REVIEW_LATER = (() => { const w = clone(REVIEW_AFTER); w.nodes.publish = { type: 'do', name: '公開する', description: '共有領域に公開する。', repositories: [] }; w.edges.push({ from: 'deliver', to: 'publish' }); return w })()
const STYLED = (() => { const w = clone(REVIEW_AFTER); w.layout.nodes = { gather: { x: 40, y: 260 } }; return w })()
const CONDUCT = (n: number) => {
  const nodes: Record<string, Partial<Node> & { name: string }> = { ponder: { name: '判断', activity: 'ponder', description: 'Decide.' } }
  const edges: [string, string][] = []
  if (n >= 2) { nodes['ask-forge'] = { name: 'forgeに聞く', activity: 'ask', description: 'Ask forge.' }; nodes['ponder-after'] = { name: '判断（回答後）', activity: 'ponder', description: 'Decide again.' }; edges.push(['ponder', 'ask-forge'], ['ask-forge', 'ponder-after']) }
  if (n >= 3) { nodes.conclude = { name: '結論を伝える', activity: 'announce', description: 'Announce.' }; edges.push(['ponder-after', 'conclude']) }
  const w = wf('conduct', 'Conduct', nodes, edges); w.execution.agent = 'ponderer-agent'; return w
}
const BIG = (() => {
  const nodes: Record<string, Partial<Node> & { name: string }> = {}
  const edges: [string, string][] = []
  for (let i = 1; i <= 40; i++) {
    nodes[`step-${i}`] = { name: i % 7 === 0 ? `第${i}工程：参考資料と依頼文を照らし合わせ、足りない情報を依頼者に確かめてから次の工程に渡す（長い名前の確認）` : `第${i}工程`, description: `工程${i}の説明。` }
    if (i > 1) edges.push([`step-${i - (i % 5 === 1 ? 4 : 1)}`, `step-${i}`])
  }
  return wf('big-pipeline', '大きな制作手順（40工程）', nodes, edges)
})()

// ---- a small stand-in comparison and layout ------------------------------------------

function ranks(w: Wf) {
  const r = new Map<string, number>()
  const visit = (id: string): number => { if (r.has(id)) return r.get(id)!; r.set(id, 0); const v = Math.max(0, ...w.edges.filter(e => e.to === id).map(e => visit(e.from) + 1)); r.set(id, v); return v }
  for (const id of Object.keys(w.nodes)) visit(id)
  return r
}
function positions(w: Wf) {
  const r = ranks(w), rows = new Map<number, number>(), out = new Map<string, { x: number; y: number }>()
  for (const id of Object.keys(w.nodes)) { const k = r.get(id)!; const row = rows.get(k) ?? 0; rows.set(k, row + 1); out.set(id, w.layout.nodes[id] ?? { x: 40 + k * 300, y: 40 + row * 168 }) }
  return out
}
function compare(a: Wf, b: Wf) {
  const props = ['type', 'name', 'description', 'workflow', 'activity'] as const
  const key = (e: { from: string; to: string }) => `${e.from}>${e.to}`
  const changed = Object.keys(b.nodes).filter(id => id in a.nodes).map(id => ({ id, name: b.nodes[id]!.name, props: props.filter(p => (a.nodes[id]![p] ?? null) !== (b.nodes[id]![p] ?? null)).map(p => ({ prop: p, before: a.nodes[id]![p] ?? null, after: b.nodes[id]![p] ?? null })), style: [] as string[], moved: JSON.stringify(a.layout.nodes[id] ?? null) !== JSON.stringify(b.layout.nodes[id] ?? null) }))
  const ea = new Set(a.edges.map(key)), eb = new Set(b.edges.map(key))
  const behavioural = changed.some(c => c.props.length) || Object.keys(a.nodes).length !== Object.keys(b.nodes).length || [...ea].some(k => !eb.has(k)) || [...eb].some(k => !ea.has(k))
  return {
    behavioural,
    added: Object.keys(b.nodes).filter(id => !(id in a.nodes)).map(id => ({ id, name: b.nodes[id]!.name, type: b.nodes[id]!.type })),
    removed: Object.keys(a.nodes).filter(id => !(id in b.nodes)).map(id => ({ id, name: a.nodes[id]!.name, type: a.nodes[id]!.type })),
    changed: changed.filter(c => c.props.length), restyled: changed.filter(c => !c.props.length && c.moved),
    edgesAdded: [...eb].filter(k => !ea.has(k)).map(k => k.split('>') as [string, string]), edgesRemoved: [...ea].filter(k => !eb.has(k)).map(k => k.split('>') as [string, string]),
    fields: [], generated: { added: [], removed: [] },
  }
}
function preview(w: Wf, marks: Record<string, string>) {
  const p = positions(w)
  const nodes = Object.keys(w.nodes).map(id => ({ id, ...p.get(id)!, type: w.nodes[id]!.type, ...(marks[id] ? { mark: marks[id] } : {}) }))
  return { width: Math.max(...nodes.map(n => n.x + 240)) + 40, height: Math.max(...nodes.map(n => n.y + 128)) + 40, nodes, edges: w.edges.map(e => [e.from, e.to]), removed: [] }
}

// ---- the records ---------------------------------------------------------------------

interface Rec {
  id: number; relation: string; role: string; project: string; workflow: string; target: { kind: 'definition'; file: string } | { kind: 'run'; run: string }
  after: Wf | null; before: Wf | null; afterVersion: Record<string, unknown> | null; beforeVersion: Record<string, unknown> | null; nodes: string[]; note: string; evidence: string; operation: string
  messages: number[]; activity: number | null; invitation: number | null; run: string | null; attempt: string | null; actor: string; origin: string | null; state: string; at: string
  states?: Record<string, string>; current?: () => Wf | null
}
let later = false
let embedOff = false
export const fixtureControl = { later: () => { later = true }, embed: (off: boolean) => { embedOff = off }, embedOff: () => embedOff }
const sha = (n: number) => `${n.toString(16).padStart(4, '0')}${'ab12'.repeat(15)}`

export function workflowRecords(m: { forge: number; created: number; edit: number; announce: number; many: number }, at: (h: number) => string): Rec[] {
  const draft = (n: number, path: string) => ({ kind: 'draft', sha256: sha(n), definitionDigest: `sha256:${sha(n + 100)}`, path })
  const base = { evidence: 'operation', activity: null, invitation: 3, origin: null, state: 'recorded' }
  return [
    { ...base, id: 1, relation: 'referenced', role: 'subject', project: 'forge', workflow: 'provide', target: { kind: 'definition', file: 'provide.yaml' }, after: PROVIDE, before: null, afterVersion: { kind: 'committed', sha256: sha(1), definitionDigest: `sha256:${sha(101)}`, path: 'devdocs/workflows/provide.yaml', commit: '3f2a9c1d00000000000000000000000000000000' }, beforeVersion: null, nodes: ['gather'], note: '参考資料の集め方はこの手順の最初のノード', evidence: 'claim', operation: 'attach', messages: [m.forge], run: 'forge/discuss/run-012', attempt: 'att-f1', actor: 'forge-agent', at: at(3.9), current: () => PROVIDE },
    { ...base, id: 2, relation: 'created', role: 'subject', project: 'forge', workflow: 'provide-review', target: { kind: 'definition', file: 'provide-review.yaml' }, after: REVIEW_BEFORE, before: null, afterVersion: draft(2, 'devdocs/workflows/provide-review.yaml'), beforeVersion: null, nodes: [], note: '', operation: 'workflow.new', messages: [], run: 'forge/discuss/run-012', attempt: 'att-f2', actor: 'forge-agent', at: at(3.8), current: () => later ? REVIEW_LATER : REVIEW_AFTER },
    { ...base, id: 3, relation: 'edited', role: 'subject', project: 'forge', workflow: 'provide-review', target: { kind: 'definition', file: 'provide-review.yaml' }, after: REVIEW_AFTER, before: REVIEW_BEFORE, afterVersion: draft(3, 'devdocs/workflows/provide-review.yaml'), beforeVersion: draft(2, 'devdocs/workflows/provide-review.yaml'), nodes: ['review', 'make'], note: '', operation: 'workflow.save', messages: [m.edit], run: 'forge/discuss/run-012', attempt: 'att-f3', actor: 'forge-agent', at: at(3.6), current: () => later ? REVIEW_LATER : REVIEW_AFTER },
    { ...base, id: 4, relation: 'executed', role: 'subject', project: 'forge', workflow: 'provide-review', target: { kind: 'run', run: 'forge/provide-review/run-031' }, after: REVIEW_AFTER, before: null, afterVersion: { kind: 'revision', sha256: sha(3), definitionDigest: `sha256:${sha(103)}`, run: 'forge/provide-review/run-031', revision: 'r1', seq: 1, path: 'definition/provide-review.yaml' }, beforeVersion: null, nodes: ['make'], note: 'delegated from node make (d1)', operation: 'delegate.request:d1@7', messages: [], run: 'forge/discuss/run-012', attempt: 'att-f4', actor: 'forge-agent', at: at(3.4), states: { gather: 'pending', make: 'pending', review: 'pending', deliver: 'pending' }, current: () => REVIEW_AFTER },
    { ...base, id: 5, relation: 'edited', role: 'progression', project: 'ponderer', workflow: 'conduct', target: { kind: 'run', run: 'ponderer/conduct/run-020' }, after: CONDUCT(2), before: CONDUCT(1), afterVersion: { kind: 'revision', sha256: sha(5), definitionDigest: `sha256:${sha(105)}`, run: 'ponderer/conduct/run-020', revision: 'r2', seq: 4 }, beforeVersion: { kind: 'revision', sha256: sha(4), definitionDigest: `sha256:${sha(104)}`, run: 'ponderer/conduct/run-020', revision: 'r1', seq: 1 }, nodes: ['ask-forge', 'ponder-after'], note: 'forgeに手順を聞く', operation: 'run.adjust:r2@4', messages: [], activity: 11, invitation: 1, run: 'ponderer/conduct/run-020', attempt: 'att-p1', actor: 'ponderer-agent', at: at(4.2), states: { ponder: 'completed', 'ask-forge': 'pending', 'ponder-after': 'pending' }, current: () => CONDUCT(3) },
    { ...base, id: 6, relation: 'edited', role: 'progression', project: 'ponderer', workflow: 'conduct', target: { kind: 'run', run: 'ponderer/conduct/run-020' }, after: CONDUCT(3), before: CONDUCT(2), afterVersion: { kind: 'revision', sha256: sha(6), definitionDigest: `sha256:${sha(106)}`, run: 'ponderer/conduct/run-020', revision: 'r3', seq: 9 }, beforeVersion: { kind: 'revision', sha256: sha(5), definitionDigest: `sha256:${sha(105)}`, run: 'ponderer/conduct/run-020', revision: 'r2', seq: 4 }, nodes: ['conclude'], note: '結論を伝える', operation: 'run.adjust:r3@9', messages: [], activity: 12, invitation: 1, run: 'ponderer/conduct/run-020', attempt: 'att-p1', actor: 'ponderer-agent', at: at(4.1), states: { ponder: 'completed', 'ask-forge': 'waiting', 'ponder-after': 'pending', conclude: 'pending' }, current: () => CONDUCT(3) },
    { ...base, id: 7, relation: 'referenced', role: 'subject', project: 'forge', workflow: 'big-pipeline', target: { kind: 'definition', file: 'big-pipeline.yaml' }, after: BIG, before: null, afterVersion: draft(7, 'devdocs/workflows/big-pipeline.yaml'), beforeVersion: null, nodes: ['step-21', 'step-22'], note: '工程21と22で依頼者に確かめている', evidence: 'claim', operation: 'attach', messages: [m.many], run: 'forge/discuss/run-012', attempt: 'att-f5', actor: 'forge-agent', at: at(3.2), current: () => BIG },
    { ...base, id: 8, relation: 'referenced', role: 'subject', project: 'forge', workflow: 'old-draft', target: { kind: 'definition', file: 'old-draft.yaml' }, after: null, before: null, afterVersion: draft(8, 'devdocs/workflows/old-draft.yaml'), beforeVersion: null, nodes: [], note: '', evidence: 'backfill', operation: 'attach', messages: [m.many], run: 'forge/discuss/run-012', attempt: 'att-f5', actor: 'forge-agent', at: at(3.2), current: () => null },
    { ...base, id: 9, relation: 'edited', role: 'subject', project: 'forge', workflow: 'provide-review', target: { kind: 'definition', file: 'provide-review.yaml' }, after: STYLED, before: REVIEW_AFTER, afterVersion: draft(9, 'devdocs/workflows/provide-review.yaml'), beforeVersion: draft(3, 'devdocs/workflows/provide-review.yaml'), nodes: [], note: '配置を整えた', operation: 'workflow.save', messages: [m.many], run: 'forge/discuss/run-012', attempt: 'att-f5', actor: 'forge-agent', at: at(3.1), current: () => later ? REVIEW_LATER : REVIEW_AFTER },
  ].map(r => r as Rec)
}

// What WFE's list route returns for a record.
function listed(req: { headers: { host?: string } }, r: Rec) {
  const changes = r.relation === 'edited' && r.after && r.before ? compare(r.before, r.after) : null
  const marks: Record<string, string> = {}
  if (changes) { for (const n of changes.added) marks[n.id] = 'added'; for (const n of changes.changed) marks[n.id] = 'changed'; if (!changes.behavioural) for (const n of changes.restyled) marks[n.id] ??= 'changed' }
  for (const n of r.nodes) marks[n] ??= r.relation === 'edited' ? 'changed' : 'selected'
  const origin = `http://${req.headers.host}`
  if (changes && !changes.behavioural) { changes.restyled = changes.restyled.map(c => ({ ...c, moved: true })) }
  return {
    id: r.id, relation: r.relation, role: r.role, project: r.project, workflow: r.workflow, target: r.target, after: r.afterVersion, before: r.beforeVersion, nodes: r.nodes, note: r.note, evidence: r.evidence, operation: r.operation,
    messages: r.messages, activity: r.activity, invitation: r.invitation, run: r.run, attempt: r.attempt, actor: r.actor, origin: r.origin, state: r.state, at: r.at,
    name: r.after?.name ?? r.workflow, available: !!r.after, unavailable: r.after ? null : 'this draft was not captured', beforeAvailable: r.before ? true : null, changes, preview: r.after ? preview(r.after, marks) : null,
    runUrl: r.run ? `${origin}/wfe/#/ws/${r.run.split('/')[0]}/run/${r.run.split('/')[1]}/${r.run.split('/')[2]}` : null,
    editorUrl: r.target.kind === 'run' ? `${origin}/wfe/#/ws/${r.target.run.split('/')[0]}/run/${r.target.run.split('/')[1]}/${r.target.run.split('/')[2]}` : `${origin}/wfe/#/ws/${r.project}/wf/${r.target.file}`,
  }
}
const side = (v: Record<string, unknown> | null, w: Wf | null) => w ? { version: v, available: true, workflow: w, effective: null } : { version: v, available: false, unavailable: 'this draft was not captured' }

// GET …/workflows, …/workflows/<n>, …/workflows/<n>/current.
export function workflowRoute(req: { headers: { host?: string } }, recs: Rec[], rest: string[]): { status: number; body: unknown } {
  const [n, action] = rest
  if (!n) return { status: 200, body: { workflows: recs.map(r => listed(req, r)), horizon: { workflow: recs.length, workflowEvent: 0 } } }
  const r = recs.find(x => x.id === Number(n))
  if (!r) return { status: 404, body: { error: `no workflow record ${n}` } }
  if (!action) {
    const changes = r.relation === 'edited' && r.after && r.before ? compare(r.before, r.after) : null
    const state = r.target.kind === 'run' ? (r.states ? { basis: 'recorded', seq: (r.afterVersion?.seq as number) ?? 1, at: r.at, nodes: r.states } : { unavailable: 'the run\'s records are not readable here' }) : { unavailable: 'a definition has no execution state: it is not a run' }
    return { status: 200, body: { ref: listed(req, r), after: side(r.afterVersion, r.after), before: r.before ? side(r.beforeVersion, r.before) : null, changes, state, time: r.at, runUrl: null, editorUrl: listed(req, r).editorUrl } }
  }
  if (action === 'current') {
    const cur = r.current?.() ?? null
    if (!cur) return { status: 200, body: { ref: listed(req, r), current: { available: false, unavailable: `forge has no devdocs/workflows/${r.workflow}.yaml now` } } }
    const same = JSON.stringify(cur) === JSON.stringify(r.after)
    const state = r.target.kind === 'run' ? { basis: 'recorded', seq: 20, at: new Date().toISOString(), nodes: Object.fromEntries(Object.keys(cur.nodes).map(id => [id, id === 'gather' ? 'completed' : 'running'])) } : { unavailable: 'a definition has no execution state: it is not a run' }
    return { status: 200, body: { ref: listed(req, r), current: { available: true, version: { kind: 'draft', sha256: sha(same ? 3 : 99), definitionDigest: null }, workflow: cur, effective: null, state, same, at: new Date().toISOString() }, editorUrl: listed(req, r).editorUrl } }
  }
  return { status: 404, body: { error: 'not found' } }
}
