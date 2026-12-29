/** What the canvas downloads: the cut a tile takes, and how long it is kept. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mediaCacheControl, THUMB_WIDTHS, thumbWidthFor } from '../server/vendor/tool-comfy/media-thumbs.ts'
import { tileCutFor } from '../web/vendor-imagine/client/tile-cuts.ts'

test('a tile takes the smallest sharp cut, and the original only past the largest', () => {
  assert.equal(tileCutFor(300), 640)
  assert.equal(tileCutFor(640), 640)
  assert.equal(tileCutFor(641), 1280)
  assert.equal(tileCutFor(1280), 1280)
  assert.equal(tileCutFor(1281), Number.POSITIVE_INFINITY)
})

test('the server makes every cut the board asks for', () => {
  for (const pixels of [300, 900]) {
    const cut = tileCutFor(pixels)
    assert.ok((THUMB_WIDTHS as readonly number[]).includes(cut))
    assert.equal(thumbWidthFor(String(cut)), cut)
  }
})

test('only the exact version named in the URL is kept without asking again', () => {
  const mtime = 1798288810431.6357
  assert.match(mediaCacheControl(String(mtime), mtime), /immutable/)
  assert.equal(mediaCacheControl(null, mtime), 'no-cache')
  assert.equal(mediaCacheControl('1', mtime), 'no-cache')
  assert.equal(mediaCacheControl(String(mtime), mtime + 1), 'no-cache')
  // The original standing in for a cut that failed is asked for again.
  assert.equal(mediaCacheControl(String(mtime), mtime, false), 'no-cache')
})
