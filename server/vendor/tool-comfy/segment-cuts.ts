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
import { renameWithRetry, rmWithRetry } from '../retry-fs/index.ts'
import { ffmpegRead, ffmpegTo } from './media-tools.ts'
import { segmentsDir } from './segments.ts'
import type { ImagineSegment } from '../../../shared/imagine-segments.ts'

/** Longest side of the small copy the panel's rows show: 40 px, at 4x. */
const THUMB_SIDE = 160

/** How long one cut may take. */
const CUT_TIMEOUT_MS = 60_000

/** ffmpeg runs at once, over every photo. */
const CUTS_AT_ONCE = 3

/**
 * Small copies made by one ffmpeg run. The photo is decoded once per run, and
 * at 5K that is most of the work: one run each took 15 s for 57 rows, eight to
 * a run 6 s. More to a run costs memory, 600 MB at sixteen.
 */
const THUMBS_PER_RUN = 8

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

/** The ffmpeg crop of a segment's box. */
function cropOf({ x, y, w, h }: ImagineSegment['bbox']): string {
  return `crop=${String(w)}:${String(h)}:${String(x)}:${String(y)}:exact=1`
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
  const crop = cropOf(segment.bbox)
  return await inTurn(async () => await ffmpegTo(out, [
    '-v', 'error', '-y', '-i', join(outputDir, photo), '-i', mask,
    '-filter_complex', `[0:v]format=gbrp,${crop}[p];[1:v]format=gray,${crop}[m];[p][m]alphamerge,format=rgba[o]`,
    // Level 1 over the "up" filter: faster than the defaults, and smaller.
    '-map', '[o]', '-frames:v', '1', '-c:v', 'png', '-compression_level', '1', '-pred', 'up', '-f', 'image2', out,
  ], CUT_TIMEOUT_MS))
}

/** Where a segment's small copy is kept. */
function thumbPath(photo: string, segment: ImagineSegment): string {
  return join(segmentsDir(photo), segment.cut.replace(/\.png$/, '.thumb.webp'))
}

/** Make the small copies of a few segments in one run. */
async function makeThumbs(outputDir: string, photo: string, segments: readonly ImagineSegment[]): Promise<void> {
  const fit = `scale=${String(THUMB_SIDE)}:${String(THUMB_SIDE)}:force_original_aspect_ratio=decrease`
  const suffix = `.${randomUUID().slice(0, 8)}.part`
  const outs = segments.map(segment => thumbPath(photo, segment))
  const graph = [
    `[0:v]split=${String(segments.length)}${segments.map((_segment, at) => `[s${String(at)}]`).join('')}`,
    ...segments.map(({ bbox }, index) => {
      const at = String(index)
      return `[s${at}]${cropOf(bbox)},${fit},format=gbrp[p${at}];[${String(index + 1)}:v]${cropOf(bbox)},${fit},format=gray[m${at}];[p${at}][m${at}]alphamerge,format=rgba[o${at}]`
    }),
  ].join(';')
  try {
    await ffmpegRead([
      '-v', 'error', '-y', '-i', join(outputDir, photo),
      ...segments.flatMap(segment => ['-i', join(segmentsDir(photo), segment.mask)]),
      '-filter_complex', graph,
      ...outs.flatMap((out, at) => ['-map', `[o${String(at)}]`, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '80', '-f', 'webp', `${out}${suffix}`]),
    ], CUT_TIMEOUT_MS)
    for (const out of outs) await renameWithRetry(`${out}${suffix}`, out)
  } catch (error: unknown) {
    await Promise.all(outs.map(async (out) => { await rmWithRetry(`${out}${suffix}`, { force: true }).catch(() => undefined) }))
    throw error
  }
}

/** The runs under way, by photo and by place in its list: rows ask together. */
const making = new Map<string, Promise<void>>()

/**
 * The small WebP copy of a cut-out, made with its neighbours the first time and
 * kept beside the mask (a few KB each).
 * @param outputDir - the gallery folder.
 * @param photo - the photo's basename, already checked.
 * @param segments - the photo's stored segments.
 * @param segment - the one asked for.
 * @returns the path to read.
 * @throws when the photo or a mask is gone, or ffmpeg fails.
 */
export async function cutThumbOf(outputDir: string, photo: string, segments: readonly ImagineSegment[], segment: ImagineSegment): Promise<string> {
  const kept = thumbPath(photo, segment)
  if (await isFile(kept)) return kept
  const first = Math.floor(segments.indexOf(segment) / THUMBS_PER_RUN) * THUMBS_PER_RUN
  const key = `${photo}\0${String(first)}`
  let run = making.get(key)
  if (run === undefined) {
    run = inTurn(async () => {
      if (!await isFile(kept)) await makeThumbs(outputDir, photo, segments.slice(first, first + THUMBS_PER_RUN))
    }).finally(() => { making.delete(key) })
    making.set(key, run)
  }
  await run
  return kept
}
