import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ConversationView, LinkedRun, Message, Participant, Request } from '../src/api.ts'
import { addressable, archiveWords, handoffs, invitable, invitationLines, merge, partnerOf, reached, recipients, speakerOf, syntheses, titleFrom, TITLE_GRAPHEMES, waiting, work } from '../src/conversation.ts'

const msg = (o: Partial<Message> & { id: number }): Message => ({ role: 'agent', author: 'forge-agent', participant: 'forge', text: 'x', at: '2026-10-20T00:00:00Z', via: null, re: [], kind: 'reply', run: null, runUrl: null, attempt: null, question: null, invitation: null, addressed: [], ...o })
const inv = (o: Partial<Request> & { id: number }): Request => ({ participant: 'forge', target: 'forge/discuss', question: 'q', source: [1], by: 'iwaag', byRun: null, awaitedBy: null, horizon: 1, state: 'started', late: false, run: null, runUrl: null, error: null, tries: 1, created: '', updated: '', answeredBy: null, deliveredTo: null, instruct: false, role: 'discuss', receipt: null, held: null, ...o })
const run = (key: string, o: Partial<LinkedRun> = {}): LinkedRun => { const [workspace, workflow, r] = key.split('/') as [string, string, string]; return { key, workspace, workflow, run: r, relation: 'invitation 1', url: null, files: null, situation: 'executing', execution: 'in-progress', title: null, waiting: [], status: { state: 'Working', label: 'Working', reason: '', text: 'Working', tone: 'busy' }, presentations: [], ...o } }
const FAC = { id: 1, workspace: 'ponderer', workflow: 'conduct', state: 'active' as const, brief: 1, horizon: 0, by: 'iwaag', by_run: null, at: '', ended_at: null, ended_by: null, end_note: null, note: '' }
const view = (o: Partial<ConversationView> & { mode?: 'direct' | 'group' | 'facilitated'; defaultTo?: string | null } = {}): ConversationView => {
  const { mode = 'facilitated', defaultTo = null, ...rest } = o
  return {
    person: 'iwaag', conversation: { id: 'd1', title: 't', created: '', updated: '', state: 'open', by: 'iwaag', origin: 'conversation', category: 'conversation', displayTitle: null, defaultTo, mode, conductor: null, requester: null, facilitation: mode === 'facilitated' ? FAC : null },
    facilitations: [], overview: null, overviews: [], brief: null, meta: [], status: { room: 'open', working: 0, owed: 0, awaiting: [], failed: [], held: [], continuations: [] },
    members: [{ participant: 'iwaag', kind: 'person', workspace: null, workflow: null, since: '', by: 'iwaag' }, { participant: 'ponderer', kind: 'project', workspace: 'ponderer', workflow: null, since: '', by: 'iwaag' }, { participant: 'forge', kind: 'project', workspace: 'forge', workflow: null, since: '', by: 'iwaag' }],
    membership: [], messages: [], requests: [], links: [], runs: [], asking: [], horizon: { message: 0, link: 0, membership: 0, event: 0 },
    archive: { state: 'never', live: { message: 0, link: 0, membership: 0, event: 0 }, published: null, error: null, tries: 0, attempted: null, repository: null, path: 'conversations/d1' }, ...rest,
  }
}

test('the speaker is the participant WFE recorded; the person addresses the projects, never a person', () => {
  assert.equal(speakerOf(msg({ id: 1, participant: 'archsage', author: 'archsage-agent' })), 'archsage')
  assert.equal(speakerOf(msg({ id: 2, role: 'person', participant: 'iwaag', author: 'iwaag' })), 'iwaag')
  assert.deepEqual(addressable(view()).map(m => m.participant), ['ponderer', 'forge'])
  // argue p4 ex1: a member WFE no longer lists (a retired project) is not offered.
  assert.deepEqual(addressable(view(), [{ participant: 'ponderer' }]).map(m => m.participant), ['ponderer'])
})

test('invitations: waiting for a slot, working, and outcomes with their reason; a failed one is never hidden', () => {
  const v = view({
    requests: [inv({ id: 1, run: 'forge/discuss/run-001' }), inv({ id: 2, run: 'forge/discuss/run-002' }), inv({ id: 3, state: 'failed', error: 'no workspace' }), inv({ id: 4, state: 'answered', answeredBy: 9, run: 'forge/discuss/run-003' })],
    runs: [run('forge/discuss/run-001'), run('forge/discuss/run-002', { situation: 'not-started', status: { state: 'Queued', label: 'Queued', reason: '', text: 'Queued', tone: 'waiting' } }), run('forge/discuss/run-003', { situation: 'completed' })],
    messages: [msg({ id: 9, invitation: 4 })],
  })
  assert.deepEqual(invitationLines(v).map(l => l.phase), ['working', 'waiting', 'failed', 'answered'])
  assert.equal(invitationLines(v)[3]!.answer?.id, 9)
})

test('a merge appends new messages and replaces the rest; syntheses and hand-offs are read apart from speech', () => {
  const a = view({ messages: [msg({ id: 1 })] })
  const b = view({ messages: [msg({ id: 2, kind: 'synthesis', participant: 'ponderer' })], requests: [inv({ id: 1 })], links: [{ id: 1, message: 2, run: 'forge/provide/run-1', relation: 'handoff', note: 'asset', by: 'ponderer-agent', supersedes: null }] })
  const m = merge(a, b)
  assert.deepEqual(m.messages.map(x => x.id), [1, 2])
  assert.equal(m.requests.length, 1)
  assert.deepEqual(syntheses(m).map(x => x.id), [2])
  assert.deepEqual(handoffs(m).map(x => x.run), ['forge/provide/run-1'])
})

test('whom the person\'s message reached is WFE\'s record; the archive is said as it is', () => {
  const p = msg({ id: 5, role: 'person', participant: 'iwaag', author: 'iwaag', addressed: ['forge'] })
  const v = view({ messages: [p], requests: [inv({ id: 1, source: [5] }), inv({ id: 2, source: [5], byRun: 'ponderer/conduct/run-1' })] })
  assert.deepEqual(reached(v, p).map(i => i.id), [1], 'the facilitator\'s own invitations are not the person\'s reach')
  const h = { message: 5, link: 0, membership: 0, event: 0 }
  assert.match(archiveWords(view({ archive: { state: 'current', live: h, published: { commit: 'abcdef1234', horizon: h, at: null, url: null }, error: null, tries: 0, attempted: null, repository: null, path: 'conversations/d1' } })).text, /through #5 \(abcdef1\)/)
  assert.equal(archiveWords(view({ archive: { state: 'failed', live: h, published: null, error: 'push failed', tries: 2, attempted: null, repository: null, path: 'conversations/d1' } })).tone, 'bad')
  // argue p4 ex1: a record verified in another repository is never said to be current.
  const u = archiveWords(view({ archive: { state: 'unverified', live: h, published: { commit: 'abcdef1234', horizon: h, at: null, url: null, destination: 'http://g/developer/pj-example' }, error: null, tries: 0, attempted: null, repository: 'http://g/developer/pj-ponderer', path: 'conversations/d1' } }))
  assert.equal(u.tone, 'busy')
  assert.match(u.text, /in http:\/\/g\/developer\/pj-example; not yet checked/)
})

// argue p4: the conductor's progress is read from WFE's activities.
test('progress: waiting activities with their invitations, decisions newest first, words for each activity', async () => {
  const { pendingActivities, decisions, activityWords, conductorOf } = await import('../src/conversation.ts')
  const base = { attempt: null, sources: [] as number[], message: null, question: null, awaits: null, invitations: [] as number[], decision: null, obligations: null, outcome: null, created: '2026-10-21T00:00:00Z', updated: '2026-10-21T00:00:00Z' }
  const v = {
    person: 'Pat', conversation: { id: 'd', title: 't', created: '', updated: '', state: 'open', by: 'Pat', conductor: 'ponderer/conduct/run-001', requester: { kind: 'person', id: 'Pat' } },
    activities: [
      { ...base, id: 1, run: 'ponderer/conduct/run-001', node: 'ponder', kind: 'ponder', state: 'completed', text: 'Facts first.', sources: [1], decision: { next: [{ activity: 'ask', node: 'facts' }], revision: 'r2' } },
      { ...base, id: 2, run: 'ponderer/conduct/run-001', node: 'facts', kind: 'ask', state: 'waiting', text: 'Facts?', invitations: [2, 3] },
      { ...base, id: 3, run: 'ponderer/conduct/run-001', node: 'next', kind: 'ponder', state: 'completed', text: 'Then decide.' },
    ],
    requests: [{ id: 2, participant: 'forge', state: 'answered', answeredBy: 5 }, { id: 3, participant: 'sage', state: 'started', answeredBy: null }],
    runs: [{ key: 'ponderer/conduct/run-001', url: 'http://x/run' }], members: [], membership: [], messages: [], links: [], asking: [], horizon: { message: 5, link: 0, membership: 0, event: 0 }, archive: {},
  } as never
  const p = pendingActivities(v)
  assert.equal(p.length, 1)
  assert.deepEqual([p[0]!.answered, p[0]!.open], [1, 1])
  assert.deepEqual(decisions(v).map(a => a.id), [3, 1])
  assert.equal(activityWords(p[0]!.activity, x => x, v), 'asks forge (answered #5), sage (started)')
  assert.match(activityWords(decisions(v)[1]!, x => x, v), /decided: Facts first\. → next ask facts/)
  assert.equal(conductorOf(v)!.linked!.url, 'http://x/run')
  assert.deepEqual(pendingActivities({ ...(v as object), activities: undefined } as never), [], 'an older WFE without activities shows none')
})

// challenge p2: one room, whatever its shape; whom words reach is shown before sending.
test('whom the next words reach: chosen, the run whose question is answered, the conductor while it leads, the default, else nobody', () => {
  const none = new Set<string>()
  const q = msg({ id: 7, kind: 'question', question: 'q1', participant: 'forge', run: 'forge/discuss/run-001' })
  const led = view({ messages: [q], asking: [7] })
  assert.deepEqual(recipients(led, { to: new Set(['forge']), replying: null, facilitator: 'ponderer' }), { kind: 'chosen', to: ['forge'] })
  assert.deepEqual(recipients(led, { to: none, replying: 7, facilitator: 'ponderer' }), { kind: 'answer', to: 'forge', message: 7 })
  assert.deepEqual(recipients(led, { to: none, replying: null, facilitator: 'ponderer' }), { kind: 'conductor', to: 'ponderer' })
  const direct = view({ mode: 'direct', defaultTo: 'forge', members: [{ participant: 'iwaag', kind: 'person', workspace: null, workflow: null, since: '', by: 'iwaag' }, { participant: 'forge', kind: 'project', workspace: 'forge', workflow: null, since: '', by: 'iwaag' }] })
  assert.deepEqual(recipients(direct, { to: none, replying: null, facilitator: 'ponderer' }), { kind: 'default', to: 'forge' })
  assert.deepEqual(recipients(direct, { to: none, replying: null, facilitator: 'ponderer', lead: true }), { kind: 'conductor', to: 'ponderer' }, 'asking ponderer to lead')
  assert.equal(partnerOf(direct), 'forge')
  const group = view({ mode: 'group' })
  assert.deepEqual(recipients(group, { to: none, replying: null, facilitator: 'ponderer' }), { kind: 'none' })
  assert.equal(partnerOf(group), null)
  assert.deepEqual(recipients(null, { to: none, replying: null, facilitator: 'ponderer', partner: 'front' }), { kind: 'default', to: 'front' }, 'a new one-to-one room')
})

test('invitable projects, work under way and messages still waiting are read from WFE\'s records', () => {
  const part = (participant: string, kind: 'project' | 'facilitator' = 'project'): Participant => ({ participant, kind, converse: 'converse', discuss: 'discuss', target: `${participant}/converse`, workspace: participant, workflow: 'converse', project: null, projectName: null, workflowName: null, intent: null, agent: null, state: 'available', problem: null })
  assert.deepEqual(invitable(view(), [part('forge'), part('archsage'), part('ponderer', 'facilitator')]).map(p => p.participant), ['archsage'])
  const p = msg({ id: 1, role: 'person', participant: 'iwaag', author: 'iwaag', requests: [1, 2] })
  const v = view({ messages: [p], requests: [inv({ id: 1, run: 'forge/discuss/run-001' }), inv({ id: 2, state: 'failed', error: 'no workflow', participant: 'archsage' })], runs: [run('forge/discuss/run-001'), run('forge/provide/run-002', { relation: 'new', situation: 'completed', execution: 'completed' })] })
  assert.deepEqual(waiting(v).map(w => [w.request.id, w.phase]), [[1, 'working'], [2, 'failed']])
  assert.deepEqual(work(v).map(r => r.key), ['forge/discuss/run-001', 'forge/provide/run-002'], 'unfinished first')
})

// challenge p4: a new room is named by the person's first words.
test('a room is titled from the first nonempty line of the wish, whitespace collapsed', () => {
  assert.equal(titleFrom('\n  \n\t会議室の見た目を　  変えたい  \n二行目は題名にならない'), '会議室の見た目を 変えたい')
  assert.equal(titleFrom('one line'), 'one line')
  assert.equal(titleFrom('   \n \n'), '', 'nothing to name (the composer sends nothing then)')
})
test('a long wish is shortened at a character boundary, never inside a character', () => {
  const ja = 'あ'.repeat(100)
  const t = titleFrom(ja)
  assert.equal([...t].length, TITLE_GRAPHEMES)
  assert.ok(t.endsWith('…') && t.startsWith('ああ'))
  const emoji = '👩‍👩‍👧 家族で遊べるゲームが欲しい '.repeat(10)
  const e = titleFrom(emoji)
  assert.ok(e.length <= 80, `fits WFE's original title (${e.length})`)
  assert.ok(e.endsWith('…'))
  for (const c of e) assert.notEqual(c.codePointAt(0)! >= 0xd800 && c.codePointAt(0)! <= 0xdfff, true, 'no lone surrogate')
  assert.ok(!/‍…$/.test(e) && !/👩‍👩…$/.test(e), 'a joined emoji is kept whole or left out')
  assert.equal(titleFrom('x'.repeat(60)), 'x'.repeat(60), 'exactly the limit is kept whole')
  assert.equal(titleFrom(`${'a'.repeat(70)} ${'b'.repeat(30)}`).length, 60)
})

// ---- workflow_editor p18: one conductor run per conversation --------------------------

test('p18: a conductor at rest reads as waiting for the next words, never as work under way or a request in progress', async () => {
  const { conductorWords, invitationLines, openRequests, underWay, isResting } = await import('../src/conversation.ts')
  assert.deepEqual(conductorWords({ state: 'listening', label: 'Idle', reason: '', text: 'Idle · Ready', tone: 'muted' }), { text: '待機中（次の発言で続きます）', tone: 'quiet' })
  assert.equal(conductorWords({ state: 'closed', label: 'Closed', reason: '', text: '', tone: 'done' }).text, '終了（会話を再開すると同じ進行が続きます）')
  assert.equal(conductorWords({ state: 'waiting', label: 'Waiting', reason: '', text: '', tone: 'waiting', waits: [{ kind: 'review' }] } as never).text, 'Human review待ち')
  const run = { key: 'ponderer/conduct/run-001', workspace: 'ponderer', workflow: 'conduct', run: 'run-001', relation: 'conductor', url: null, files: null, situation: 'awaiting-input', execution: 'idle', title: null, waiting: [], status: { state: 'listening', label: 'Idle', reason: '', text: 'Idle · Ready', tone: 'muted' }, presentations: [] }
  assert.ok(isResting(run))
  assert.equal(underWay(run), false)
  assert.equal(underWay({ ...run, situation: 'executing', execution: 'in-progress', status: { state: 'working', label: 'Working', reason: '', text: '', tone: 'working' } }), true)
  const v = { requests: [{ id: 2, participant: 'ponderer', state: 'started', run: run.key, answeredBy: null }], runs: [run], messages: [] } as never
  assert.deepEqual(invitationLines(v).map(l => l.phase), ['idle'])
  assert.equal(openRequests(v).length, 0, 'not counted as open')
})

test('p18: the latest stretch and those with open work are unfolded; a folded stretch reads in one line', async () => {
  const { unfolded, stretchLine, recipientWords } = await import('../src/conversation.ts')
  const node = (id: string, recipients: unknown[] = []) => ({ id, name: id, type: 'do', activity: 'ponder', state: 'completed', started: null, ended: null, outcome: null, wait: null, messages: [], topic: null, recipients, review: null })
  const p = { conductor: null, earlier: [], stretches: [
    { n: 0, at: 'a', topic: 'ロゴ', open: true, wake: null, nodes: [node('ponder'), node('ask-logo', [{ kind: 'ask', state: 'started', corrections: 0 }])] },
    { n: 1, at: 'b', topic: null, open: false, wake: { node: 'ponder-w1', events: ['i1'], messages: [12] }, nodes: [node('ponder-w1')] },
    { n: 2, at: 'c', topic: '音', open: false, wake: { node: 'ponder-w2', events: ['i2'], messages: [15] }, nodes: [node('ponder-w2')] },
  ] } as never
  assert.deepEqual([...unfolded(p)].sort(), [0, 2])
  assert.equal(stretchLine((p as { stretches: never[] }).stretches[1]), '第1段 · 1ステップ · #12 から')
  assert.equal(stretchLine((p as { stretches: never[] }).stretches[0]), '始まり「ロゴ」 · 2ステップ・依頼 1件')
  assert.equal(recipientWords({ state: 'correcting', corrections: 2 } as never), '修正中・同じ依頼先への修正 2回')
})
