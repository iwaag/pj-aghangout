import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Message, WorkflowChanges, WorkflowRecord } from '../src/api.ts'
import { changeLines, changeSummary, marksOf, messagesAbout, opTime, place, placementOf, versionJa } from '../src/workflows.ts'

const msg = (o: Partial<Message> & { id: number }): Message => ({ role: 'agent', author: 'forge-agent', participant: 'forge', text: 'x', at: '2026-10-20T00:00:00Z', via: null, re: [], kind: 'reply', run: 'forge/discuss/run-001', runUrl: null, attempt: null, question: null, invitation: null, addressed: [], ...o })
const rec = (o: Partial<WorkflowRecord> & { id: number }): WorkflowRecord => ({
  relation: 'referenced', role: 'subject', project: 'forge', workflow: 'provide', target: { kind: 'definition', file: 'provide.yaml' }, after: { kind: 'draft', sha256: 'a', definitionDigest: null }, before: null, nodes: [], note: '', evidence: 'operation', operation: 'attach',
  messages: [], activity: null, invitation: null, run: 'forge/discuss/run-001', attempt: null, actor: 'forge-agent', origin: null, state: 'recorded', at: '2026-10-20T00:00:00Z',
  name: 'provide', available: true, unavailable: null, beforeAvailable: null, changes: null, preview: null, runUrl: null, editorUrl: null, ...o,
})
const changes = (o: Partial<WorkflowChanges> = {}): WorkflowChanges => ({ behavioural: true, added: [], removed: [], changed: [], restyled: [], edgesAdded: [], edgesRemoved: [], fields: [], generated: { added: [], removed: [] }, ...o })

test('a record is shown under the messages WFE names; else with its own turn\'s speech, as the turn\'s; else alone — never by time', () => {
  const ms = [msg({ id: 1, attempt: 'a1', at: '2026-10-20T00:00:00Z' }), msg({ id: 2, attempt: 'a2', at: '2026-10-20T00:05:00Z' })]
  assert.deepEqual(placementOf(rec({ id: 1, messages: [2] }), ms), [{ kind: 'message', message: 2 }])
  assert.deepEqual(placementOf(rec({ id: 2, attempt: 'a1' }), ms), [{ kind: 'turn', message: 1 }])
  assert.deepEqual(placementOf(rec({ id: 3, attempt: 'a9', at: '2026-10-20T00:04:59Z' }), ms), [{ kind: 'alone' }], 'a minute from #2 is not #2')
  assert.deepEqual(placementOf(rec({ id: 4, attempt: 'a1', run: 'sage/discuss/run-002' }), ms), [{ kind: 'alone' }], 'another run in an attempt of the same name is not that turn')
  assert.deepEqual(placementOf(rec({ id: 5, messages: [99] }), ms), [{ kind: 'alone' }], 'a message not here (yet) places nothing')
  const p = place([rec({ id: 1, messages: [2] }), rec({ id: 2, attempt: 'a1' }), rec({ id: 3, attempt: 'a9' }), rec({ id: 6, attempt: 'a9' })], ms)
  assert.deepEqual([p.under.get(2)?.linked.map(r => r.id), p.under.get(1)?.turn.map(r => r.id), p.alone.map(g => g.map(r => r.id))], [[1], [2], [[3, 6]]], 'operations of one silent turn are one row')
})

test('a card says what changed only from WFE\'s comparison: names when few, counts when many; layout-only says so; nothing is claimed when a version is missing', () => {
  assert.equal(changeSummary(rec({ id: 1, relation: 'edited', before: { kind: 'draft', sha256: 'b', definitionDigest: null } }), changes({ added: [{ id: 'review', name: '結果レビュー', type: 'talk' }] })), '「結果レビュー」を追加')
  assert.equal(changeSummary(rec({ id: 1, relation: 'edited' }), changes({ added: [1, 2, 3].map(i => ({ id: `n${i}`, name: `n${i}`, type: 'do' })) })), 'ノード3件を追加')
  assert.equal(changeSummary(rec({ id: 1, relation: 'edited' }), changes({ changed: [{ id: 'make', name: '画像を作る', props: [{ prop: 'description', before: 'a', after: 'b' }], style: [], moved: false }] })), '「画像を作る」の説明を変更')
  assert.equal(changeSummary(rec({ id: 1, relation: 'edited' }), changes({ behavioural: false, restyled: [{ id: 'make', name: 'm', props: [], style: [], moved: true }] })), '配置・見た目のみの変更（動作は同じ）')
  assert.match(changeSummary(rec({ id: 1, relation: 'edited', before: { kind: 'draft', sha256: 'b', definitionDigest: null } }), null)!, /変更点は示せません/)
  assert.equal(changeSummary(rec({ id: 1 })), null, 'a reference is not an edit')
  const lines = changeLines(changes({ removed: [{ id: 'old', name: '旧工程', type: 'do' }], edgesRemoved: [['a', 'b']], changed: [{ id: 'make', name: '画像を作る', props: [{ prop: 'name', before: '作る', after: '画像を作る' }], style: [], moved: false }] }), id => id.toUpperCase())
  assert.deepEqual(lines.map(l => [l.sign, l.text]), [['－', '削除：旧工程（old）'], ['～', '変更：画像を作る（make）— 名前'], ['－', '接続を削除：A → B']])
  assert.equal(lines[1]!.detail, '名前：作る → 画像を作る')
})

test('marks: after an edit the added and changed; before it the removed; a reference marks the nodes it singles out — every mark has words', () => {
  const c = changes({ added: [{ id: 'n', name: 'n', type: 'do' }], removed: [{ id: 'o', name: 'o', type: 'do' }], edgesAdded: [['a', 'n']], edgesRemoved: [['a', 'o']] })
  const e = rec({ id: 1, relation: 'edited' })
  assert.deepEqual(marksOf(e, c, 'after'), { marks: { n: { kind: 'added', label: '追加' } }, edgeMarks: { 'a\u0000n': { kind: 'added', label: '追加した接続' } } })
  assert.deepEqual(marksOf(e, c, 'before'), { marks: { o: { kind: 'removed', label: '削除' } }, edgeMarks: { 'a\u0000o': { kind: 'removed', label: '削除した接続' } } })
  assert.deepEqual(marksOf(rec({ id: 2, nodes: ['gather'] }), null, 'after').marks, { gather: { kind: 'selected', label: '注目' } })
})

test('messages about a node are the ones WFE recorded for it, not every message of the run', () => {
  const r = rec({ id: 1, target: { kind: 'run', run: 'ponderer/conduct/run-001' }, nodes: ['ask'], messages: [5] })
  const ms = [msg({ id: 3, run: 'ponderer/conduct/run-001', node: 'ask' }), msg({ id: 4, run: 'ponderer/conduct/run-001', node: 'other' }), msg({ id: 6, run: 'ponderer/conduct/run-002', node: 'ask' })]
  assert.deepEqual(messagesAbout(r, 'ask', ms), [3, 5])
  assert.deepEqual(messagesAbout(r, 'other', ms), [4])
  assert.deepEqual(messagesAbout(r, 'nothing', ms), [])
})

test('versions read as a draft, a commit or a run revision; never as published', () => {
  assert.equal(versionJa({ kind: 'draft', sha256: 'a', definitionDigest: null }), '下書き（未コミット）')
  assert.equal(versionJa({ kind: 'committed', sha256: 'a', definitionDigest: null, commit: '3f2a9c1d00' }), 'コミット 3f2a9c1')
  assert.equal(versionJa({ kind: 'revision', sha256: 'a', definitionDigest: null, revision: 'r2' }), '改訂 r2')
  assert.equal(versionJa(null), '版の記録なし')
})

test('an operation\'s time is its version\'s, not when a later pass recorded it', () => {
  assert.equal(opTime(rec({ id: 1, at: '2026-10-21T08:30:00Z', after: { kind: 'revision', at: '2026-10-21T02:00:00Z', sha256: 'a', definitionDigest: null } })), '2026-10-21T02:00:00Z')
  assert.equal(opTime(rec({ id: 2, at: '2026-10-21T08:30:00Z', after: null })), '2026-10-21T08:30:00Z')
})
