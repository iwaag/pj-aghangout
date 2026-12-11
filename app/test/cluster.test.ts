import { test } from 'node:test'
import assert from 'node:assert/strict'
import { account, isMain, isPerson, orderTasks, pendingLine, setPerson, setProjects, simpleState, inFlightProfiles, profilesWords, type RecurringTask } from '../src/clusterModel.ts'

const task = (o: Partial<RecurringTask>): RecurringTask => ({ id: 't', url: '', title: 't', objective: null, person: null, label: null, state: 'active', manifest: null, next: null, owner: null, phase: '', phase_text: '', open_cycle: null, live: null, work: [], delay: null, last_outcome: null, cycles: [], run: { on: false, settable: true, in_flight: null, then: '', finish_proposed: null }, ...o })

test('a labelled, paused task is a main task with its run/stop switch; only an ended one is not', () => {
  const labelled = task({ id: 'a', label: 'expo test bed', state: 'paused' })
  assert.equal(isMain(labelled), true)
  assert.equal(isMain(task({ id: 'b', state: 'ended' })), false)
  assert.equal(isMain(task({ id: 'c', label: 'x', state: 'ended' })), false)
  assert.deepEqual(orderTasks([task({ id: 'e', state: 'ended' }), labelled, task({ id: 'p' })]).map(t => t.id), ['a', 'p', 'e'])
})

test('any actor that is not an agent identity is the person; the listing\'s person is shown', () => {
  setProjects(['aghangout']); setPerson('iwaag')
  for (const w of ['iwaag', 'owner', 'someone']) assert.equal(isPerson(w), true)
  for (const w of ['signaller', 'ponderer', 'warden', 'curator', 'summoner', 'omni-agent', 'aghangout', 'forge-agent']) assert.equal(isPerson(w), false)
  const t = task({ person: 'stale-name', next: { kind: 'decision', who: 'iwaag', text: 'finish?' } })
  assert.equal(account(t, null, [], [], []).act, 'yes')
  assert.equal(account(task({ next: { kind: 'decision', who: 'ponderer' } }), null, [], [], []).act, 'no')
  setPerson(null)
})
test('a pending manifest and the free pace read in the owner\'s words', () => {
  const t = task({ manifest: { ref: 'm@v1', pending: 'v2 accepted, applies from cycle 5', accepted_latest: { version: 2 } }, next: { kind: 'free', cycle: 5, text: 'cycle 5 as soon as the cluster is free' } })
  assert.equal(pendingLine(t), 'v2 承認済み・サイクル 5 から適用')
  assert.equal(pendingLine(task({ manifest: { ref: 'm@v2' } })), null)
  assert.match(simpleState(t, [], [], [], [], Date.now()).reason ?? '', /空き次第/)
  assert.match(account(t, null, [], [], []).next, /空き次第/)
})

test('lookedLine: present, zero since, null, absent', async () => {
  const { lookedLine } = await import('../src/clusterModel.ts')
  const t = (o: object) => o as never
  assert.equal(lookedLine(t({})), null)
  assert.equal(lookedLine(t({ looked: null }))?.text, 'まだ確認していない')
  assert.equal(lookedLine(t({ looked: { through_cycle: 5, occasion: { label: '万博', ref: 'https://x.y/z' } }, since_looked: 2 }))?.text, 'サイクル 5 まで確認済み（万博）・その後 2 サイクル')
  assert.equal(lookedLine(t({ looked: { through_cycle: 5, occasion: { label: '万博', ref: 'nope' } }, since_looked: 0 }))?.ref, null)
  assert.match(lookedLine(t({ looked: { through_cycle: 5, occasion: { label: 'a' } }, since_looked: 0 }))!.text, /・その後なし$/)
})

import { summarize, rowBudget, type Span } from '../src/clusterModel.ts'
test('many narrow runs of one task become one summary with cycle numbers; a wide span stays its own; few nodes get more room', () => {
  const MIN = 60_000, toPx = (ms: number) => ms / MIN / 10 // 6 px per hour... 1 px per 10 min
  const measure = (t: string) => t.length * 8
  const mk = (i: number, len: number, o: Partial<Span['work']> = {}): Span => ({ work: { key: `k${i}`, label: 'vshooter · work', color: '#fff', kind: 'task', task: 'v', href: '', group: 'task:v', groupName: 'vshooter', cycle: 12 + i, ...o }, worker: 'bw', start: i * 12 * MIN, end: i * 12 * MIN + len * MIN, open: false, state: 'completed', attempts: [] })
  const narrow = Array.from({ length: 5 }, (_, i) => mk(i, 10))
  const out = summarize(narrow, toPx, measure)
  assert.equal(out.length, 1)
  assert.equal(out[0]!.work.label, 'vshooter · サイクル 12–16（5 件）')
  assert.equal(out[0]!.members!.length, 5)
  assert.equal(summarize(narrow.slice(0, 2), toPx, measure).length, 2) // too few to summarize
  const wide = mk(9, 10_000)
  assert.equal(summarize([...narrow, wide], toPx, measure).length, 2)
  assert.equal(summarize([...narrow.slice(0, 4), { ...narrow[4]!, start: 100_000 * MIN, end: 100_001 * MIN }], toPx, measure).length, 2) // a long gap splits the chain
  assert.ok(rowBudget(1).maxTracks === 8 && rowBudget(2).maxTracks > 4 && rowBudget(3).maxTracks === 4 && rowBudget(3).pitch === 36)
})

test('execution profiles read in words, and the cycle in flight only when it differs', () => {
  assert.equal(profilesWords(null), 'ワークフローの既定')
  assert.equal(profilesWords({ support: 'sonnet', projects: { vs: 'local' } }), '計画・指揮: sonnet / vs: local')
  const t = (cp: unknown, now: unknown) => ({ open_cycle: 4, profiles: now, cycles: [{ n: 4, profiles: cp }] }) as never
  assert.deepEqual(inFlightProfiles(t({ support: 'opus' }, { support: 'sonnet' })), { n: 4, words: '計画・指揮: opus' })
  assert.equal(inFlightProfiles(t({ support: 'opus' }, { support: 'opus' })), null)
  assert.deepEqual(inFlightProfiles(t(null, { support: 'opus' })), { n: 4, words: 'ワークフローの既定' })
})
