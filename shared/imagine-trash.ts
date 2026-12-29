/**
 * The studio's 30-day trash as the page reads it: entries, their expiry and
 * the outcome of restoring them. Shared so the server and the page can never
 * disagree on the shape (like the other studio types).
 */

import type { MediaKind } from './imagine-types.ts'

/** One trashed gallery file, as the trash page lists it. */
export interface TrashEntryView {
  readonly id: string
  /** The gallery basename the file had when it was deleted. */
  readonly name: string
  readonly kind: MediaKind
  readonly size: number
  /** Epoch milliseconds written in the trash registry; null when unreadable. */
  readonly deletedAt: number | null
  /** deletedAt + 30 days; null when the written date cannot be read. */
  readonly expiresAt: number | null
  /** Whole days left before the automatic deletion, when the date is readable. */
  readonly daysLeft: number | null
  readonly projectId?: string
  readonly projectTitle?: string
}

/** The answer to GET /comfy-trash. */
export interface TrashList {
  readonly entries: readonly TrashEntryView[]
  /** True when the registry on disk could not be read: nothing is deleted then. */
  readonly corrupt?: boolean
}

/** One restored entry: its original name and, on a name clash, where it landed. */
export interface TrashRestored {
  readonly id: string
  readonly name: string
  readonly restoredName?: string
}

/** The answer to POST /comfy-trash/restore. */
export interface TrashRestoreResult {
  readonly restored: readonly TrashRestored[]
  readonly errors: readonly { readonly id: string; readonly error: string }[]
}
