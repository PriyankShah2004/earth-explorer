import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { findRoom } from '../src/layers/labelRoom.ts'

const box = { x0: -50, x1: 50, y0: -11, y1: 11 }
const city = { x0: -20, x1: 60, y0: -5, y1: 14 }

test('a name keeps its own spot when that is free', () => {
  assert.equal(findRoom(box, []), box)
})

test('a name slides just clear of a city in its spot, but not past its ends', () => {
  const up = findRoom(box, [city], () => [[0, -100], [0, 100]])
  assert.deepEqual([up.y0, up.y1], [-27, -5])
  assert.equal(findRoom(box, [city]), undefined)
  assert.equal(findRoom(box, [city], () => [[0, -20], [0, 20]]), undefined)
})

test('states know how far their name can move: Uttar Pradesh past Lucknow and Kanpur', () => {
  const states = JSON.parse(readFileSync(new URL('../public/data/state-places.json', import.meta.url)))
  const { u, d } = states.find((state) => state.n === 'Uttar Pradesh')
  assert.ok(u > 1 && d > 1, `room is ${u} up and ${d} down`)
})
