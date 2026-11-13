// Workflows beside a conversation's speech (argue p4 ex3; WFE
// docs/conversations.md *Workflows in a conversation*), as pure functions: where
// each record WFE keeps is shown, how its relation, version and change read,
// and what the graph marks. WFE's records are the authority: a record is
// shown under a message only when WFE names that message; one of the same
// turn (the same attempt) is shown with that turn's speech as the turn's;
// one with neither stands alone as a recorded operation. Nothing is placed
// by time proximity, and nothing is said about a version that WFE could not
// read.

import type { Message, WorkflowChanges, WorkflowRecord, WorkflowVersion } from './api.ts'

export const RELATION_JA: Record<string, string> = { referenced: '参照', created: '作成', edited: '編集', executed: '実行' }
export const STATE_JA: Record<string, string> = { pending: '未着手', ready: '着手可能', blocked: '待ち', running: '実行中', waiting: '待機中', completed: '完了', failed: '失敗', cancelled: '中止' }
const PROP_JA: Record<string, string> = { type: '種類', name: '名前', description: '説明', repositories: 'リポジトリ', workflow: '委任先', project: '委任先プロジェクト', accepts: '受け入れ', confirms: '確認', activity: '議論での役割' }
const FIELD_JA: Record<string, string> = { intent: '目的', documentation: '文書の方針', execution: '実行設定', intake: '受付', repositories: 'リポジトリ', name: '名前' }

export type Placement = { kind: 'message'; message: number } | { kind: 'turn'; message: number } | { kind: 'alone' }

// Where each record is shown. `message`: WFE names that message (every one
// it names gets the card); `turn`: no message is named, but the record's
// attempt spoke — it is shown with that turn's first message, as the turn's
// operation; `alone`: neither — a recorded operation of its own.
export function placementOf(r: WorkflowRecord, messages: Message[]): Placement[] {
  const ids = new Set(messages.map(m => m.id))
  const named = r.messages.filter(n => ids.has(n))
  if (named.length) return named.map(message => ({ kind: 'message', message }))
  const same = r.attempt ? messages.find(m => m.attempt === r.attempt && (m.run === r.run || m.run === r.origin)) : undefined
  return same ? [{ kind: 'turn', message: same.id }] : [{ kind: 'alone' }]
}

export interface Placed { under: Map<number, { linked: WorkflowRecord[]; turn: WorkflowRecord[] }>; alone: WorkflowRecord[][] }
// Records under each message, and the stand-alone ones grouped by turn
// (their attempt, else each alone), in WFE's order.
export function place(records: WorkflowRecord[], messages: Message[]): Placed {
  const under = new Map<number, { linked: WorkflowRecord[]; turn: WorkflowRecord[] }>()
  const groups = new Map<string, WorkflowRecord[]>()
  for (const r of records) {
    for (const p of placementOf(r, messages)) {
      if (p.kind === 'alone') { const k = r.attempt ? `a:${r.attempt}` : `r:${r.id}`; groups.set(k, [...(groups.get(k) ?? []), r]); continue }
      const slot = under.get(p.message) ?? { linked: [], turn: [] }
      slot[p.kind === 'message' ? 'linked' : 'turn'].push(r)
      under.set(p.message, slot)
    }
  }
  return { under, alone: [...groups.values()] }
}

export const isProgression = (r: WorkflowRecord) => r.role === 'progression'
// When the operation happened: the version's own time (a revision's
// adjustment, a run's creation, the moment WFE read a definition); a record
// derived later from history is recorded later than that.
export const opTime = (r: WorkflowRecord) => r.after?.at ?? r.at

export function versionJa(v: WorkflowVersion | null): string {
  if (!v) return '版の記録なし'
  if (v.kind === 'draft') return '下書き（未コミット）'
  if (v.kind === 'committed') return `コミット ${v.commit?.slice(0, 7) ?? ''}`.trim()
  return `改訂 ${v.revision ?? '?'}`
}
export const targetJa = (r: WorkflowRecord) => r.target.kind === 'run' ? 'ラン（実行）' : '定義'
export const evidenceJa = (r: WorkflowRecord) => r.evidence === 'claim' ? '参照として登録' : r.evidence === 'backfill' ? '過去の記録から補完' : '操作の記録'

const quote = (s: string) => `「${s.length > 24 ? `${s.slice(0, 24)}…` : s}」`
const names = (xs: { name: string }[], verb: string) => xs.length <= 2 ? `${xs.map(x => quote(x.name)).join('と')}を${verb}` : `ノード${xs.length}件を${verb}`

// A short factual line for a card: what the change was, from WFE's
// comparison only (names when few, counts when many); a layout-only change
// says so. Null when there is nothing to say.
export function changeSummary(r: WorkflowRecord, c: WorkflowChanges | null = r.changes): string | null {
  if (r.relation !== 'edited') return null
  if (!c) return r.before ? '変更前または変更後の版が読めないため、変更点は示せません' : '変更前の版は記録されていません'
  const parts: string[] = []
  if (c.added.length) parts.push(names(c.added, '追加'))
  if (c.removed.length) parts.push(names(c.removed, '削除'))
  if (c.changed.length) parts.push(c.changed.length <= 2 ? c.changed.map(n => `${quote(n.name)}の${n.props.map(p => PROP_JA[p.prop] ?? p.prop).join('・')}を変更`).join('、') : `ノード${c.changed.length}件を変更`)
  const edges = (c.edgesAdded.length ? [`接続${c.edgesAdded.length}件を追加`] : []).concat(c.edgesRemoved.length ? [`接続${c.edgesRemoved.length}件を削除`] : [])
  if (!c.added.length && !c.removed.length) parts.push(...edges)
  if (c.fields.length) parts.push(`${c.fields.map(f => FIELD_JA[f.field] ?? f.field).join('・')}を変更`)
  if (!parts.length) return c.restyled.length ? '配置・見た目のみの変更（動作は同じ）' : '内容の変更はありません'
  return parts.join('、')
}

// The change as a list for readers: each node and edge by name, each
// property before and after; never by colour.
export interface ChangeLine { sign: '＋' | '－' | '～' | '・'; text: string; node?: string; detail?: string }
export function changeLines(c: WorkflowChanges, nameOf: (id: string) => string = id => id): ChangeLine[] {
  const v = (x: unknown) => x === null || x === undefined || x === '' ? '（なし）' : typeof x === 'string' ? (x.length > 160 ? `${x.slice(0, 160)}…` : x) : JSON.stringify(x)
  return [
    ...c.added.map(n => ({ sign: '＋' as const, text: `追加：${n.name}（${n.id}）`, node: n.id })),
    ...c.removed.map(n => ({ sign: '－' as const, text: `削除：${n.name}（${n.id}）`, node: n.id })),
    ...c.changed.map(n => ({ sign: '～' as const, text: `変更：${n.name}（${n.id}）— ${n.props.map(p => PROP_JA[p.prop] ?? p.prop).join('・')}`, node: n.id, detail: n.props.map(p => `${PROP_JA[p.prop] ?? p.prop}：${v(p.before)} → ${v(p.after)}`).join('\n') })),
    ...c.edgesAdded.map(([a, b]) => ({ sign: '＋' as const, text: `接続を追加：${nameOf(a)} → ${nameOf(b)}` })),
    ...c.edgesRemoved.map(([a, b]) => ({ sign: '－' as const, text: `接続を削除：${nameOf(a)} → ${nameOf(b)}` })),
    ...c.fields.map(f => ({ sign: '～' as const, text: `${FIELD_JA[f.field] ?? f.field}を変更`, detail: `${v(f.before)} → ${v(f.after)}` })),
    ...c.restyled.map(n => ({ sign: '・' as const, text: `見た目のみ：${n.name}（${[...n.style.map(() => '色・アイコン'), ...(n.moved ? ['位置'] : [])].join('・')}）`, node: n.id })),
    ...(c.generated.added.length || c.generated.removed.length ? [{ sign: '・' as const, text: `自動生成の手順：${c.generated.added.length ? `${c.generated.added.length}件増` : ''}${c.generated.removed.length ? `${c.generated.removed.length}件減` : ''}` }] : []),
  ]
}

export type Mark = { kind: 'added' | 'changed' | 'removed' | 'selected'; label: string }
// What the graph marks: after an edit, the added and changed nodes and
// connections; before it, the removed ones and what changed; otherwise the
// nodes the record singles out.
export function marksOf(r: WorkflowRecord, c: WorkflowChanges | null, side: 'after' | 'before'): { marks: Record<string, Mark>; edgeMarks: Record<string, { kind: 'added' | 'removed'; label: string }> } {
  const marks: Record<string, Mark> = {}, edgeMarks: Record<string, { kind: 'added' | 'removed'; label: string }> = {}
  if (c && side === 'after') {
    for (const n of c.added) marks[n.id] = { kind: 'added', label: '追加' }
    for (const n of c.changed) marks[n.id] = { kind: 'changed', label: '変更' }
    for (const [a, b] of c.edgesAdded) edgeMarks[`${a}\u0000${b}`] = { kind: 'added', label: '追加した接続' }
  } else if (c && side === 'before') {
    for (const n of c.removed) marks[n.id] = { kind: 'removed', label: '削除' }
    for (const n of c.changed) marks[n.id] = { kind: 'changed', label: '変更前' }
    for (const [a, b] of c.edgesRemoved) edgeMarks[`${a}\u0000${b}`] = { kind: 'removed', label: '削除した接続' }
  }
  if (r.relation !== 'edited') for (const n of r.nodes) marks[n] ??= { kind: 'selected', label: r.relation === 'executed' ? '委任元' : '注目' }
  return { marks, edgeMarks }
}

// Messages WFE recorded about a node: spoken for that node of the record's
// run (a message's `node`), or named by the record when it singles the node
// out. No message is related to a node by being in the same run.
export function messagesAbout(r: WorkflowRecord, node: string, messages: Message[]): number[] {
  const run = r.target.kind === 'run' ? r.target.run : null
  const spoken = run ? messages.filter(m => m.node === node && m.run === run).map(m => m.id) : []
  const named = r.nodes.includes(node) ? r.messages : []
  return [...new Set([...spoken, ...named])].sort((a, b) => a - b)
}

// WFE's reasons for an unavailable version, in the readers' words; an
// unknown reason is shown as WFE wrote it.
const REASONS: [RegExp, string][] = [
  [/draft was not captured/, '下書きの内容が記録されていません'],
  [/digest mismatch/, '見つかった内容が記録された版と一致しません'],
  [/not readable here|source is gone/, '記録元が読めず、内容の写しもありません'],
  [/does not parse/, '記録された版を読み取れません'],
  [/no version was recorded/, '版が記録されていません'],
  [/too large/, '大きすぎて表示できません'],
]
export const reasonJa = (r: string | null | undefined) => !r ? '記録がありません' : REASONS.find(([re]) => re.test(r))?.[1] ?? r
