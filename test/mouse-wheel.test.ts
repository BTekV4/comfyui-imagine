/**
 * Telling a mouse wheel from a touchpad when the board decides whether to
 * zoom or to scroll. Chromium divides `wheelDeltaY` by `devicePixelRatio`, so
 * a Windows screen at 125% or 150% scaling reports a notch as 96 or 80.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { isMouseWheel } from "../web/vendor-imagine/client/canvas-layout.ts"

test("a Chromium notch is a wheel at 100% scaling", () => {
  assert.equal(isMouseWheel({ deltaMode: 0, wheelDeltaY: 120 }), true)
  assert.equal(isMouseWheel({ deltaMode: 0, wheelDeltaY: -240 }), true)
})

test("a notch scaled by the display is still a wheel", () => {
  assert.equal(isMouseWheel({ deltaMode: 0, wheelDeltaY: 96 }, 1.25), true)
  assert.equal(isMouseWheel({ deltaMode: 0, wheelDeltaY: -80 }, 1.5), true)
  assert.equal(isMouseWheel({ deltaMode: 0, wheelDeltaY: 60 }, 2), true)
  assert.equal(isMouseWheel({ deltaMode: 0, wheelDeltaY: -192 }, 1.25), true)
})

test("lines, pages and fractional touchpad deltas are told apart", () => {
  assert.equal(isMouseWheel({ deltaMode: 1, wheelDeltaY: 3 }), true)
  assert.equal(isMouseWheel({ deltaMode: 2, wheelDeltaY: 0 }), true)
  assert.equal(isMouseWheel({ deltaMode: 0, wheelDeltaY: 4.3 }, 1.25), false)
  assert.equal(isMouseWheel({ deltaMode: 0, wheelDeltaY: 0 }), false)
  assert.equal(isMouseWheel({ deltaMode: 0 }), false)
})
