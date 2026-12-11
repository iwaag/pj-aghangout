import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ConversationRow, ConversationView, Review } from '../src/api.ts'
import { briefOf, hasWork, reviewsDue } from '../src/board.ts'

const name = (w: string) => w
const status = (o: Partial<ConversationRow['status']> = {}): ConversationRow['status'] => ({ room: 'open', working: 0, owed: 0, awaiting: [], failed: [], held: [], continuations: [], ...o })
const row = (o: Partial<ConversationRow['status']> = {}): ConversationRow => ({ id: 'c1', title: 't', displayTitle: null, category: 'conversation', created: '', updated: '', state: 'open', count: 1, newest: 1, members: [], participants: ['forge'], open: 0, mode: 'direct', defaultTo: 'forge', facilitation: null, overview: null, brief: null, status: status(o), last: { id: 1, at: '', role: 'agent', author: 'forge-agent', participant: 'forge', kind: 'question', text: 'which one?' } })
const review = (state: Review['state']): Review => ({ id: 'rv1', runKey: 'forge/provide/run-1', state, text: '', summary: 's', reviewer: null, prepared: { at: '', by: '' }, subjects: [], decision: null, page: 'http://x/r', api: 'api/x' })
const view = (o: Partial<ConversationView>): ConversationView => ({ messages: [], runs: [], requests: [], asking: [], reviews: [], activities: [], ...o } as unknown as ConversationView)

test('an open room with nothing recorded rests and asks nothing of the person', () => {
  const b = briefOf(row(), null, name)
  assert.equal(b.current.icon, 'idle'); assert.equal(b.human.kind, 'none'); assert.equal(b.wantsReply, false)
  assert.equal(hasWork(row()), false)
})
test('work under way is "now"; a failure shows even beside work', () => {
  assert.equal(briefOf(row({ working: 2, owed: 2 }), null, name).current.text, '作業中 2件')
  const b = briefOf(row({ working: 1, owed: 1, failed: [{ invitation: 1, participant: 'sage', error: 'nope' }] }), null, name)
  assert.equal(b.current.icon, 'working'); assert.match(b.current.detail ?? '', /失敗 1件/)
  assert.equal(briefOf(row({ failed: [{ invitation: 1, participant: 'sage', error: 'nope' }] }), null, name).current.icon, 'alert')
})
test('a question for the person is an answer to give, naming the question; another receiver is not the person\'s', () => {
  const you = { message: 7, question: 'q1', from: 'forge', receiver: { kind: 'person' as const, id: 'iwaag', agent: null }, you: true }
  const b = briefOf(row({ awaiting: [you], owed: 1 }), null, name)
  assert.equal(b.human.kind, 'answer'); assert.equal(b.human.kind === 'answer' && b.human.message, 7); assert.equal(b.wantsReply, true)
  const other = { ...you, receiver: { kind: 'run' as const, id: 'front/converse/run-1', agent: null }, you: false }
  const o = briefOf(row({ awaiting: [other], owed: 1 }), null, name)
  assert.equal(o.human.kind, 'none'); assert.match(o.current.text, /front/)
})
test('a pending human review is one button, ahead of an answer; a finished round is not', () => {
  const you = { message: 7, question: 'q1', from: 'forge', receiver: { kind: 'person' as const, id: 'iwaag', agent: null }, you: true }
  const b = briefOf(row({ awaiting: [you], owed: 2, working: 1 }), view({ reviews: [review('awaiting')] }), name)
  assert.equal(b.human.kind, 'review')
  assert.equal(reviewsDue(view({ reviews: [review('complete'), review('changes-requested'), review('cancelled')] })).length, 0)
  assert.equal(reviewsDue(view({ reviews: [review('reviewing')] })).length, 1)
  assert.equal(briefOf(row(), view({ reviews: [review('awaiting')] }), name).current.text, '結果ができました。Human review待ち')
})
test('the next action is the conductor\'s own record, never made up', () => {
  const v = view({ progression: { conductor: null, earlier: [], stretches: [{ n: 0, at: '', topic: null, open: true, wake: null, nodes: [{ id: 'a', name: '音を依頼', type: 'delegate', activity: 'ask', state: 'pending', started: null, ended: null, outcome: null, wait: null, messages: [], topic: null, recipients: [], review: null }] }] } })
  assert.match(briefOf(row({ working: 1, owed: 1 }), v, name).next.text, /音を依頼/)
  assert.equal(briefOf(row({ working: 1, owed: 1 }), view({}), name).next.text, '—')
})
test('work under way is said in 今 even while a review is pending; the review stays in あなた', () => {
  for (const state of ['reviewing', 'awaiting'] as const) {
    const b = briefOf(row({ working: 1, owed: 1 }), view({ reviews: [review(state)] }), name)
    assert.equal(b.current.icon, 'working'); assert.match(b.current.text, /^作業中 1件/)
    assert.equal(b.human.kind, 'review'); assert.equal(b.human.kind === 'review' && b.human.review.state, state)
  }
  // more reviews than workers no longer hides the work either
  assert.match(briefOf(row({ working: 1, owed: 1 }), view({ reviews: [review('reviewing'), review('awaiting')] }), name).current.text, /^作業中/)
})
test('a question is awaited only when WFE records one for the person (ask)', () => {
  assert.equal(briefOf(row(), null, name).ask, null)
  assert.equal(briefOf(row({ working: 1, owed: 1 }), view({ reviews: [review('reviewing')] }), name).ask, null)
  const you = { message: 7, question: 'q1', from: 'forge', receiver: { kind: 'person' as const, id: 'iwaag', agent: null }, you: true }
  const b = briefOf(row({ awaiting: [you], owed: 1 }), null, name)
  assert.equal(b.ask?.message, 7); assert.equal(b.ask?.question, 'which one?')
  // a review ahead of a question still leaves the question answerable
  assert.equal(briefOf(row({ awaiting: [you], owed: 2 }), view({ reviews: [review('awaiting')] }), name).ask?.message, 7)
})
