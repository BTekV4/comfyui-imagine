/**
 * New canvas tiles fill rows left to right and wrap; they never collapse into
 * a column, never overlap saved tiles and never move a tile the user placed.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { arrangeCanvas, canvasOrder, layoutCanvas, liveJobOrder, moveTiles } from '../web/vendor-imagine/client/canvas-layout.ts'

const COLUMN = 260
const GAP = 12
const PITCH = COLUMN + GAP
/** Height/width of a 9:16 portrait frame and of a 16:9 landscape one. */
const PORTRAIT = 16 / 9
const LANDSCAPE = 9 / 16

function heightFor(ratio: number): number {
  return Math.round(COLUMN * Math.min(3, Math.max(1 / 3, ratio)))
}

function overlaps(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

function assertNoOverlaps(rects: readonly { id: string; x: number; y: number; w: number; h: number }[], label: string): void {
  for (let i = 0; i < rects.length; i += 1) {
    for (let j = i + 1; j < rects.length; j += 1) {
      const a = rects[i]
      const b = rects[j]
      if (a !== undefined && b !== undefined) assert.equal(overlaps(a, b), false, `${label}: ${a.id} overlaps ${b.id}`)
    }
  }
}

/** Small deterministic PRNG for the seeded layout checks. */
function seeded(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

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

test('new tiles continue the last row after a hand-placed tile without moving it', () => {
  const saved = {
    placed: { id: 'placed', x: 2 * PITCH, y: 100, w: COLUMN, h: COLUMN } as const,
  }
  const rects = layoutCanvas(['placed', 'new1', 'new2'], saved, { placed: 1, new1: 1, new2: 1 })
  const placed = rects.find(rect => rect.id === 'placed')
  assert.deepEqual(placed, { id: 'placed', x: 2 * PITCH, y: 100, w: COLUMN, h: COLUMN })
  const first = rects.find(rect => rect.id === 'new1')
  const second = rects.find(rect => rect.id === 'new2')
  assert.equal(first?.x, 3 * PITCH)
  assert.equal(second?.x, 4 * PITCH)
  assert.equal(first?.y, 100)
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

test('one file + Arrange repeated eight times gives 6 in the first row and 2 in the second', () => {
  let saved: Record<string, { id: string; x: number; y: number; w: number; h: number }> = {}
  const ids: string[] = []
  const ratios: Record<string, number> = {}
  for (let index = 1; index <= 8; index += 1) {
    const id = `generated-${String(index)}.png`
    ids.push(id)
    ratios[id] = 1
    const laid = layoutCanvas(ids, saved, ratios)
    const arranged = arrangeCanvas(laid)
    saved = Object.fromEntries(arranged.map(rect => [rect.id, rect]))
  }
  for (let index = 1; index <= 6; index += 1) {
    assert.equal(saved[`generated-${String(index)}.png`]?.x, (index - 1) * PITCH, `file ${String(index)} in row 0`)
    assert.equal(saved[`generated-${String(index)}.png`]?.y, 0, `file ${String(index)} on the top row`)
  }
  for (let index = 7; index <= 8; index += 1) {
    assert.equal(saved[`generated-${String(index)}.png`]?.x, (index - 7) * PITCH, `file ${String(index)} in row 1`)
    assert.equal(saved[`generated-${String(index)}.png`]?.y, COLUMN + GAP, `file ${String(index)} on the second row`)
  }
})

test('eight files generated one by one without Arrange also fill 6 then 2', () => {
  const ids = Array.from({ length: 8 }, (_, index) => `file-${String(index + 1)}.png`)
  const ratios = Object.fromEntries(ids.map(id => [id, 1]))
  const rects = layoutCanvas(ids, {}, ratios)
  assert.deepEqual(rects.slice(0, 6).map(rect => rect.x), [0, PITCH, 2 * PITCH, 3 * PITCH, 4 * PITCH, 5 * PITCH])
  assert.deepEqual(rects.slice(0, 6).map(rect => rect.y), [0, 0, 0, 0, 0, 0])
  assert.deepEqual(rects.slice(6).map(rect => rect.x), [0, PITCH])
  assert.deepEqual(rects.slice(6).map(rect => rect.y), [COLUMN + GAP, COLUMN + GAP])
})

test('a partial last row with mixed formats is continued on its free cells', () => {
  const ratios: Record<string, number> = {
    r0a: PORTRAIT, r0b: LANDSCAPE, r0c: 1, r0d: 2 / 3, r0e: 3 / 2, r0f: PORTRAIT,
    r1a: LANDSCAPE, r1b: 1, new1: 1, new2: PORTRAIT, new3: LANDSCAPE,
  }
  const saved: Record<string, { id: string; x: number; y: number; w: number; h: number }> = {}
  const row0 = ['r0a', 'r0b', 'r0c', 'r0d', 'r0e', 'r0f']
  const row0Top = 0
  const row0Height = Math.max(...row0.map(id => heightFor(ratios[id] ?? 1)))
  row0.forEach((id, index) => {
    saved[id] = { id, x: index * PITCH, y: row0Top, w: COLUMN, h: heightFor(ratios[id] ?? 1) }
  })
  const row1 = ['r1a', 'r1b']
  const row1Top = row0Height + GAP
  row1.forEach((id, index) => {
    saved[id] = { id, x: index * PITCH, y: row1Top, w: COLUMN, h: heightFor(ratios[id] ?? 1) }
  })
  const rects = layoutCanvas([...row0, ...row1, 'new1', 'new2', 'new3'], saved, ratios)
  const byId = new Map(rects.map(rect => [rect.id, rect]))
  assert.equal(byId.get('new1')?.x, 2 * PITCH)
  assert.equal(byId.get('new1')?.y, row1Top)
  assert.equal(byId.get('new2')?.x, 3 * PITCH)
  assert.equal(byId.get('new2')?.y, row1Top)
  assert.equal(byId.get('new3')?.x, 4 * PITCH)
  assert.equal(byId.get('new3')?.y, row1Top)
  for (const [id, rect] of Object.entries(saved)) assert.deepEqual(byId.get(id), rect, `${id} stays put`)
  assertNoOverlaps(rects, 'mixed partial row')
})

test('a hand-placed tile in the next cell makes the new file skip it and keep the spacing', () => {
  const saved = {
    hand: { id: 'hand', x: 300, y: 100, w: COLUMN, h: COLUMN } as const,
  }
  const rects = layoutCanvas(['hand', 'new'], saved, { hand: 1, new: 1 })
  const byId = new Map(rects.map(rect => [rect.id, rect]))
  assert.deepEqual(byId.get('hand'), saved.hand)
  assert.equal(byId.get('new')?.x, 3 * PITCH)
  assert.equal(byId.get('new')?.y, 100)
  assertNoOverlaps(rects, 'hand placed blocker')
})

test('new tiles skip cells covered by a resized saved tile straddling columns', () => {
  const saved = {
    wide: { id: 'wide', x: 0, y: 0, w: 2 * COLUMN, h: 2 * COLUMN, scale: 2 } as const,
  }
  const rects = layoutCanvas(['wide', 'new'], saved, { wide: 1, new: 1 })
  const byId = new Map(rects.map(rect => [rect.id, rect]))
  assert.deepEqual(byId.get('wide'), saved.wide)
  assert.equal(byId.get('new')?.x, 2 * PITCH)
  assert.equal(byId.get('new')?.y, 0)
  assertNoOverlaps(rects, 'resized straddling tile')
})

test('a tall new file never lands over saved tiles lower in the row and falls below all when blocked', () => {
  const ratios = { a: PORTRAIT, b: LANDSCAPE, c: 1, tall: PORTRAIT }
  const base = {
    a: { id: 'a', x: 0, y: 0, w: COLUMN, h: heightFor(PORTRAIT) },
    b: { id: 'b', x: 1000, y: 200, w: COLUMN, h: heightFor(LANDSCAPE) },
  }
  const first = layoutCanvas(['a', 'b', 'tall'], base, ratios)
  const byId = new Map(first.map(rect => [rect.id, rect]))
  assert.deepEqual(byId.get('a'), base.a)
  assert.deepEqual(byId.get('b'), base.b)
  assert.equal(byId.get('tall')?.x, 5 * PITCH, 'tall tile skips the column over the lower tile')
  assert.equal(byId.get('tall')?.y, 0)
  assertNoOverlaps(first, 'tall tile in free column')

  const blocked = {
    ...base,
    c: { id: 'c', x: 5 * PITCH, y: 100, w: COLUMN, h: heightFor(1) },
  }
  const second = layoutCanvas(['a', 'b', 'c', 'tall'], blocked, ratios)
  const byId2 = new Map(second.map(rect => [rect.id, rect]))
  for (const [id, rect] of Object.entries(blocked)) assert.deepEqual(byId2.get(id), rect, `${id} stays put`)
  assert.equal(byId2.get('tall')?.x, 0)
  assert.equal(byId2.get('tall')?.y, heightFor(PORTRAIT) + GAP, 'no room: a new row below everything')
  assertNoOverlaps(second, 'tall tile fallback')
})

test('holes in higher rows are not filled: new tiles continue the last row only', () => {
  const ratios = { r0a: 1, r0c: 1, r1a: 1, new: 1 }
  const saved = {
    r0a: { id: 'r0a', x: 0, y: 0, w: COLUMN, h: COLUMN },
    r0c: { id: 'r0c', x: 2 * PITCH, y: 0, w: COLUMN, h: COLUMN },
    r1a: { id: 'r1a', x: 0, y: COLUMN + GAP, w: COLUMN, h: COLUMN },
  }
  const rects = layoutCanvas(['r0a', 'r0c', 'r1a', 'new'], saved, ratios)
  const byId = new Map(rects.map(rect => [rect.id, rect]))
  assert.equal(byId.get('new')?.x, PITCH)
  assert.equal(byId.get('new')?.y, COLUMN + GAP)
})

test('a placeholder becoming a file leaves every other new file where it was', () => {
  const ratios: Record<string, number> = { s0: 1, s1: 1, n1: 1, 'job-old': PORTRAIT, 'job-new': 1, 'file-old': PORTRAIT }
  const saved = {
    s0: { id: 's0', x: 0, y: 0, w: COLUMN, h: COLUMN },
    s1: { id: 's1', x: PITCH, y: 0, w: COLUMN, h: COLUMN },
  }
  const before = layoutCanvas(['s0', 's1', 'n1', 'job-old', 'job-new'], saved, ratios)
  const after = layoutCanvas(['s0', 's1', 'n1', 'file-old', 'job-new'], saved, ratios)
  const beforeById = new Map(before.map(rect => [rect.id, rect]))
  const afterById = new Map(after.map(rect => [rect.id, rect]))
  assert.deepEqual(afterById.get('n1'), beforeById.get('n1'), 'the other new file stays put')
  assert.deepEqual(afterById.get('job-new'), beforeById.get('job-new'), 'the other placeholder stays put')
  const spot = (rect: { x: number; y: number; w: number; h: number } | undefined) =>
    rect === undefined ? undefined : { x: rect.x, y: rect.y, w: rect.w, h: rect.h }
  assert.deepEqual(spot(afterById.get('file-old')), spot(beforeById.get('job-old')), 'the file takes the placeholder spot')
  assert.equal(afterById.get('n1')?.x, 2 * PITCH)
  assert.equal(afterById.get('n1')?.y, 0)
})

test('live placeholders are ordered oldest first, so a finished run replaces its own slot', () => {
  const live = [{ id: 'job-new', createdAt: 20 }, { id: 'job-old', createdAt: 10 }]
  const before = canvasOrder(['file-b', 'file-a'], liveJobOrder(live))
  assert.deepEqual(before, ['file-a', 'file-b', 'job-old', 'job-new'])
  // The oldest job finishes: its file is newest and lands right before the placeholders.
  const after = canvasOrder(['file-old', 'file-b', 'file-a'], liveJobOrder([live[0] as { id: string; createdAt: number }]))
  assert.deepEqual(after, ['file-a', 'file-b', 'file-old', 'job-new'])
})

test('seeded random rows keep saved tiles still, never overlap and continue the last row', () => {
  const rng = seeded(0x5eed1234)
  const ratioChoices = [1, LANDSCAPE, PORTRAIT, 2 / 3, 3 / 2]
  for (let trial = 0; trial < 40; trial += 1) {
    const saved: Record<string, { id: string; x: number; y: number; w: number; h: number }> = {}
    const ratios: Record<string, number> = {}
    const savedIds: string[] = []
    const rowCount = 1 + Math.floor(rng() * 3)
    let rowTop = 0
    let lastRowTop = 0
    let lastRowCount = 0
    for (let row = 0; row < rowCount; row += 1) {
      const isLast = row === rowCount - 1
      const count = isLast ? 1 + Math.floor(rng() * 5) : 1 + Math.floor(rng() * 6)
      const chosen: { id: string; ratio: number }[] = []
      for (let col = 0; col < count; col += 1) {
        const id = `t${String(trial)}-r${String(row)}-c${String(col)}.png`
        const ratio = ratioChoices[Math.floor(rng() * ratioChoices.length)] ?? 1
        chosen.push({ id, ratio })
        ratios[id] = ratio
        savedIds.push(id)
      }
      const rowHeight = Math.max(...chosen.map(entry => heightFor(entry.ratio)))
      chosen.forEach((entry, col) => {
        saved[entry.id] = { id: entry.id, x: col * PITCH, y: rowTop, w: COLUMN, h: heightFor(entry.ratio) }
      })
      if (isLast) {
        lastRowTop = rowTop
        lastRowCount = count
      }
      rowTop += rowHeight + GAP
    }
    const pendingCount = 1 + Math.floor(rng() * 8)
    const pendingIds: string[] = []
    for (let index = 0; index < pendingCount; index += 1) {
      const id = `t${String(trial)}-new${String(index)}.png`
      pendingIds.push(id)
      ratios[id] = ratioChoices[Math.floor(rng() * ratioChoices.length)] ?? 1
    }
    const rects = layoutCanvas([...savedIds, ...pendingIds], saved, ratios)
    const byId = new Map(rects.map(rect => [rect.id, rect]))
    for (const [id, rect] of Object.entries(saved)) {
      const got = byId.get(id)
      assert.deepEqual(got, rect, `trial ${String(trial)}: saved ${id} moved`)
    }
    assertNoOverlaps(rects, `trial ${String(trial)}`)
    const free = 6 - lastRowCount
    const continuation = pendingIds.slice(0, free)
    continuation.forEach((id, index) => {
      const rect = byId.get(id)
      assert.equal(rect?.x, (lastRowCount + index) * PITCH, `trial ${String(trial)}: ${id} continues the row`)
      assert.equal(rect?.y, lastRowTop, `trial ${String(trial)}: ${id} uses the last row top`)
    })
    assert.ok(pendingIds.length >= 1)
  }
})

test('a selection moves together, and the tiles that stay are the same objects', () => {
  const board = ['a', 'b', 'c'].map((id, index) => ({ id, x: index * PITCH, y: 0, w: COLUMN, h: COLUMN }))
  const starts = new Map([['a', { x: 0, y: 0 }], ['c', { x: 2 * PITCH, y: 0 }], ['gone', { x: 5, y: 5 }]])
  const moved = moveTiles(board, starts, 10, -4)
  assert.deepEqual(moved.map(rect => [rect.x, rect.y]), [[10, -4], [PITCH, 0], [2 * PITCH + 10, -4]])
  assert.equal(moved[1], board[1])
})
