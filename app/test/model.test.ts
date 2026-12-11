import { test } from 'node:test'
import assert from 'node:assert/strict'
import { characterOf, initials } from '../src/characters.ts'
import { place, reveal, segments, step, unseenAfter } from '../src/model.ts'
import { newConversationId } from '../src/api.ts'

const msg = (o: { id: number }) => o
test('links become openable; sentence punctuation stays text; markdown links keep their label', () => {
  assert.deepEqual(segments('See http://h/a?x=1. Then [the run](http://h/run) and (http://h/b).'), [
    { kind: 'text', text: 'See ' }, { kind: 'link', text: 'http://h/a?x=1', href: 'http://h/a?x=1' }, { kind: 'text', text: '. Then ' },
    { kind: 'link', text: 'the run', href: 'http://h/run' }, { kind: 'text', text: ' and (' }, { kind: 'link', text: 'http://h/b', href: 'http://h/b' }, { kind: 'text', text: ').' },
  ])
  assert.deepEqual(segments('no links here'), [{ kind: 'text', text: 'no links here' }])
  assert.deepEqual(segments('日本語の後に http://h/x。続き'), [{ kind: 'text', text: '日本語の後に ' }, { kind: 'link', text: 'http://h/x', href: 'http://h/x' }, { kind: 'text', text: '。続き' }])
})




test('playback: opening shows the first unseen line; following plays new lines; reading back holds them behind ▶ with a count', () => {
  const items = [msg({ id: 2 }), msg({ id: 5 }), msg({ id: 7 })]
  assert.deepEqual(place(null, items, 0), { index: 0, following: false, seen: 2 })
  assert.deepEqual(place(null, items, 7), { index: 2, following: true, seen: 7 })
  let c = place(null, items, 5)
  assert.equal(c.index, 2)
  c = place(c, [...items, msg({ id: 9 })], 5)
  assert.equal(c.index, 3, 'following: the new line is played')
  c = step(c, [...items, msg({ id: 9 })], -2)
  assert.equal(c.following, false)
  const more = [...items, msg({ id: 9 }), msg({ id: 11 })]
  c = place(c, more, 0)
  assert.equal(c.index, 1, 'reading back: stays')
  assert.equal(unseenAfter(c, more), 1)
  assert.deepEqual(place(null, [], 3), { index: -1, following: true, seen: 3 })
})

test('reveal never splits a grapheme; zero speed is instant', () => {
  assert.deepEqual(reveal('ab👍🏽c', 3000, 1), { shown: 'ab👍🏽', done: false })
  assert.deepEqual(reveal('abc', 0, 0), { shown: 'abc', done: true })
  assert.equal(reveal('abc', 10_000, 1).done, true)
})

test('characters: mapped participants take the exported character; any other target gets a plain presentation from what WFE says', () => {
  const forge = characterOf({ workspace: 'forge' })
  assert.deepEqual([forge.name, forge.character, forge.face, forge.room], ['Forge', 'forge', 'cast/characters/forge/face.jpg', 'cast/rooms/project.jpg'])
  assert.ok(forge.style.length > 0)
  // ponderer carries portrait, lore and style since characters 0631d47
  const ponderer = characterOf({ workspace: 'ponderer' })
  assert.deepEqual([ponderer.name, ponderer.face, ponderer.accent], ['Ponderer', 'cast/characters/ponderer/face.jpg', '#a58bff'])
  assert.ok(ponderer.lore.length > 0 && ponderer.style.length > 0)
  // the retired facilitator is not mapped: plain
  assert.equal(characterOf({ workspace: 'argue' }).character, null)
  const other = characterOf({ workspace: 'lowerpoly', projectName: 'lowerpoly (LOD)', intent: 'Make LODs.\nMore.' })
  assert.deepEqual([other.name, other.face, other.role], ['lowerpoly (LOD)', null, 'Make LODs.'])
  assert.equal(initials('Lowerpoly (mesh simplification / LOD research)'), 'LM')
  assert.equal(initials('agsfx'), 'A')
})

test('a minted conversation id is one WFE accepts', () => {
  const id = newConversationId(new Date(2026, 9, 20, 9, 5, 7))
  assert.match(id, /^20261020-090507-[a-z0-9]{1,6}$/)
  assert.match(id, /^[a-z0-9][a-z0-9-]{0,47}$/)
})
