import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ConversationStatus, Overview } from '../src/api.ts'
import { actionWord, citedParts, closeReport, coverageOf, FILTER_WORDS, listParams, listState, needs, plain, statusWords, summaryOf, titleOf } from '../src/reading.ts'

const status = (o: Partial<ConversationStatus> = {}): ConversationStatus => ({ room: 'open', working: 0, owed: 0, awaiting: [], failed: [], held: [], continuations: [], ...o })
const overview = (o: Partial<Overview> = {}): Overview => ({ id: 1, author: 'ponderer-agent', run: 'ponderer/conduct/run-001', purpose: '来歴の置き場所を決める [#140]', outcome: null, unresolved: [], through: 146, sources: [140], note: '', at: '2026-10-21T00:00:00Z', after: 0, ...o })
const name = (ws: string) => ({ front: 'Front', forge: 'Forge', archsage: 'Archsage' } as Record<string, string>)[ws] ?? ws

test('the list\'s place round-trips through the address; the default leaves it bare', () => {
  assert.deepEqual(listState(new URLSearchParams('')), { view: 'conversation', filter: 'all', n: 20 })
  const s = listState(new URLSearchParams('list=check&state=open&n=40'))
  assert.deepEqual(s, { view: 'check', filter: 'open', n: 40 })
  assert.deepEqual(listParams(s), [['list', 'check'], ['state', 'open'], ['n', '40']])
  assert.deepEqual(listParams(listState(new URLSearchParams('list=bogus&state=x&n=-3'))), [])
})

test('a display title is shown only when one was recorded; the original is never cut by rules', () => {
  assert.equal(titleOf({ title: 'rtsでjevを取り入れたAI同士の対戦実験（argue p4: ponderer）', displayTitle: null }), 'rtsでjevを取り入れたAI同士の対戦実験（argue p4: ponderer）')
  assert.equal(titleOf({ title: 'x (trial 3)', displayTitle: '席の選び方（3回目）' }), '席の選び方（3回目）')
})

test('citations become links in the room and disappear from the list line', () => {
  assert.deepEqual(citedParts('結論は納品記録 [#142 #143]、未決 [#144]。'), [
    { kind: 'text', text: '結論は納品記録 ' }, { kind: 'cite', ids: [142, 143], text: '[#142 #143]' }, { kind: 'text', text: '、未決 ' }, { kind: 'cite', ids: [144], text: '[#144]' }, { kind: 'text', text: '。' }])
  assert.equal(plain('結論は納品記録 [#142 #143]、未決 [#144]。'), '結論は納品記録、未決。')
  assert.deepEqual(citedParts('issue #3 is text'), [{ kind: 'text', text: 'issue #3 is text' }])
})

test('the list line: the outcome, else the purpose; without an overview the brief labelled as the request; never an invented conclusion', () => {
  assert.deepEqual(summaryOf({ overview: overview({ outcome: '両方に置く [#144]' }), brief: null }), { label: '結論', text: '両方に置く', coverage: null })
  assert.deepEqual(summaryOf({ overview: overview(), brief: null }), { label: '目的', text: '来歴の置き場所を決める', coverage: null })
  assert.equal(summaryOf({ overview: overview({ after: 3 }), brief: null }).coverage, 'ここまでの要約・以降に発言3件')
  assert.deepEqual(summaryOf({ overview: null, brief: { message: 140, author: 'iwaag', participant: 'iwaag', text: 'Where should\nprovenance live?' } }), { label: '依頼文の抜粋', text: 'Where should provenance live?', coverage: null })
  assert.deepEqual(summaryOf({ overview: null, brief: null }), { label: null, text: '概要はまだありません。', coverage: null })
  assert.match(coverageOf(overview({ after: 2 })), /#146までを要約・以降に発言2件/)
  assert.match(coverageOf(overview()), /最新の発言まで/)
})

test('"あなたの返答待ち" only when the receiver is the person; an agent requester is named; a closed room still owes its work', () => {
  const you = status({ owed: 1, awaiting: [{ message: 12, question: 'q1', from: 'ponderer', receiver: { kind: 'person', id: 'iwaag', agent: null }, you: true }] })
  assert.deepEqual(statusWords(you, name).map(w => w.text), ['未終了', 'あなたの返答待ち'])
  const agent = status({ owed: 1, awaiting: [{ message: 12, question: 'q1', from: 'ponderer', receiver: { kind: 'run', id: 'front/converse/run-043', agent: 'front-agent' }, you: false }] })
  assert.deepEqual(statusWords(agent, name).map(w => w.text), ['未終了', 'Frontの返答待ち'])
  assert.equal(statusWords(agent, name).some(w => w.text.includes('あなた')), false)
  assert.deepEqual(needs(agent, name).map(n => [n.text, n.you]), [['Frontの返答待ち：pondererの質問（#12）', false]])
  const closed = status({ room: 'closed', working: 1, owed: 1 })
  assert.deepEqual(statusWords(closed, name).map(w => w.text), ['終了', '未完了の作業 1件'])
  assert.match(needs(closed, name)[0]!.text, /終了していますが、記録上の未完了の作業が1件/)
  const failed = status({ failed: [{ invitation: 15, participant: 'lowerpoly', error: 'no workflow "discuss"' }] })
  assert.deepEqual(statusWords(failed, name).map(w => [w.text, w.tone]), [['未終了', 'open'], ['失敗 1件', 'bad']])
  assert.equal(needs(status(), name).length, 0, 'nothing recorded: nothing claimed')
  assert.deepEqual(statusWords(status({ working: 2, owed: 2 }), name).map(w => w.text), ['未終了', '作業中 2件'])
})

// fix p2: open means nobody closed it; 待機中 only when nothing is recorded as
// under way, awaited, failed, stopped or held; a closed room keeps its work visible.
test('an idle open room reads 未終了・待機中, never 進行中; every specific indicator displaces 待機中; the filter says 未終了', () => {
  assert.deepEqual(statusWords(status(), name).map(w => [w.text, w.tone]), [['未終了', 'open'], ['待機中', 'quiet']])
  assert.equal(FILTER_WORDS.open, '未終了')
  const cases: [string, Partial<ConversationStatus>][] = [
    ['working', { working: 1, owed: 1 }],
    ['awaiting you', { owed: 1, awaiting: [{ message: 1, question: 'q1', from: 'forge', receiver: { kind: 'person', id: 'iwaag', agent: null }, you: true }] }],
    ['awaiting an agent', { owed: 1, awaiting: [{ message: 1, question: 'q1', from: 'forge', receiver: { kind: 'run', id: 'front/converse/run-1', agent: 'front-agent' }, you: false }] }],
    ['failed', { failed: [{ invitation: 1, participant: 'sage', error: 'x' }] }],
    ['stopped', { held: [{ run: 'forge/provide/run-1', situation: 'interrupted' }] }],
    ['held continuation', { continuations: [{ requests: [1], awaitedBy: 'ponderer/conduct/run-1', why: 'nobody facilitates' }] }],
  ]
  for (const [label, o] of cases) {
    const words = statusWords(status(o), name).map(w => w.text)
    assert.equal(words[0], '未終了', label)
    assert.ok(!words.includes('待機中') && !words.includes('進行中') && words.length >= 2, `${label}: ${words.join(' ')}`)
  }
  assert.deepEqual(statusWords(status({ held: [{ run: 'a/b/run-1', situation: 'stopped' }] }), name).map(w => w.text), ['未終了', '停止中の作業 1件'])
  // Closed: no 待機中; work still owed is said.
  assert.deepEqual(statusWords(status({ room: 'closed' }), name).map(w => w.text), ['終了'])
  assert.deepEqual(statusWords(status({ room: 'closed', working: 2, owed: 2 }), name).map(w => w.text), ['終了', '未完了の作業 2件'])
  for (const w of statusWords(status(), name)) assert.ok(!/進行中/.test(w.text))
})

test('closing several: each id is accounted for from WFE\'s answer; failures are named and stay to retry; nothing is called closed on the request alone', () => {
  const r = closeReport([
    { id: 'a', title: 'A', ok: true, already: false, withdrawn: 1, error: null },
    { id: 'b', title: 'B', ok: true, already: true, withdrawn: 0, error: null },
    { id: 'c', title: 'C', ok: false, already: false, withdrawn: 0, error: 'WFE answered 500' },
  ])
  assert.deepEqual([r.closed, r.already, r.failed], [1, 1, ['c']])
  assert.match(r.lines[0]!.text, /終了を記録しました：2件（うち1件はすでに終了していました）・未着手の依頼 1件を取り下げました/)
  assert.deepEqual(r.lines.slice(1).map(l => [l.tone, l.text]), [['bad', '終了できませんでした：「C」— WFE answered 500'], ['bad', '1件は選択されたままです。再試行できます。']])
  const none = closeReport([{ id: 'c', title: 'C', ok: false, already: false, withdrawn: 0, error: 'down' }])
  assert.deepEqual([none.closed, none.lines[0]!.tone], [0, 'bad'], 'no success line when nothing was closed')
  assert.deepEqual(closeReport([]).lines, [])
})

test('the row\'s action: answer when the person is awaited, continue when this browser has not shown the newest, else read', () => {
  const you = status({ awaiting: [{ message: 12, question: 'q1', from: 'forge', receiver: { kind: 'person', id: 'iwaag', agent: null }, you: true }] })
  assert.equal(actionWord({ status: you, newest: 12 }, 0), '返答する')
  assert.equal(actionWord({ status: status(), newest: 20 }, 15), '続きを読む')
  assert.equal(actionWord({ status: status(), newest: 20 }, 20), '開く')
  assert.equal(actionWord({ status: status(), newest: 20 }, 0), '開く', 'never opened here: nothing to continue')
})
