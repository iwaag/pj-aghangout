// The character dialogue renderer (argue p5, renderer/README.md): what it is
// given and what its voice depends on. No model is called here.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describe, prompt, type Request } from '../../renderer/render.ts'

const req = (o: Partial<Request> = {}): Request => ({
  schema: 'ag.dialogue-request.v1', language: 'ja', discussion: { id: 'd', title: 'The meeting room' },
  participants: { Pat: { kind: 'person', projectName: null }, forge: { kind: 'project', projectName: 'Forge (media assets)' }, argue: { kind: 'facilitator', projectName: null }, lowerpoly: { kind: 'project', projectName: 'Lowerpoly' } },
  target: { id: 3, role: 'agent', participant: 'forge', author: 'forge-agent', kind: 'reply', text: 'I would not composite markers.', re: [1], addressed: [] },
  context: [{ id: 1, role: 'person', participant: 'Pat', author: 'Pat', kind: 'message', text: 'What should the room show?', re: [], addressed: [] },
    { id: 2, role: 'agent', participant: 'argue', author: 'argue-agent', kind: 'reply', text: 'I asked forge.', re: [1], addressed: [] }],
  ...o,
})

test('a mapped speaker is given its character; others keep their names; the human is あなた', () => {
  const p = prompt(req())
  assert.match(p.user, /Speaker: Forge \(others call them ピーちゃん; they never call themselves that\)/)
  assert.match(p.user, /How they speak:/)
  assert.match(p.user, /#1 あなた \[message\]/)
  assert.match(p.user, /#2 argue \[reply, replying to #1\]/)
  assert.match(p.user, /- lowerpoly: Lowerpoly/)
  assert.match(p.system, /in Japanese/)
  assert.match(p.system, /Never upgrade a claim/)
})

test('an unmapped speaker speaks plainly; a ponderer line is given its lore and style', () => {
  assert.match(prompt(req({ target: { ...req().target, participant: 'lowerpoly' } })).user, /Speaker: Lowerpoly \(no character: speak plainly and politely\)/)
  const pon = prompt(req({ target: { ...req().target, participant: 'ponderer' }, participants: { ...req().participants, ponderer: { kind: 'facilitator', projectName: 'ponderer (discussions)' } } })).user
  assert.match(pon, /Speaker: Ponderer \(others call them ポン様; they never call themselves that\)/)
  assert.match(pon.split('---')[1]!, /Who they are/)
  assert.match(pon.split('---')[1]!, /How they speak/)
})

test('voices: each mapped participant has its own, unmapped ones share the neutral voice; an unknown language is refused', () => {
  const d = describe()
  assert.equal(d.participants.forge!.character, 'forge')
  assert.notEqual(d.participants.forge!.voice, d.participants.archsage!.voice)
  assert.notEqual(d.participants.ponderer!.voice, d.neutral, 'ponderer has its own voice')
  assert.ok(d.languages.includes('ja'))
  assert.throws(() => prompt(req({ language: 'xx' })), /not offered/)
})

test('the language check: Japanese needs kana or kanji, English has no kana', async () => {
  const { inLanguage } = await import('../../renderer/render.ts')
  assert.equal(inLanguage('グリッド重ね画像は出来た。', 'en'), false)
  assert.equal(inLanguage('The grid overlay is made (izakaya.jpg).', 'en'), true)
  assert.equal(inLanguage('The grid overlay is made.', 'ja'), false)
  assert.equal(inLanguage('出来た。', 'ja'), true)
})
