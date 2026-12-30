/**
 * The decisions of the studio's link with the host (`use-studio-sync`), kept
 * out of the hook so they can be tested without a page.
 * @module studio-sync-rules
 */

import type { CanvasRect } from '../../../shared/imagine-projects.ts'
import type { GalleryItem } from '../../../shared/imagine-types.ts'
import { sameRect } from './imagine-projects.ts'

/**
 * How many empty inventories in a row it takes before the board believes one
 * over the files it is already showing. Each one is a separate read, a tick
 * apart, so a server that is still coming up has time to answer properly.
 */
const EMPTY_GALLERY_CONFIRMATIONS = 3

/** What one inventory read asks of the board. */
export interface GalleryVerdict {
  /** The inventory to show from now on, or undefined to keep the one shown. */
  readonly items: readonly GalleryItem[] | undefined
  /** Empty reads held back in a row, to carry to the next read. */
  readonly emptyStreak: number
  /** Whether the read has to be repeated at the next tick. */
  readonly owed: boolean
}

/**
 * Whether a freshly read inventory replaces the one on the board, and whether
 * the board still owes itself a read.
 *
 * Every tile is drawn only for a name the inventory lists, so applying one
 * empty read blanks the whole canvas — and nothing reads the gallery again
 * until a job settles, which left the board empty until the page was
 * reloaded. An empty read over a board that holds files is therefore held
 * back and asked again, and believed only once it repeats.
 *
 * An unchanged inventory (a 304) is an answer, not a read still owed: counted
 * as owed, it made the tick read the whole studio again every second for as
 * long as the gallery did not change. Only while an empty body is held back
 * does "unchanged" mean "still empty", and count as one more empty read.
 * @param shown - how many items the board currently holds.
 * @param next - the inventory just read, or undefined when the host answered 304.
 * @param emptyStreak - empty reads held back in a row before this one.
 * @returns what to show, the streak to carry on and whether to read again.
 */
export function galleryVerdict(
  shown: number,
  next: readonly GalleryItem[] | undefined,
  emptyStreak: number,
): GalleryVerdict {
  if (next === undefined && emptyStreak === 0) return { items: undefined, emptyStreak: 0, owed: false }
  const read = next ?? []
  if (read.length > 0 || shown === 0) return { items: read, emptyStreak: 0, owed: false }
  const streak = emptyStreak + 1
  return streak >= EMPTY_GALLERY_CONFIRMATIONS
    ? { items: read, emptyStreak: 0, owed: false }
    : { items: undefined, emptyStreak: streak, owed: true }
}

/** A board's positions, by tile. */
type Placed = Readonly<Record<string, CanvasRect>>

/**
 * What a save has to say about the tiles' positions: the ones the host does
 * not hold as they are here, and the ones it still holds although they were
 * dropped here. A tile dropped and then placed again is a placed one.
 * @param placed - the positions here.
 * @param held - the positions the host is known to hold.
 * @param dropped - the tiles whose position was dropped here.
 * @returns the positions to send and the tiles to forget.
 */
export function placementChanges(placed: Placed, held: Placed, dropped: readonly string[]): {
  readonly placed: Record<string, CanvasRect>
  readonly unplaced: readonly string[]
} {
  const moved: Record<string, CanvasRect> = {}
  for (const [id, rect] of Object.entries(placed)) {
    if (!sameRect(held[id], rect)) moved[id] = rect
  }
  return { placed: moved, unplaced: dropped.filter(id => placed[id] === undefined) }
}

/**
 * The host's positions a read may put on the board: a tile whose position was
 * dropped here, and whose drop the host has not heard of yet, keeps its new
 * free spot instead of jumping back.
 * @param held - the positions just read.
 * @param dropped - the tiles whose position was dropped here.
 * @returns the positions to take.
 */
export function placementsToTake(held: Placed, dropped: readonly string[]): readonly CanvasRect[] {
  if (dropped.length === 0) return Object.values(held)
  const gone = new Set(dropped)
  return Object.entries(held).filter(([id]) => !gone.has(id)).map(([, rect]) => rect)
}
