/** Which board tiles play without sound. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tileMuted } from '../web/vendor-imagine/client/media-playback.ts'

test('an audio track is heard without holding the audio focus', () => {
  assert.equal(tileMuted(false, false, false), false)
})

test('a clip is heard only with the focus and its sound on', () => {
  assert.equal(tileMuted(true, false, false), true)
  assert.equal(tileMuted(true, true, true), true)
  assert.equal(tileMuted(true, false, true), false)
})
