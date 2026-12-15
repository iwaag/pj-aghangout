import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catalogRows, sortLatest } from '../src/catalog.ts'

const b = (id: string, updated: string | null, extra: object = {}) => ({ id, title: `T ${id}`, excerpt: `x ${id}`, updated, ...extra })
test('newest first; no time goes last in WFE order', () => {
  const l = sortLatest([b('a', '2026-01-01T00:00:00Z'), b('n1', null), b('c', '2026-03-01T00:00:00Z'), b('n2', null)])
  assert.deepEqual(l.map(x => x.id), ['c', 'a', 'n1', 'n2'])
})
test('ten by default; a search word covers the whole catalog', () => {
  const l = Array.from({ length: 15 }, (_, i) => b(`e/${i}`, `2026-02-${String(i + 1).padStart(2, '0')}T00:00:00Z`, i === 0 ? { tags: ['rare'] } : {}))
  assert.equal(catalogRows(l, '').rows.length, 10)
  assert.equal(catalogRows(l, '').rows[0].id, 'e/14')
  const r = catalogRows(l, 'RARE')
  assert.deepEqual(r.rows.map(x => x.id), ['e/0'])
  assert.equal(r.total, 15)
  assert.equal(catalogRows(l, 'e/1 t').matched, 6)
})
