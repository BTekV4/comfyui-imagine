/**
 * The rules of the studio's link with the host. An unchanged gallery is
 * an answer and ends there, an empty one over a full board is held back until
 * it repeats, and a dropped position stays dropped on the next read.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { galleryVerdict, placementChanges, placementsToTake } from '../web/vendor-imagine/client/studio-sync-rules.ts'
import type { GalleryItem } from '../shared/imagine-types.ts'

const FILE: GalleryItem = { name: 'job-1.webp', kind: 'image', size: 1, mtime: 1 }

test('an unchanged inventory keeps the board and owes no other read', () => {
  assert.deepEqual(galleryVerdict(5000, undefined, 0), { items: undefined, emptyStreak: 0, owed: false })
  assert.deepEqual(galleryVerdict(0, undefined, 0), { items: undefined, emptyStreak: 0, owed: false })
})

test('unchanged reads never shorten the wait before an empty one is believed', () => {
  let streak = 0
  for (let read = 0; read < 5; read += 1) streak = galleryVerdict(10, undefined, streak).emptyStreak
  const empty = galleryVerdict(10, [], streak)
  assert.equal(empty.items, undefined)
  assert.equal(empty.owed, true)
})

test('an empty inventory over a full board is believed at the third read, a 304 included', () => {
  const first = galleryVerdict(10, [], 0)
  assert.deepEqual(first, { items: undefined, emptyStreak: 1, owed: true })
  // The host has nothing new to say about the empty listing it already sent.
  const second = galleryVerdict(10, undefined, first.emptyStreak)
  assert.deepEqual(second, { items: undefined, emptyStreak: 2, owed: true })
  assert.deepEqual(galleryVerdict(10, undefined, second.emptyStreak), { items: [], emptyStreak: 0, owed: false })
})

test('a listing with files is taken at once and clears the streak', () => {
  assert.deepEqual(galleryVerdict(10, [FILE], 2), { items: [FILE], emptyStreak: 0, owed: false })
  assert.deepEqual(galleryVerdict(0, [], 0), { items: [], emptyStreak: 0, owed: false })
})

const rect = (id: string, x: number): { id: string; x: number; y: number; w: number; h: number } => ({ id, x, y: 0, w: 100, h: 100 })

test('a save names the moved tiles and the dropped ones', () => {
  const held = { a: rect('a', 0), b: rect('b', 100), c: rect('c', 200) }
  const changes = placementChanges({ a: rect('a', 0), b: rect('b', 500) }, held, ['c'])
  assert.deepEqual(changes, { placed: { b: rect('b', 500) }, unplaced: ['c'] })
})

test('a dropped tile put back where the host has it is not forgotten there', () => {
  const held = { a: rect('a', 0) }
  assert.deepEqual(placementChanges({ a: rect('a', 0) }, held, ['a']), { placed: {}, unplaced: [] })
})

test('a read does not bring back a position dropped here and not saved yet', () => {
  const held = { a: rect('a', 0), b: rect('b', 100) }
  assert.deepEqual(placementsToTake(held, ['a']), [held.b])
  assert.deepEqual(placementsToTake(held, []), [held.a, held.b])
})
