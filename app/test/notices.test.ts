import { test } from 'node:test'
import assert from 'node:assert/strict'
import { noticeWhen, safeLink } from '../src/notices.ts'

test('only http(s) addresses become links', () => {
  assert.equal(safeLink('https://example.test/x'), 'https://example.test/x')
  assert.equal(safeLink('javascript:alert(1)'), null)
  assert.equal(safeLink(''), null)
  assert.equal(safeLink(null), null)
})
test('when a notice was posted is said in Japanese, short', () => {
  const now = Date.parse('2026-12-05T12:00:00Z')
  const n = (posted: string) => ({ id: 'n', to: 'p', title: 't', link: null, from: 'f', posted })
  assert.equal(noticeWhen(n('2026-12-05T09:00:00Z'), now), '3時間前')
  assert.equal(noticeWhen(n('nonsense'), now), '')
})
