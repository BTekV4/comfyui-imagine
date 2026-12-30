/**
 * The cut-outs of a photo's segments, made when they are asked for.
 *
 * A cut-out is the photo cropped to the segment's box with the mask as its
 * alpha: the `ImagineSegments` node writes one per segment, and until
 * 2026-12-30 each was kept at full resolution beside its mask. The masks weigh
 * a hundredth of that, so only they are stored now. An analysis made before
 * still has its cut-outs on disk, and those are served as they are.
 * @module tool-comfy/segment-cuts
 */

import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { renameWithRetry } from '../retry-fs/index.ts'
import { ffmpegTo } from './media-tools.ts'
import { segmentsDir } from './segments.ts'
import type { ImagineSegment } from '../../../shared/imagine-segments.ts'

/** Longest side of the small copy the panel's rows show: 40 px, at 4x. */
const THUMB_SIDE = 160

/** How long one cut may take. */
const CUT_TIMEOUT_MS = 60_000

/** Cuts made at once: opening the panel asks for every row of a photo. */
const CUTS_AT_ONCE = 3

let cutting = 0
const waiting: (() => void)[] = []

/** Run a cut when one of the {@link CUTS_AT_ONCE} places is free. */
async function inTurn<T>(task: () => Promise<T>): Promise<T> {
  if (cutting >= CUTS_AT_ONCE) await new Promise<void>((resolve) => { waiting.push(resolve) })
  else cutting += 1
  try {
    return await task()
  } finally {
    const next = waiting.shift()
    if (next === undefined) cutting -= 1
    else next()
  }
}

/** The ffmpeg arguments that lay a mask over its photo. */
function cutArgs(photo: string, mask: string, { x, y, w, h }: ImagineSegment['bbox'], out: string, small: boolean): string[] {
  const crop = `crop=${String(w)}:${String(h)}:${String(x)}:${String(y)}:exact=1`
  const fit = small ? `,scale=${String(THUMB_SIDE)}:${String(THUMB_SIDE)}:force_original_aspect_ratio=decrease` : ''
  return [
    '-v', 'error', '-y', '-i', photo, '-i', mask,
    '-filter_complex', `[0:v]format=gbrp,${crop}[p];[1:v]format=gray,${crop}[m];[p][m]alphamerge,format=rgba${fit}[o]`,
    '-map', '[o]', '-frames:v', '1', ...small ? ['-c:v', 'libwebp', '-quality', '80', '-f', 'webp'] : ['-f', 'image2', '-c:v', 'png'], out,
  ]
}

/** Whether a path is a file. */
async function isFile(path: string): Promise<boolean> {
  return await stat(path).then(info => info.isFile(), () => false)
}

/**
 * The full-size cut-out of a segment: the stored one when the analysis has it,
 * or a new one written to `out`.
 * @param outputDir - the gallery folder.
 * @param photo - the photo's basename, already checked.
 * @param segment - the segment, from the photo's stored index.
 * @param out - where a new cut-out is written; the caller removes it.
 * @returns the path to read.
 * @throws when the photo or the mask is gone, or ffmpeg fails.
 */
export async function cutOf(outputDir: string, photo: string, segment: ImagineSegment, out: string): Promise<string> {
  const stored = join(segmentsDir(photo), segment.cut)
  if (await isFile(stored)) return stored
  const mask = join(segmentsDir(photo), segment.mask)
  return await inTurn(async () => await ffmpegTo(out, cutArgs(join(outputDir, photo), mask, segment.bbox, out, false), CUT_TIMEOUT_MS))
}

/**
 * The small WebP copy of a cut-out, made once and kept beside the mask (a few
 * KB each).
 * @param outputDir - the gallery folder.
 * @param photo - the photo's basename, already checked.
 * @param segment - the segment, from the photo's stored index.
 * @returns the path to read.
 * @throws when the photo or the mask is gone, or ffmpeg fails.
 */
export async function cutThumbOf(outputDir: string, photo: string, segment: ImagineSegment): Promise<string> {
  const dir = segmentsDir(photo)
  const kept = join(dir, segment.cut.replace(/\.png$/, '.thumb.webp'))
  return await inTurn(async () => {
    if (await isFile(kept)) return kept
    const partial = `${kept}.${randomUUID().slice(0, 8)}.part`
    await ffmpegTo(partial, cutArgs(join(outputDir, photo), join(dir, segment.mask), segment.bbox, partial, true), CUT_TIMEOUT_MS)
    await renameWithRetry(partial, kept)
    return kept
  })
}
