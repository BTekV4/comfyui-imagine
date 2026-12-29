/**
 * The widths a board tile is drawn from. Kept apart from `gallery-api.ts` so
 * a test can load it without a browser.
 * @module tile-cuts
 */

/** Width of the board tile's cut. */
export const THUMB_TILE = 640
/** Width of the cut a tile takes once it is shown wider than THUMB_TILE. */
export const THUMB_LARGE = 1280

/**
 * The cut that still looks sharp on a tile.
 * @param pixels - the tile's width on screen, in device pixels.
 * @returns the cut's width, or `Infinity` when only the original will do.
 */
export function tileCutFor(pixels: number): number {
  if (pixels <= THUMB_TILE) return THUMB_TILE
  return pixels <= THUMB_LARGE ? THUMB_LARGE : Number.POSITIVE_INFINITY
}
