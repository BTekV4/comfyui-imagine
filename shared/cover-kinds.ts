/**
 * Covers: which types are allowed for a workflow's cover, and how they are
 * recognised.
 *
 * A custom workflow's cover lives in `<data>/custom-workflows/<id>/cover.bin`.
 * Since 4-11-2026 it can also be a short video — grok.com/imagine animates
 * them — so the type is decided by the CONTENT (the file's first bytes), not
 * by the extension the browser declares: an `.mp4` renamed `.webp`, or a
 * `.webp` sent as `image/*` when it is really a PNG, must still be stored and
 * drawn with the right type.
 *
 * The module is shared because both sides read it: the server to recognise
 * and serve a cover, the client to know what the user uploaded (not every file
 * is a cover: the rest is refused with a reason).
 * @module cover-kinds
 */

import { MEDIA_TYPES, sniffMedia } from './media-types.ts'

/** What a cover is: a still image or a short video. */
export type CoverKind = 'image' | 'video'

/** An allowed type: the extension on disk, the family and the MIME type. */
export interface CoverType {
  readonly ext: string
  readonly kind: CoverKind
  readonly mime: string
}

/** The allowed types: still images and short clips. */
export const COVER_TYPES: readonly CoverType[] = (['webp', 'png', 'jpg', 'mp4', 'webm'] as const)
  .map(ext => ({ ext: `.${ext}`, kind: MEDIA_TYPES[ext].kind, mime: MEDIA_TYPES[ext].mime }))

/**
 * The cover type of these bytes.
 *
 * The signatures are the ones the gallery trusts for its uploads
 * (`shared/media-types.ts`), narrowed to what a cover may be: WebP, PNG,
 * JPEG, ISO base media (`ftyp` at offset 4, which is mp4 and its cousins) and
 * WebM. A GIF or an audio file is not a cover.
 * @param bytes - what arrived, or just its first bytes.
 * @returns the type, or undefined when it is neither an image nor a video.
 */
export function coverTypeOfBytes(bytes: Uint8Array): CoverType | undefined {
  const sniffed = sniffMedia(bytes)
  return sniffed === undefined ? undefined : COVER_TYPES.find(type => type.mime === sniffed)
}
