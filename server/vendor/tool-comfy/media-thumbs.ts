/**
 * Board thumbnails for the Imagine gallery: a small WebP of a still, or of a
 * clip's first frame, cached on disk next to the notes.
 *
 * The stills ComfyUI writes are 1080×1920 PNGs of 2–4 MB, and the board drew
 * every tile from the original: opening a project of twenty stills moved 86 MB
 * to a tile 260 px wide. A 640 px WebP of the same picture is ~75 KB.
 * @module tool-comfy/media-thumbs
 */

import { mkdir, readdir, stat, writeFile } from 'node:fs/promises'
import { renameWithRetry, rmWithRetry } from '../retry-fs/index.ts'
import { join } from 'node:path'
import { dataPath } from '../home-paths/index.ts'
import { kindOf } from './gallery.ts'
import { execFileAsync } from './media-tools.ts'
import { posterOf } from './mesh-poster.ts'

/** The widths a thumbnail is cut at; a request is rounded up to one of them. */
export const THUMB_WIDTHS = [256, 640, 1280] as const

/**
 * ffmpeg runs at most this many at once. A first visit to a big project asks
 * for dozens in the same second, and the container shares 8 GiB with the
 * server: an unbounded fan-out is a CPU and memory spike for no faster board.
 */
const MAX_RUNNING = 3

let running = 0
const waiting: (() => void)[] = []
/**
 * One generation per source version: every width is cut by the same ffmpeg,
 * so two tiles of the same file, at any width, share it.
 */
const inFlight = new Map<string, Promise<ReadonlyMap<number, string> | undefined>>()

/**
 * The width a thumbnail request is served at.
 * @param asked - the `thumb` query value.
 * @returns the smallest cut width at least as wide, or undefined for a value
 *   that is not a positive number (the caller then serves the original).
 */
export function thumbWidthFor(asked: string | null): number | undefined {
  if (asked === null) return undefined
  const width = Number(asked)
  if (!Number.isFinite(width) || width <= 0) return undefined
  return THUMB_WIDTHS.find(cut => cut >= width) ?? THUMB_WIDTHS[THUMB_WIDTHS.length - 1]
}

/**
 * Whether a gallery file has a picture to cut a thumbnail from.
 * @param name - the gallery basename.
 * @returns true for stills, clips and 3D models, which carry their own
 *   (mesh-poster.ts). Audio has no picture.
 */
export function canThumb(name: string): boolean {
  const kind = kindOf(name)
  return kind === 'image' || kind === 'video' || kind === 'mesh'
}

/**
 * How long the browser may keep a media answer. A URL that names the version
 * it wants (`?v=<mtime>`) and gets exactly that one never changes, so the
 * canvas can draw a tile again without asking; anything else is revalidated,
 * because a crop rewrites a still under the same name.
 * @param version - the `v` query value.
 * @param mtimeMs - the mtime of the gallery file as it is now.
 * @param whole - false when a thumbnail was asked for and the original is
 *   served in its place: that answer must not outlive the failed cut.
 * @returns the `cache-control` value.
 */
export function mediaCacheControl(version: string | null, mtimeMs: number, whole = true): string {
  return whole && version === String(mtimeMs) ? 'private, max-age=31536000, immutable' : 'no-cache'
}

/** Directory the thumbnails are cached in. */
function thumbsDir(): string {
  return dataPath('comfy', 'thumbs')
}

/** The version of a source a thumbnail was cut from: its size and mtime. */
function stampOf(size: number, mtimeMs: number): string {
  return `${size.toString(16)}-${Math.floor(mtimeMs).toString(16)}`
}

/**
 * The version stamp a thumbnail is filed under, so another module (the trash)
 * can name the cuts of one file without duplicating the formula.
 * @param size - source file size in bytes.
 * @param mtimeMs - source file mtime in milliseconds.
 * @returns the stamp as it appears in cache file names.
 */
export function thumbStampOf(size: number, mtimeMs: number): string {
  return stampOf(size, mtimeMs)
}

/**
 * The cache file name of one thumbnail. The source's size and mtime are in
 * the name, so a crop that rewrites a still in place is cut again rather than
 * served stale.
 */
function thumbFile(name: string, width: number, stamp: string): string {
  return `${name}.${String(width)}.${stamp}.webp`
}

/** A cache file name split back into gallery name, width and stamp. */
const THUMB_FILE = /^(.+)\.(\d+)\.([0-9a-f]+-[0-9a-f]+)\.webp$/

/**
 * The cache files on disk, by gallery name.
 *
 * Read from the directory once and kept in step with every write and delete
 * here: forgetting the old cuts of one file used to list the whole directory
 * (thousands of entries) after every single cut.
 */
let index: Promise<Map<string, Set<string>>> | undefined

function thumbIndex(): Promise<Map<string, Set<string>>> {
  index ??= (async () => {
    const byName = new Map<string, Set<string>>()
    let entries: string[] = []
    try {
      entries = await readdir(thumbsDir())
    } catch {
      // No directory yet: nothing cut so far.
    }
    for (const entry of entries) {
      const name = THUMB_FILE.exec(entry)?.[1]
      if (name === undefined) continue
      let files = byName.get(name)
      if (files === undefined) byName.set(name, files = new Set())
      files.add(entry)
    }
    return byName
  })()
  return index
}

/**
 * ffmpeg arguments that cut every width from one decode of the first frame.
 * @param source - absolute path of the gallery file.
 * @param outs - the widths and where each is written.
 * @returns the argument list.
 */
function thumbsArgs(source: string, outs: readonly (readonly [number, string])[]): string[] {
  // Never upscale: a still narrower than the cut keeps its own width.
  const scale = (width: number): string => `scale='min(${String(width)},iw)':-2`
  const encode = ['-frames:v', '1', '-c:v', 'libwebp', '-quality', '78', '-f', 'webp', '-y']
  if (outs.length === 1) {
    const [width, out] = outs[0] as readonly [number, string]
    return ['-v', 'error', '-i', source, '-vf', scale(width), ...encode, out]
  }
  const labels = outs.map((_, i) => `[t${String(i)}]`)
  const graph = `[0:v]split=${String(outs.length)}${labels.map((_, i) => `[s${String(i)}]`).join('')};`
    + outs.map(([width], i) => `[s${String(i)}]${scale(width)}${labels[i] ?? ''}`).join(';')
  return [
    '-v', 'error', '-i', source, '-filter_complex', graph,
    ...outs.flatMap(([, out], i) => ['-map', labels[i] ?? '', ...encode, out]),
  ]
}

async function slot(): Promise<void> {
  if (running < MAX_RUNNING) {
    running++
    return
  }
  await new Promise<void>((resolve) => { waiting.push(resolve) })
  running++
}

function release(): void {
  running--
  waiting.shift()?.()
}

/**
 * The thumbnail of one gallery file, cut on first request.
 *
 * Every width is cut by the same ffmpeg the first time either is asked for,
 * and the cuts of older versions of the file are removed once the new ones
 * are written. Before 2026-10-20 that cleanup removed the other width of the
 * same version too, so the 256 and the 640 deleted each other in turn and
 * ffmpeg ran again at every visit.
 * @param source - absolute path of the gallery file.
 * @param name - its basename, already validated by the caller.
 * @param width - a width from THUMB_WIDTHS.
 * @returns the thumbnail path, or undefined when it cannot be cut (the caller
 *   serves the original instead, so a broken thumbnail never blanks a tile).
 */
export async function thumbnailOf(source: string, name: string, width: number): Promise<string | undefined> {
  let info: Awaited<ReturnType<typeof stat>>
  try {
    info = await stat(source)
  } catch {
    return undefined
  }
  const stamp = stampOf(info.size, info.mtimeMs)
  const cacheName = thumbFile(name, width, stamp)
  const out = join(thumbsDir(), cacheName)
  const indexMap = await thumbIndex()
  let known = indexMap.get(name)
  if (known?.has(cacheName) === true) {
    try {
      await stat(out)
      return out
    } catch {
      // Removed behind our back: cut it again.
      known.delete(cacheName)
    }
  } else {
    // A cache file written by another process (or before this index was
    // built): adopt it instead of cutting the same picture again.
    try {
      if ((await stat(out)).isFile()) {
        if (known === undefined) indexMap.set(name, known = new Set())
        known.add(cacheName)
        return out
      }
    } catch {
      // Not there: cut it below.
    }
  }
  const key = `${name}\0${stamp}`
  if ((failedUntil.get(key) ?? 0) > Date.now()) return undefined
  let job = inFlight.get(key)
  if (job === undefined) {
    job = cut(source, name, stamp).then((paths) => {
      if (paths === undefined) rememberFailedCut(key)
      return paths
    })
    inFlight.set(key, job)
    void job.finally(() => { inFlight.delete(key) })
  }
  return (await job)?.get(width)
}

/**
 * How long a version ffmpeg could not cut is served whole without trying
 * again. Without it every request for the tile ran ffmpeg anew, up to its
 * 30 s timeout each; with no end to it, a cut that only timed out on a busy
 * disk (the warm-up after a restart) would never be retried.
 */
const FAILED_CUT_TTL_MS = 10 * 60_000

/** Versions (`name\0stamp`) whose cut failed, and until when they are left alone. */
const failedUntil = new Map<string, number>()

/** Remember a failed cut, dropping the expired ones so the map stays small. */
function rememberFailedCut(key: string): void {
  const now = Date.now()
  for (const [other, until] of failedUntil) {
    if (until <= now) failedUntil.delete(other)
  }
  failedUntil.set(key, now + FAILED_CUT_TTL_MS)
}

/** Cut the given widths from a file's picture: for a 3D model, the one filed inside it. */
async function cutFrom(source: string, name: string, outs: readonly (readonly [number, string])[]): Promise<void> {
  if (kindOf(name) !== 'mesh') {
    await execFileAsync('ffmpeg', thumbsArgs(source, outs), { timeout: 30_000 })
    return
  }
  const picture = await posterOf(source)
  if (picture === undefined) throw new Error(`${name} carries no picture`)
  const scratch = `${outs[0]?.[1] ?? source}.png`
  try {
    await writeFile(scratch, picture)
    await execFileAsync('ffmpeg', thumbsArgs(scratch, outs), { timeout: 30_000 })
  } finally {
    await rmWithRetry(scratch, { force: true })
  }
}

/**
 * Cut every missing width of one source version, then forget older versions.
 * @returns the path of each width, or undefined when ffmpeg failed.
 */
async function cut(source: string, name: string, stamp: string): Promise<ReadonlyMap<number, string> | undefined> {
  await slot()
  try {
    await mkdir(thumbsDir(), { recursive: true })
    const files = (await thumbIndex()).get(name)
    const paths = new Map<number, string>(THUMB_WIDTHS.map(width => [width, join(thumbsDir(), thumbFile(name, width, stamp))]))
    const missing = THUMB_WIDTHS.filter(width => files?.has(thumbFile(name, width, stamp)) !== true)
    if (missing.length > 0) {
      // Written under a temporary name and renamed, so a request that lands
      // mid-write never serves half a file as the finished thumbnail.
      const outs = missing.map(width => [width, `${paths.get(width) ?? ''}.part`] as const)
      try {
        await cutFrom(source, name, outs)
        for (const [, partial] of outs) await renameWithRetry(partial, partial.slice(0, -'.part'.length))
      } catch (error) {
        await Promise.all(outs.map(([, partial]) => rmWithRetry(partial, { force: true })))
        throw error
      }
      const byName = await thumbIndex()
      let entries = byName.get(name)
      if (entries === undefined) byName.set(name, entries = new Set())
      for (const width of missing) entries.add(thumbFile(name, width, stamp))
    }
    // The cuts of older versions of this file (before a crop) are dead weight now.
    await forgetThumbs(name, stamp)
    return paths
  } catch {
    return undefined
  } finally {
    release()
  }
}

/**
 * Remove the cached thumbnails of one gallery file.
 * @param name - the gallery basename.
 * @param keepStamp - the source version whose cuts stay (every width of it);
 *   all cuts go when omitted.
 */
export async function forgetThumbs(name: string, keepStamp?: string): Promise<void> {
  const files = (await thumbIndex()).get(name)
  if (files === undefined) return
  const stale = [...files].filter(file => keepStamp === undefined || THUMB_FILE.exec(file)?.[3] !== keepStamp)
  for (const file of stale) files.delete(file)
  await Promise.all(stale.map(file => rmWithRetry(join(thumbsDir(), file), { force: true })))
}

/**
 * Remove only the cached thumbnails cut from one version of a file.
 *
 * The trash keeps thumbnails while a file is away; a permanent delete must
 * not touch the cuts of a newer file that took the same name, which is why the
 * stamp is named and not the whole name.
 * @param name - the gallery basename.
 * @param stamp - the version stamp ({@link thumbStampOf}).
 */
export async function forgetThumbsForStamp(name: string, stamp: string): Promise<void> {
  const files = (await thumbIndex()).get(name)
  if (files === undefined) return
  const stale = [...files].filter(file => THUMB_FILE.exec(file)?.[3] === stamp)
  for (const file of stale) files.delete(file)
  await Promise.all(stale.map(file => rmWithRetry(join(thumbsDir(), file), { force: true })))
}

/**
 * Move the cached thumbnails of one file to a new name, keeping the version
 * stamp: a restore under a name that was free when the file was deleted gets
 * its board picture at once instead of an ffmpeg cut on the first view.
 * @param fromName - the name the cuts are filed under now.
 * @param toName - the restored name.
 * @param stamp - the version stamp of the restored file.
 */
export async function carryThumbs(fromName: string, toName: string, stamp: string): Promise<void> {
  if (fromName === toName) return
  const byName = await thumbIndex()
  const source = byName.get(fromName)
  if (source === undefined) return
  const moving = [...source].filter(file => THUMB_FILE.exec(file)?.[3] === stamp)
  if (moving.length === 0) return
  let target = byName.get(toName)
  if (target === undefined) byName.set(toName, target = new Set())
  for (const file of moving) {
    const parsed = THUMB_FILE.exec(file)
    const width = Number(parsed?.[2])
    if (!Number.isFinite(width)) continue
    const next = thumbFile(toName, width, stamp)
    try {
      await renameWithRetry(join(thumbsDir(), file), join(thumbsDir(), next))
    } catch {
      continue
    }
    source.delete(file)
    target.add(next)
  }
}
