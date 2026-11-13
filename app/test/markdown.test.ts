// Where a summary's relative link points (challenge p3): resolved against the
// summary's directory in the repository, whatever the layout.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dirOf, joinPath, mediaOf } from '../src/markdown.ts'

test('relative links resolve against the summary\'s directory; nothing climbs out of the repository', () => {
  assert.equal(joinPath(dirOf('challenges/ch-0001/wedo/t/summary.md'), '../../input/voice.wav'), 'challenges/ch-0001/input/voice.wav')
  assert.equal(joinPath(dirOf('challenges/ch-0001/wedo/t/summary.md'), './out/a.png'), 'challenges/ch-0001/wedo/t/out/a.png')
  // the layout before p3: challenges/<id>.md linking ../evidence/<id>/…
  assert.equal(joinPath(dirOf('challenges/ch-0001.md'), '../evidence/ch-0001/x.png'), 'evidence/ch-0001/x.png')
  assert.equal(joinPath('challenges', '../../etc/passwd'), null)
  assert.deepEqual(['a.WAV', 'b.mp4', 'c.png', 'd.log'].map(mediaOf), ['audio', 'video', 'image', null])
})
