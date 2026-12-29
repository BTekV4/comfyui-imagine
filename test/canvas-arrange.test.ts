/**
 * "Arrange in a grid" packs the tiles without holes, in the visual order they
 * have now: no overlaps, and pressing it twice changes nothing the second time.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { arrangeCanvas } from '../web/vendor-imagine/client/canvas-layout.ts'
import type { CanvasRect } from '../shared/imagine-projects.ts'

const COLUMN = 260
const GAP = 12
const PITCH = COLUMN + GAP

function overlaps(a: CanvasRect, b: CanvasRect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

function assertCleanGrid(rects: readonly CanvasRect[]): void {
  for (const rect of rects) {
    assert.equal(rect.x % PITCH, 0, `${rect.id} is aligned to a column`)
  }
  for (let i = 0; i < rects.length; i += 1) {
    for (let j = i + 1; j < rects.length; j += 1) {
      const a = rects[i]
      const b = rects[j]
      if (a !== undefined && b !== undefined) assert.equal(overlaps(a, b), false, `${a.id} and ${b.id} do not overlap`)
    }
  }
}

function byId(rects: readonly CanvasRect[]): Map<string, CanvasRect> {
  return new Map(rects.map(rect => [rect.id, rect]))
}

test('arrange keeps the visual order the user gave instead of the old creation order', () => {
  // The user made b, c, d, a the left-to-right order by dragging a to the right.
  const input: CanvasRect[] = [
    { id: 'a', x: 900, y: 10, w: COLUMN, h: COLUMN },
    { id: 'b', x: 10, y: 20, w: COLUMN, h: COLUMN },
    { id: 'c', x: 300, y: 5, w: COLUMN, h: COLUMN },
    { id: 'd', x: 580, y: 8, w: COLUMN, h: COLUMN },
  ]
  const out = byId(arrangeCanvas(input))
  assert.equal(out.get('b')?.x, 0)
  assert.equal(out.get('c')?.x, PITCH)
  assert.equal(out.get('d')?.x, 2 * PITCH)
  assert.equal(out.get('a')?.x, 3 * PITCH)
  for (const id of ['a', 'b', 'c', 'd']) assert.equal(out.get(id)?.y, 0)
  assertCleanGrid([...out.values()])
})

test('the holes deleted files left are filled, in the order the files are seen', () => {
  const input: CanvasRect[] = [
    { id: 'a', x: 0, y: 0, w: COLUMN, h: COLUMN },
    { id: 'b', x: 2 * PITCH, y: 0, w: COLUMN, h: COLUMN },
    { id: 'c', x: 4 * PITCH, y: 0, w: COLUMN, h: COLUMN },
    { id: 'd', x: PITCH, y: PITCH, w: COLUMN, h: COLUMN },
    { id: 'e', x: 5 * PITCH, y: PITCH, w: COLUMN, h: COLUMN },
    { id: 'f', x: 3 * PITCH, y: 3 * PITCH, w: COLUMN, h: COLUMN },
    { id: 'g', x: 4 * PITCH, y: 3 * PITCH, w: COLUMN, h: COLUMN },
  ]
  const out = arrangeCanvas(input)
  assert.deepEqual(out.map(rect => rect.id), ['a', 'b', 'c', 'd', 'e', 'f', 'g'])
  assert.deepEqual(out.map(rect => rect.x / PITCH), [0, 1, 2, 3, 4, 5, 0])
  assert.deepEqual(out.map(rect => rect.y / PITCH), [0, 0, 0, 0, 0, 0, 1])
})

test('short rows join up, top row first', () => {
  const input: CanvasRect[] = [
    { id: 'r0a', x: 4, y: 12, w: COLUMN, h: COLUMN },
    { id: 'r0b', x: 280, y: 0, w: COLUMN, h: COLUMN },
    { id: 'r0c', x: 552, y: 8, w: COLUMN, h: COLUMN },
    { id: 'r1a', x: 6, y: 304, w: COLUMN, h: COLUMN },
    { id: 'r1b', x: 276, y: 312, w: COLUMN, h: COLUMN },
    { id: 'r1c', x: 548, y: 300, w: COLUMN, h: COLUMN },
  ]
  const out = byId(arrangeCanvas(input))
  for (const [id, index] of [['r0a', 0], ['r0b', 1], ['r0c', 2], ['r1a', 3], ['r1b', 4], ['r1c', 5]] as const) {
    assert.equal(out.get(id)?.x, index * PITCH)
  }
  for (const rect of out.values()) assert.equal(rect.y, 0)
})

test('pressing arrange twice changes nothing the second time', () => {
  const input: CanvasRect[] = [
    { id: 'a', x: 780, y: 7, w: COLUMN, h: COLUMN },
    { id: 'b', x: 14, y: 0, w: COLUMN, h: COLUMN },
    { id: 'c', x: 305, y: 20, w: COLUMN, h: COLUMN },
    { id: 'd', x: 560, y: 12, w: COLUMN, h: COLUMN },
    { id: 'e', x: 12, y: 300, w: COLUMN, h: COLUMN },
    { id: 'f', x: 276, y: 290, w: COLUMN, h: COLUMN },
    { id: 'g', x: 540, y: 310, w: COLUMN, h: COLUMN },
  ]
  const once = arrangeCanvas(input)
  assertCleanGrid(once)
  assert.deepEqual(arrangeCanvas(once), once)
})

test('mixed portrait and landscape tiles align in the same row without overlapping', () => {
  const input: CanvasRect[] = [
    { id: 'v1', x: 8, y: 0, w: COLUMN, h: 462 },
    { id: 'h1', x: 290, y: 110, w: COLUMN, h: 146 },
    { id: 'v2', x: 555, y: 4, w: COLUMN, h: 462 },
    { id: 'h2', x: 20, y: 320, w: COLUMN, h: 146 },
  ]
  const out = byId(arrangeCanvas(input))
  assert.equal(out.get('h2')?.x, 3 * PITCH, 'a tile below the first row follows it')
  assert.equal(out.get('h2')?.y, 0)
  assert.equal(out.get('v1')?.y, 0)
  assert.equal(out.get('v1')?.x, 0)
  assert.equal(out.get('h1')?.x, PITCH)
  assert.equal(out.get('v2')?.x, 2 * PITCH)
  assertCleanGrid([...out.values()])
})

test('resized tiles keep their size and do not overlap their neighbours', () => {
  const input: CanvasRect[] = [
    { id: 'wide', x: 0, y: 0, w: 2 * COLUMN, h: 2 * COLUMN, scale: 2 },
    { id: 'next', x: 560, y: 10, w: COLUMN, h: COLUMN },
  ]
  const out = byId(arrangeCanvas(input))
  assert.equal(out.get('wide')?.x, 0)
  assert.equal(out.get('wide')?.w, 2 * COLUMN)
  assert.equal(out.get('wide')?.scale, 2)
  assert.equal(out.get('next')?.x, 2 * PITCH)
  assertCleanGrid([...out.values()])
})

test('a visual row with more tiles than the grid holds wraps to the next row', () => {
  const input: CanvasRect[] = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id, index) => ({
    id, x: index * PITCH, y: 0, w: COLUMN, h: COLUMN,
  }))
  const out = byId(arrangeCanvas(input))
  for (let index = 0; index < 6; index += 1) {
    assert.equal(out.get('abcdef'[index] ?? '')?.x, index * PITCH)
    assert.equal(out.get('abcdef'[index] ?? '')?.y, 0)
  }
  assert.equal(out.get('g')?.x, 0)
  assert.equal(out.get('g')?.y, COLUMN + GAP)
  assertCleanGrid([...out.values()])
})
