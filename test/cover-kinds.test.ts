/**
 * Workflow covers: which types are allowed, and how they are recognised from
 * the content's first bytes.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { COVER_TYPES, coverTypeOfBytes } from '../shared/cover-kinds.ts'

/** A fake mp4: the box and the `ftyp` every player looks at are enough. */
const MP4 = Buffer.concat([Buffer.from([0x00, 0x00, 0x00, 0x18]), Buffer.from('ftypisom', 'ascii'), Buffer.from('rest of the file', 'ascii')])
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('fake webm', 'ascii')])
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('fake png', 'ascii')])
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('fake jpeg', 'ascii')])
const WEBP = Buffer.concat([Buffer.from('RIFF', 'ascii'), Buffer.from([0x24, 0x00, 0x00, 0x00]), Buffer.from('WEBPVP8 ', 'ascii'), Buffer.from('fake webp', 'ascii')])

test('a cover type is recognised from the first bytes', () => {
  assert.deepEqual(coverTypeOfBytes(MP4), { ext: '.mp4', kind: 'video', mime: 'video/mp4' })
  assert.deepEqual(coverTypeOfBytes(WEBM), { ext: '.webm', kind: 'video', mime: 'video/webm' })
  assert.deepEqual(coverTypeOfBytes(PNG), { ext: '.png', kind: 'image', mime: 'image/png' })
  assert.deepEqual(coverTypeOfBytes(JPEG), { ext: '.jpg', kind: 'image', mime: 'image/jpeg' })
  assert.deepEqual(coverTypeOfBytes(WEBP), { ext: '.webp', kind: 'image', mime: 'image/webp' })
})

test('a file that is neither image nor video has no type', () => {
  assert.equal(coverTypeOfBytes(Buffer.from('plain text, no signature')), undefined)
  assert.equal(coverTypeOfBytes(Buffer.alloc(0)), undefined)
  // A PNG with a wrong first byte does not pass as PNG.
  assert.equal(coverTypeOfBytes(Buffer.concat([Buffer.from([0x88]), PNG.subarray(1)])), undefined)
})

test('the allowed types are the five images and clips a cover may be', () => {
  assert.deepEqual(COVER_TYPES.map(type => type.ext), ['.webp', '.png', '.jpg', '.mp4', '.webm'])
  assert.deepEqual(COVER_TYPES.map(type => type.kind), ['image', 'image', 'image', 'video', 'video'])
})
