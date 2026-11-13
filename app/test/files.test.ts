import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError, type AttachmentFiles } from '../src/api.ts'
import { admit, canAttach, nameFor, sendError, sizeWords } from '../src/files.ts'

const limits: AttachmentFiles = { available: true, problem: null, files: 3, fileBytes: 100, totalBytes: 150, requestBytes: 1000, nameLength: 20 }
const file = (name: string, size: number, type = 'text/plain') => new File([new Uint8Array(size)], name, { type })

test('files are offered only when WFE says it can accept them now', () => {
  assert.equal(canAttach(undefined), false)
  assert.equal(canAttach(null), false)
  assert.equal(canAttach({ ...limits, available: false, problem: 'x' }), false)
  assert.equal(canAttach(limits), true)
})

test('a pasted image without a useful name is named from the time; names WFE would refuse are made acceptable', () => {
  const at = new Date(2026, 10, 1, 13, 5, 9)
  assert.equal(nameFor({ name: 'image.png', type: 'image/png' }, 255, at), 'clipboard-20261101-130509.png')
  assert.equal(nameFor({ name: '', type: 'image/jpeg' }, 255, at), 'clipboard-20261101-130509.jpg')
  assert.equal(nameFor({ name: 'a/b\\c\u0001.txt', type: '' }, 255), 'a_b_c_.txt')
  assert.equal(nameFor({ name: `${'x'.repeat(30)}.pdf`, type: '' }, 20), `${'x'.repeat(16)}.pdf`)
})

test('files are admitted within the published limits; what does not fit is refused in words', () => {
  const r = admit([], [file('a', 60), file('b', 90), file('c', 101), file('d', 10)], limits)
  assert.deepEqual(r.files.map(f => f.name), ['a', 'b'])
  assert.equal(r.refused.length, 2)
  assert.match(r.refused[0]!, /「c」は 101 B.*1 ファイルの上限/)
  assert.match(r.refused[1]!, /「d」を加えると合計が上限/)
  assert.match(admit([file('x', 1), file('y', 1), file('z', 1)], [file('f', 1)], limits).refused[0]!, /3 個まで/)
})

test('sizes read in words', () => {
  assert.equal(sizeWords(84), '84 B')
  assert.equal(sizeWords(2048), '2.0 KB')
  assert.equal(sizeWords(5 * 1024 * 1024), '5.0 MB')
})

test('WFE refusals of a message with files read in words and keep WFE\'s own text', () => {
  const e = (code: string, detail: Record<string, unknown>) => new ApiError('WFE says so', 400, code, false, detail)
  assert.match(sendError(e('attachment-limit', { limit: 'fileBytes' })), /1 ファイルの大きさ.*WFE says so/)
  assert.match(sendError(e('storage-unavailable', { state: 'unmounted' })), /保存先がいま使えない.*unmounted/)
  assert.match(sendError(e('token-conflict', { operation: 7 })), /編集して送り直して/)
  assert.match(sendError(e('invalid-attachment', { file: 2 })), /2 番目のファイル/)
  assert.equal(sendError(e('other', {})), 'WFE says so')
})
