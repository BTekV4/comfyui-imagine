/**
 * New canvas tiles fill rows left to right and wrap; they never collapse into
 * a column, never overlap saved tiles and never move a tile the user placed.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { layoutCanvas } from '../web/vendor-imagine/client/canvas-layout.ts'

const COLUMN = 260
const GAP = 12
const PITCH = COLUMN + GAP
/** Height/width of a 9:16 portrait frame and of a 16:9 landscape one. */
const PORTRAIT = 16 / 9
const LANDSCAPE = 9 / 16

test('new tiles fill one row left to right and wrap at the board width', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
  const ratios = Object.fromEntries(ids.map(id => [id, 1]))
  const rects = layoutCanvas(ids, {}, ratios)
  for (let index = 0; index < 6; index += 1) {
    assert.equal(rects[index]?.x, index * PITCH, `${ids[index]} sits in column ${index}`)
    assert.equal(rects[index]?.y, 0, `${ids[index]} sits in the first row`)
  }
  // The seventh and eighth wrap to the next row instead of starting a column.
  assert.equal(rects[6]?.x, 0)
  assert.equal(rects[6]?.y, COLUMN + GAP)
  assert.equal(rects[7]?.x, PITCH)
  assert.equal(rects[7]?.y, COLUMN + GAP)
})

test('one-file runs are not rows of their own', () => {
  // Every file is its own kind here: the old one-row-per-run rule put each at
  // x = 0 on a new row, which is the column the user saw.
  const ids = ['photo.png', 'clip.mp4', 'track.mp3', 'shot.png']
  const rects = layoutCanvas(ids, {}, { 'photo.png': 1, 'clip.mp4': PORTRAIT, 'track.mp3': 1, 'shot.png': LANDSCAPE })
  assert.deepEqual(rects.map(rect => rect.x), [0, PITCH, 2 * PITCH, 3 * PITCH])
  assert.deepEqual(rects.map(rect => rect.y), [0, 0, 0, 0])
})

test('new tiles go below the hand-placed ones without moving them', () => {
  const saved = {
    placed: { id: 'placed', x: 2 * PITCH, y: 100, w: COLUMN, h: COLUMN } as const,
  }
  const rects = layoutCanvas(['placed', 'new1', 'new2'], saved, { placed: 1, new1: 1, new2: 1 })
  const placed = rects.find(rect => rect.id === 'placed')
  assert.deepEqual(placed, { id: 'placed', x: 2 * PITCH, y: 100, w: COLUMN, h: COLUMN })
  const first = rects.find(rect => rect.id === 'new1')
  const second = rects.find(rect => rect.id === 'new2')
  assert.equal(first?.x, 0)
  assert.equal(second?.x, PITCH)
  assert.equal(first?.y, 100 + COLUMN + GAP)
  assert.equal(second?.y, first?.y)
})

test('portrait and landscape files share rows, the tallest tile sets the row height', () => {
  const ids = ['v1', 'h1', 'v2', 'h2', 'v3', 'v4', 'h3']
  const ratios = {
    v1: PORTRAIT, h1: LANDSCAPE, v2: PORTRAIT, h2: LANDSCAPE, v3: PORTRAIT, v4: PORTRAIT, h3: LANDSCAPE,
  }
  const rects = layoutCanvas(ids, {}, ratios)
  assert.deepEqual(rects.slice(0, 6).map(rect => rect.x), [0, PITCH, 2 * PITCH, 3 * PITCH, 4 * PITCH, 5 * PITCH])
  assert.deepEqual(rects.slice(0, 6).map(rect => rect.y), [0, 0, 0, 0, 0, 0])
  // A 9:16 tile is taller than a 16:9 one; the next row starts below the tall one.
  const portraitHeight = Math.round(COLUMN * PORTRAIT)
  assert.equal(rects[0]?.h, portraitHeight)
  assert.equal(rects[6]?.x, 0)
  assert.equal(rects[6]?.y, portraitHeight + GAP)
})

test('live job placeholders fill rows with the files instead of stacking up', () => {
  const ids = ['done-1.png', 'done-2.png', 'job-a', 'job-b']
  const rects = layoutCanvas(ids, {}, { 'done-1.png': 1, 'done-2.png': 1, 'job-a': PORTRAIT, 'job-b': PORTRAIT })
  assert.deepEqual(rects.map(rect => rect.x), [0, PITCH, 2 * PITCH, 3 * PITCH])
  assert.deepEqual(rects.map(rect => rect.y), [0, 0, 0, 0])
})
