/**
 * The project chat column's width: its bounds, and the default it had before.
 * @module chat-width
 */

/*
 * Chat column bounds, as Grok Imagine's (`atlas-chat-width`, read 2026-11-15):
 * 360 to 560, 400 to start with. It went down to 200 from September (asked
 * then to leave the board more room), but squeezed that far the column looked
 * broken, and the user asked for Grok's floor (2026-11-15). On a narrow window
 * the page caps it lower (CHAT_NARROW_MAX). `min-width` on `.chatCol` mirrors
 * CHAT_MIN.
 */
/** Narrowest the project chat column is drawn. */
export const CHAT_MIN = 360
/** Widest the project chat column is drawn on a wide window. */
export const CHAT_MAX = 560
/** Width of the chat column before the user drags it. */
export const CHAT_DEFAULT = 400

/** The default before 2026-11-15, which is also today's CHAT_MIN. */
const CHAT_OLD_DEFAULT = 360

/**
 * The width a saved store starts from: before it was settled, one still at the
 * old default was never chosen and takes the new one. Settled once per browser:
 * afterwards 360 is the narrowest width, chosen like
 * any other, and reading it as "never chosen" sent the column back to 400 each
 * time it was dragged to its minimum.
 * @param width - the width as saved.
 * @param settled - whether this store went through here already.
 * @returns the width to keep.
 */
export function settledChatWidth(width: number, settled: boolean): number {
  return !settled && width === CHAT_OLD_DEFAULT ? CHAT_DEFAULT : clampChatWidth(width)
}

/**
 * A chat column width within [CHAT_MIN, cap].
 *
 * Exported with the cap as a parameter so the page, which caps the column
 * lower on a narrow window, can clamp with the same rule instead of its own
 * inline `Math.min(cap, Math.max(CHAT_MIN, …))`.
 * @param width - the width asked for, in CSS pixels.
 * @param cap - the widest allowed; CHAT_MAX unless the window is narrow.
 * @returns the rounded width in bounds; the default for a non-finite input.
 */
export function clampChatWidth(width: number, cap: number = CHAT_MAX): number {
  if (!Number.isFinite(width)) return Math.min(cap, CHAT_DEFAULT)
  return Math.min(cap, Math.max(CHAT_MIN, Math.round(width)))
}
