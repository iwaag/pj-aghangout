import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parse } from '../src/shell/route.ts'

test('?view=catalog-new is the new-braindump screen; ?view=catalog stays the lobby', () => {
  assert.deepEqual(parse('?view=catalog-new'), { kind: 'braindump-new' })
  assert.deepEqual(parse('?view=catalog'), { kind: 'lobby' })
})
