/**
 * The chat column's width: its bounds, and the old default read as "never
 * chosen" once per browser and never again.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CHAT_DEFAULT, CHAT_MAX, CHAT_MIN, clampChatWidth, settledChatWidth } from '../web/vendor-imagine/client/chat-width.ts'

test('a width stays in bounds, and a narrow window caps it under the minimum', () => {
  assert.equal(clampChatWidth(100), CHAT_MIN)
  assert.equal(clampChatWidth(5000), CHAT_MAX)
  assert.equal(clampChatWidth(Number.NaN), CHAT_DEFAULT)
  assert.equal(clampChatWidth(480, 320), 320)
})

test('a store saved at the old default takes the new one, once', () => {
  assert.equal(settledChatWidth(360, false), CHAT_DEFAULT)
  assert.equal(settledChatWidth(480, false), 480)
  // Settled: 360 is the narrowest width, dragged to on purpose.
  assert.equal(settledChatWidth(360, true), CHAT_MIN)
})
