// Drawing rivers and trails with less detail from far away.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { simplifyLine } from '../src/layers/simplify.ts'

test('drops small wiggles and keeps real bends and both ends', () => {
  assert.deepEqual(simplifyLine([0, 0, 1, 0.01, 2, 0, 3, -0.01, 4, 2], 0.1), [0, 0, 3, -0.01, 4, 2])
})

test('keeps a loop that is big enough to see', () => {
  assert.deepEqual(simplifyLine([0, 0, 1, 0, 1, 1, 0, 0], 0.1), [0, 0, 1, 0, 1, 1, 0, 0])
})

test('leaves out a line too short to see', () => {
  assert.equal(simplifyLine([0, 0, 0.005, 0.005, 0.01, 0], 0.1), undefined)
})
