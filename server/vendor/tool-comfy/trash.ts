/**
 * The studio's 30-day trash: a file deleted from the gallery is renamed into
 * `<outputDir>/.trash/` on the media disk and stays restorable for 30 full
 * days, then an automatic sweep removes it.
 *
 * The folder lives inside the media directory on purpose: in production the
 * media directory is a separate mount, and a rename across filesystems would
 * copy (and could lose the file mid-copy). Everything reported about a trashed
 * file lives in `.trash/registry.json`: its original name, the stored name, the
 * date it was trashed, the project and canvas position it had, and the note
 * and written prompt that were filed for it. Thumbnails stay in their cache
 * under their version stamp and follow the file back on restore.
 *
 * Crash safety: the registry entry is written first (`state: moving`), then the
 * file is renamed, then the entry becomes `trashed`. A restart reconciles the
 * pending entry: a file still at its old place (rename never happened) is left
 * there and the entry dropped; a file in the trash (rename landed) is finalized.
 * A restore is the mirror image (`state: restoring` with the chosen name).
 *
 * Safety: nothing outside `.trash/files` (and its registry) is ever deleted;
 * stored names are validated and resolved inside the trash folder, refused if
 * they are symlinks or not regular files; an unreadable/corrupt registry
 * deletes nothing; an entry whose date is missing, unreadable or in the future
 * is never auto-deleted.
 * @module tool-comfy/trash
 */

import { randomBytes } from 'node:crypto'
import { lstat, mkdir, readFile } from 'node:fs/promises'
import { extname, isAbsolute, join, resolve, sep } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { serialized, writeFileAtomic } from '../atomic-write/index.ts'
import { dataPath } from '../home-paths/index.ts'
import { renameWithRetry, unlinkWithRetry } from '../retry-fs/index.ts'
import { HttpError, allowOnly, notAllowed, readObject, restOf, sendJson } from '../../src/route-kit.ts'
import { message } from '../../src/messages.ts'
import { forgetGalleryListing, kindOf, safeBasename } from './gallery.ts'
import { captureNoteRaw, forgetNote, restoreNoteRaw } from './imagine-notes.ts'
import { forgetSeen } from './imagine-sight.ts'
import { forgetPlacedItem, restoreTrashedItem, trashOriginOf } from './imagine-store.ts'
import { carryThumbs, forgetThumbsForStamp, thumbnailOf, thumbStampOf, thumbWidthFor } from './media-thumbs.ts'
import { forgetWrittenPrompt, recallWrittenPrompt, rememberWrittenPrompt } from './written-prompts.ts'
import { MEDIA_KINDS, type MediaKind } from '../../../shared/imagine-types.ts'
import type { CanvasRect } from '../../../shared/imagine-projects.ts'
import type { TrashEntryView, TrashList, TrashRestoreResult } from '../../../shared/imagine-trash.ts'

/** How long a trashed file stays before the automatic sweep removes it. */
export const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000

/** How often the automatic sweep runs while the studio is up. */
export const TRASH_CLEANUP_INTERVAL_MS = 60 * 60 * 1000

/** The hidden folder inside the media directory. */
export const TRASH_DIR = '.trash'

const REGISTRY_VERSION = 1
const REGISTRY_FILE = 'registry.json'
const FILES_DIR = 'files'
const ENTRY_ID = /^[A-Za-z0-9_-]{1,64}$/
const DAY_MS = 24 * 60 * 60 * 1000

/** The lifecycle state of one registry entry. */
type EntryState = 'moving' | 'trashed' | 'restoring'

/** One entry of the trash registry, as stored on disk. */
interface StoredEntry {
  readonly id: string
  /** Original gallery basename. */
  readonly name: string
  /** Basename inside `.trash/files`. */
  readonly storedName: string
  readonly size: number
  readonly mtime: number
  readonly kind: MediaKind
  /** Epoch milliseconds; kept as read so an unreadable value can be detected. */
  readonly deletedAt: unknown
  readonly state: EntryState
  readonly projectId?: string
  readonly projectTitle?: string
  readonly rect?: CanvasRect
  /** The note file as it was when the file was trashed. */
  readonly noteRaw?: string
  /** The written prompt kept for the clip, when there was one. */
  readonly prompt?: string
  /** The name a restore in progress is moving the file to. */
  readonly restoredName?: string
}

interface TrashRegistry {
  readonly version: typeof REGISTRY_VERSION
  readonly entries: readonly StoredEntry[]
}

type RegistryRead =
  | { readonly ok: true; readonly entries: readonly StoredEntry[] }
  | { readonly ok: false; readonly reason: string }

interface TrashDirs {
  readonly root: string
  readonly files: string
  readonly registry: string
}

/** The paths of the trash inside one media directory. */
function dirsOf(outputDir: string): TrashDirs {
  const root = join(resolve(outputDir), TRASH_DIR)
  return { root, files: join(root, FILES_DIR), registry: join(root, REGISTRY_FILE) }
}

/** Whether ENOENT (a missing file is not a failure here). */
function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
}

/** The kind of a path without following a symlink: a real file, nothing, or something refused. */
async function fileKind(path: string): Promise<'file' | 'missing' | 'unsafe'> {
  try {
    const info = await lstat(path)
    return info.isFile() && !info.isSymbolicLink() ? 'file' : 'unsafe'
  } catch (error: unknown) {
    return isMissing(error) ? 'missing' : 'unsafe'
  }
}

/** Whether a path is strictly inside a directory (after resolving `..`). */
function insideDir(parent: string, child: string): boolean {
  const base = resolve(parent)
  const target = resolve(child)
  return target.startsWith(`${base}${sep}`)
}

/** The source path of a gallery name, only when it stays inside the media dir. */
function sourcePath(outputDir: string, name: string): string | undefined {
  if (safeBasename(name) !== name) return undefined
  const path = resolve(outputDir, name)
  return insideDir(outputDir, path) ? path : undefined
}

/** The stored path of a trash basename, only when it stays inside `.trash/files`. */
function storedPath(filesDir: string, storedName: string): string | undefined {
  if (safeBasename(storedName) !== storedName) return undefined
  const path = resolve(filesDir, storedName)
  return insideDir(filesDir, path) ? path : undefined
}

/** Ensure the trash folders exist and are real directories (never symlinks). */
async function ensureDirs(outputDir: string): Promise<TrashDirs> {
  const dirs = dirsOf(outputDir)
  await mkdir(dirs.root, { recursive: true, mode: 0o700 })
  const rootInfo = await lstat(dirs.root)
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) {
    throw new HttpError(500, message('trash.registryUnreadable'))
  }
  await mkdir(dirs.files, { recursive: true, mode: 0o700 })
  const filesInfo = await lstat(dirs.files)
  if (!filesInfo.isDirectory() || filesInfo.isSymbolicLink()) {
    throw new HttpError(500, message('trash.registryUnreadable'))
  }
  return dirs
}

/** Whether a raw value is a record with the given fields. */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function rectOf(value: unknown, id: string): CanvasRect | undefined {
  const record = recordOf(value)
  if (record === undefined) return undefined
  const x = finiteNumber(record['x'])
  const y = finiteNumber(record['y'])
  const w = finiteNumber(record['w'])
  const h = finiteNumber(record['h'])
  if (x === undefined || y === undefined || w === undefined || h === undefined) return undefined
  const scale = finiteNumber(record['scale'])
  return { id, x, y, w, h, ...scale === undefined ? {} : { scale } }
}

/**
 * Check one registry entry's shape. Structural problems make the registry
 * unreadable; an unusable date is left in the entry for the sweep to refuse.
 * @param raw - the parsed entry.
 * @returns the entry, or undefined when it is not one this module wrote.
 */
function sanitizeEntry(raw: unknown): StoredEntry | undefined {
  const record = recordOf(raw)
  if (record === undefined) return undefined
  const id = record['id']
  const name = record['name']
  const storedName = record['storedName']
  const size = finiteNumber(record['size'])
  const mtime = finiteNumber(record['mtime'])
  const kind = record['kind']
  const state = record['state']
  if (typeof id !== 'string' || !ENTRY_ID.test(id)) return undefined
  if (typeof name !== 'string' || safeBasename(name) !== name) return undefined
  if (typeof storedName !== 'string' || safeBasename(storedName) !== storedName) return undefined
  if (size === undefined || mtime === undefined) return undefined
  if (typeof kind !== 'string' || !(MEDIA_KINDS as readonly string[]).includes(kind)) return undefined
  if (state !== 'moving' && state !== 'trashed' && state !== 'restoring') return undefined
  const projectId = typeof record['projectId'] === 'string' && record['projectId'].length > 0 && !record['projectId'].includes('/')
    ? record['projectId']
    : undefined
  const projectTitle = typeof record['projectTitle'] === 'string' ? record['projectTitle'].slice(0, 200) : undefined
  const rect = rectOf(record['rect'], name)
  const noteRaw = typeof record['noteRaw'] === 'string' ? record['noteRaw'] : undefined
  const prompt = typeof record['prompt'] === 'string' ? record['prompt'] : undefined
  const restoredName = typeof record['restoredName'] === 'string' && safeBasename(record['restoredName']) === record['restoredName']
    ? record['restoredName']
    : undefined
  return {
    id,
    name,
    storedName,
    size,
    mtime,
    kind: kind as MediaKind,
    // Kept verbatim: the sweep refuses anything that is not a valid number.
    deletedAt: record['deletedAt'],
    state,
    ...projectId === undefined ? {} : { projectId },
    ...projectTitle === undefined || projectTitle.length === 0 ? {} : { projectTitle },
    ...rect === undefined ? {} : { rect },
    ...noteRaw === undefined ? {} : { noteRaw },
    ...prompt === undefined ? {} : { prompt },
    ...restoredName === undefined ? {} : { restoredName },
  }
}

/**
 * Read and validate the registry, strictly: a corrupt or unreadable file is
 * reported as not ok so callers never delete or overwrite anything based on it.
 * @param dirs - the trash paths.
 * @returns the entries, or why the registry cannot be trusted.
 */
async function readRegistry(dirs: TrashDirs): Promise<RegistryRead> {
  let rootInfo: Awaited<ReturnType<typeof lstat>>
  try {
    rootInfo = await lstat(dirs.root)
  } catch (error: unknown) {
    if (isMissing(error)) return { ok: true, entries: [] }
    return { ok: false, reason: `trash directory unreadable: ${String(error)}` }
  }
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) {
    return { ok: false, reason: 'trash directory is not a real directory' }
  }
  let registryInfo: Awaited<ReturnType<typeof lstat>>
  try {
    registryInfo = await lstat(dirs.registry)
  } catch (error: unknown) {
    if (isMissing(error)) return { ok: true, entries: [] }
    return { ok: false, reason: `trash registry unreadable: ${String(error)}` }
  }
  if (!registryInfo.isFile() || registryInfo.isSymbolicLink()) {
    return { ok: false, reason: 'trash registry is not a regular file' }
  }
  let raw: string
  try {
    raw = await readFile(dirs.registry, 'utf8')
  } catch (error: unknown) {
    return { ok: false, reason: `trash registry unreadable: ${String(error)}` }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch (error: unknown) {
    return { ok: false, reason: `trash registry is not JSON: ${String(error)}` }
  }
  const record = recordOf(parsed)
  if (record === undefined || record['version'] !== REGISTRY_VERSION || !Array.isArray(record['entries'])) {
    return { ok: false, reason: 'trash registry has an unknown shape' }
  }
  const entries: StoredEntry[] = []
  for (const item of record['entries']) {
    const entry = sanitizeEntry(item)
    if (entry === undefined) return { ok: false, reason: 'trash registry holds a malformed entry' }
    entries.push(entry)
  }
  return { ok: true, entries }
}

/** Write the registry atomically. Called with the trash lock held. */
async function writeRegistry(dirs: TrashDirs, entries: readonly StoredEntry[]): Promise<void> {
  const registry: TrashRegistry = { version: REGISTRY_VERSION, entries }
  await writeFileAtomic(dirs.registry, `${JSON.stringify(registry, null, 1)}\n`, { mode: 0o600, dirMode: 0o700 })
}

/** The queue key serializing every change to one media directory's trash. */
function lockKey(outputDir: string): string {
  return `trash:${resolve(outputDir)}`
}

/** Run `work` with the trash lock held. */
function withLock<T>(outputDir: string, work: () => Promise<T>): Promise<T> {
  return serialized(lockKey(outputDir), work)
}

/**
 * Reconcile pending registry entries after a crash, inside the lock.
 * @param outputDir - the media directory.
 * @param dirs - the trash paths.
 * @param entries - entries read from disk.
 * @returns the entries to keep and whether they changed.
 */
async function reconcileLocked(
  outputDir: string,
  dirs: TrashDirs,
  entries: readonly StoredEntry[],
): Promise<{ entries: StoredEntry[]; changed: boolean }> {
  const kept: StoredEntry[] = []
  let changed = false
  for (const entry of entries) {
    const dest = storedPath(dirs.files, entry.storedName)
    const src = sourcePath(outputDir, entry.name)
    if (dest === undefined || src === undefined) {
      kept.push(entry)
      continue
    }
    const destKind = await fileKind(dest)
    if (entry.state === 'moving') {
      if (destKind === 'file') {
        // The rename landed before the crash: finalize the trash.
        kept.push({ ...entry, state: 'trashed' })
        changed = true
        // A file that took the old name meanwhile owns its note and position.
        if (await fileKind(src) === 'missing') await finishTrashMetadata(outputDir, entry.name)
      } else if (destKind === 'missing') {
        // The rename never happened (the file is still in the gallery), or both
        // paths are gone: drop the pending entry and leave the gallery alone.
        changed = true
      }
      // An unsafe store path is never followed or deleted: keep the entry.
      else {
        kept.push(entry)
      }
      continue
    }
    if (entry.state === 'restoring') {
      const target = entry.restoredName === undefined ? undefined : sourcePath(outputDir, entry.restoredName)
      const targetKind = target === undefined ? 'unsafe' : await fileKind(target)
      if (destKind === 'missing' && target !== undefined && targetKind === 'file') {
        // The rename landed and the process died before the metadata and the
        // registry removal: finish the restore.
        await finishRestoreMetadata(outputDir, entry, entry.restoredName as string)
        changed = true
        continue
      }
      // The rename had not landed, or the chosen name was taken meanwhile:
      // put the entry back as trashed and drop the chosen name. The file is
      // still in `.trash/files`.
      if (destKind === 'file') {
        const { restoredName: _dropped, ...rest } = entry
        kept.push({ ...rest, state: 'trashed' })
        changed = true
        continue
      }
      kept.push(entry)
      continue
    }
    kept.push(entry)
  }
  return { entries: kept, changed }
}

/** Cleanup a file's active metadata after its rename into the trash landed. */
async function finishTrashMetadata(outputDir: string, name: string): Promise<void> {
  forgetGalleryListing(outputDir)
  await Promise.all([
    forgetPlacedItem(name).catch(() => undefined),
    forgetNote(name),
    forgetWrittenPrompt(name),
  ])
  forgetSeen(name)
}

/** Put a restored file's note, prompt, thumbnails and project place back. */
async function finishRestoreMetadata(outputDir: string, entry: StoredEntry, restoredName: string): Promise<void> {
  if (entry.noteRaw !== undefined) {
    await restoreNoteRaw(restoredName, entry.noteRaw).catch(() => undefined)
  }
  if (entry.prompt !== undefined) {
    await rememberWrittenPrompt(restoredName, entry.prompt)
  }
  await carryThumbs(entry.name, restoredName, thumbStampOf(entry.size, entry.mtime)).catch(() => undefined)
  await restoreTrashedItem({
    originalName: entry.name,
    restoredName,
    ...entry.projectId === undefined ? {} : { projectId: entry.projectId },
    ...entry.rect === undefined ? {} : { rect: entry.rect },
  }).catch(() => undefined)
  forgetGalleryListing(outputDir)
}

/** Read the registry and reconcile pending entries; refuse a corrupt one. */
async function readReconciled(outputDir: string, dirs: TrashDirs): Promise<readonly StoredEntry[]> {
  const read = await readRegistry(dirs)
  if (!read.ok) throw new HttpError(500, message('trash.registryUnreadable'))
  const { entries, changed } = await reconcileLocked(outputDir, dirs, read.entries)
  if (changed) await writeRegistry(dirs, entries)
  return entries
}

/* -------------------------------------------------------- Instagram guard */

/**
 * The active Instagram queue files that name one gallery file.
 *
 * Checked before trashing: deleting a file a scheduled post or story still
 * needs would break the queue later, at publish time, with a notice the owner
 * did not ask for. Published posts are history and do not hold the file.
 * @param outputDir - the gallery folder.
 * @param name - the gallery basename being trashed.
 * @returns true when an active queue entry references the file.
 */
async function instagramQueueReferences(outputDir: string, name: string): Promise<boolean> {
  let stateDir = dataPath('social')
  const config = await readJsonObject(dataPath('plugins', 'instagram', 'config.json'))
  if (config !== undefined && typeof config['stateDir'] === 'string' && config['stateDir'].trim() !== '') {
    const configured = config['stateDir'].trim()
    stateDir = isAbsolute(configured) ? configured : resolve(configured)
  }
  const posts = await readJsonArray(join(stateDir, 'posts.json'))
  for (const entry of posts) {
    const record = recordOf(entry)
    if (record === undefined || record['status'] === 'published') continue
    const files = record['files']
    if (Array.isArray(files) && files.includes(name)) return true
  }
  const stories = await readJsonArray(join(stateDir, 'stories.json'))
  const expected = resolve(outputDir, name)
  for (const entry of stories) {
    const record = recordOf(entry)
    if (record === undefined || record['status'] === 'published') continue
    const file = record['file']
    if (typeof file !== 'string') continue
    if (file === name || resolve(file) === expected || resolve(file).endsWith(`${sep}${name}`)) return true
  }
  return false
}

async function readJsonObject(path: string): Promise<Record<string, unknown> | undefined> {
  try {
    return recordOf(JSON.parse(await readFile(path, 'utf8')) as unknown)
  } catch {
    return undefined
  }
}

async function readJsonArray(path: string): Promise<unknown[]> {
  try {
    const parsed = JSON.parse(await readFile(path, 'utf8')) as unknown
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/* ---------------------------------------------------------------- trashing */

/** What trashing one file did. */
export interface TrashOutcome {
  /** False when the file was not there (a no-op success, like before). */
  readonly trashed: boolean
  readonly id?: string
  readonly name: string
}

/**
 * Move one gallery file into the 30-day trash.
 *
 * @param outputDir - the media directory.
 * @param name - the gallery basename.
 * @param options.projectId - the project the deletion came from, when the page knows it.
 * @returns whether the file was moved and the trash entry id.
 * @throws {HttpError} 400 when the name is not a gallery basename, 409 when an
 *   active Instagram queue entry needs the file, 500 when the registry is unreadable.
 */
export async function trashGalleryItem(
  outputDir: string,
  name: string,
  options: { readonly projectId?: string; readonly rect?: CanvasRect } = {},
): Promise<TrashOutcome> {
  const safe = safeBasename(name)
  if (safe !== name) throw new HttpError(400, message('gallery.notAFile', { name }))
  if (await instagramQueueReferences(outputDir, safe)) {
    throw new HttpError(409, message('trash.queued', { name: safe }))
  }
  const origin = await trashOriginOf(safe, options.projectId)
  const rect = options.rect ?? origin.rect
  return await withLock(outputDir, async () => {
    const dirs = await ensureDirs(outputDir)
    const entries = await readReconciled(outputDir, dirs)
    const src = sourcePath(outputDir, safe)
    if (src === undefined) throw new HttpError(400, message('gallery.notAFile', { name: safe }))
    if (await fileKind(src) !== 'file') {
      if (await fileKind(src) === 'missing') return { trashed: false, name: safe }
      throw new HttpError(400, message('gallery.notAFile', { name: safe }))
    }
    const info = await lstat(src)
    const kind = kindOf(safe)
    if (kind === undefined) throw new HttpError(400, message('gallery.notAFile', { name: safe }))
    const [noteRaw, prompt] = await Promise.all([captureNoteRaw(safe), recallWrittenPrompt(safe)])
    const id = `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`
    const ext = extname(safe)
    const storedName = `${id}${/^\.[A-Za-z0-9]{1,10}$/.test(ext) ? ext.toLowerCase() : ''}`
    const dest = storedPath(dirs.files, storedName)
    if (dest === undefined) throw new HttpError(500, message('trash.registryUnreadable'))
    const entry: StoredEntry = {
      id,
      name: safe,
      storedName,
      size: info.size,
      mtime: info.mtimeMs,
      kind,
      deletedAt: Date.now(),
      state: 'moving',
      ...origin.projectId === undefined ? {} : { projectId: origin.projectId },
      ...origin.projectTitle === undefined ? {} : { projectTitle: origin.projectTitle },
      ...rect === undefined ? {} : { rect: { ...rect, id: safe } },
      ...noteRaw === undefined ? {} : { noteRaw },
      ...prompt === undefined ? {} : { prompt },
    }
    // The intent is durable first; a crash before the rename leaves the file
    // in the gallery and recovery drops the pending entry.
    await writeRegistry(dirs, [...entries, entry])
    try {
      await renameWithRetry(src, dest)
    } catch (error: unknown) {
      await writeRegistry(dirs, entries).catch(() => undefined)
      throw error
    }
    try {
      await writeRegistry(dirs, [...entries, { ...entry, state: 'trashed' }])
    } catch {
      // The pending entry is already durable and the next read finalizes it.
    }
    await finishTrashMetadata(outputDir, safe)
    return { trashed: true, id, name: safe }
  })
}

/* --------------------------------------------------------------- restoring */

/** Choose a free name beside `name` (never overwriting a file already there). */
async function freeNameFor(outputDir: string, name: string): Promise<string> {
  const ext = extname(name)
  const stem = name.slice(0, name.length - ext.length)
  for (let n = 2; n < 1000; n += 1) {
    const candidate = `${stem}-${String(n)}${ext}`
    if (safeBasename(candidate) !== candidate) continue
    const path = sourcePath(outputDir, candidate)
    if (path === undefined) continue
    if (await fileKind(path) === 'missing') return candidate
  }
  throw new HttpError(409, message('trash.cannotMove', { name }))
}

/**
 * Restore trashed files, one or several, to their original names (or a free
 * name beside it when the old one is occupied), their projects and positions,
 * with their notes, prompts and thumbnails.
 * @param outputDir - the media directory.
 * @param ids - trash entry ids.
 * @returns what was restored and which ids failed.
 * @throws {HttpError} 500 when the registry is unreadable.
 */
export async function restoreTrashEntries(
  outputDir: string,
  ids: readonly string[],
): Promise<TrashRestoreResult> {
  const wanted = [...new Set(ids)]
  const restored: { readonly id: string; readonly name: string; readonly restoredName?: string }[] = []
  const errors: { readonly id: string; readonly error: string }[] = []
  await withLock(outputDir, async () => {
    const dirs = await ensureDirs(outputDir)
    const entries = [...await readReconciled(outputDir, dirs)]
    let changed = false
    for (const id of wanted) {
      if (!ENTRY_ID.test(id)) {
        errors.push({ id, error: message('trash.badId') })
        continue
      }
      const index = entries.findIndex(entry => entry.id === id)
      const entry = index < 0 ? undefined : entries[index]
      if (entry === undefined) {
        errors.push({ id, error: message('trash.notFound', { id }) })
        continue
      }
      if (entry.state === 'moving') {
        errors.push({ id, error: message('trash.notFound', { id }) })
        continue
      }
      const dest = storedPath(dirs.files, entry.storedName)
      if (dest === undefined) {
        errors.push({ id, error: message('trash.cannotMove', { name: entry.name }) })
        continue
      }
      if (await fileKind(dest) !== 'file') {
        errors.push({ id, error: message('trash.notFound', { id }) })
        continue
      }
      const original = sourcePath(outputDir, entry.name)
      if (original === undefined) {
        errors.push({ id, error: message('trash.cannotMove', { name: entry.name }) })
        continue
      }
      let restoredName = entry.name
      if (await fileKind(original) !== 'missing') {
        try {
          restoredName = await freeNameFor(outputDir, entry.name)
        } catch (error: unknown) {
          errors.push({ id, error: error instanceof Error ? error.message : String(error) })
          continue
        }
      }
      const target = sourcePath(outputDir, restoredName)
      if (target === undefined) {
        errors.push({ id, error: message('trash.badId') })
        continue
      }
      const restoring: StoredEntry = { ...entry, state: 'restoring', restoredName }
      // The restore intent is durable before the rename, so a crash halfway
      // is completed on the next read instead of leaving an orphan in `.trash`.
      entries[index] = restoring
      await writeRegistry(dirs, entries)
      try {
        await renameWithRetry(dest, target)
      } catch (error: unknown) {
        entries[index] = { ...entry, state: 'trashed' }
        await writeRegistry(dirs, entries).catch(() => undefined)
        errors.push({ id, error: error instanceof Error ? error.message : String(error) })
        continue
      }
      await finishRestoreMetadata(outputDir, restoring, restoredName)
      entries.splice(index, 1)
      await writeRegistry(dirs, entries).catch(() => undefined)
      changed = true
      restored.push(restoredName === entry.name ? { id, name: entry.name } : { id, name: entry.name, restoredName })
    }
    if (changed) forgetGalleryListing(outputDir)
  })
  return { restored, errors }
}

/* ---------------------------------------------------------- deleting forever */

/** Remove one entry's file and registry line, with the lock held. */
async function deleteEntryLocked(
  outputDir: string,
  dirs: TrashDirs,
  entry: StoredEntry,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const dest = storedPath(dirs.files, entry.storedName)
  if (dest === undefined) return { ok: false, error: message('trash.cannotMove', { name: entry.name }) }
  const kind = await fileKind(dest)
  if (kind === 'unsafe') return { ok: false, error: message('trash.cannotMove', { name: entry.name }) }
  if (kind === 'file') {
    try {
      await unlinkWithRetry(dest)
    } catch (error: unknown) {
      if (!isMissing(error)) return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }
  const stamp = thumbStampOf(entry.size, entry.mtime)
  await forgetThumbsForStamp(entry.name, stamp).catch(() => undefined)
  // Only when no newer file took the name: its note/prompt/position are its own.
  const original = sourcePath(outputDir, entry.name)
  if (original !== undefined && await fileKind(original) === 'missing') {
    await Promise.all([
      forgetNote(entry.name),
      forgetWrittenPrompt(entry.name),
    ])
    forgetSeen(entry.name)
  }
  forgetGalleryListing(outputDir)
  return { ok: true }
}

/**
 * Permanently delete selected entries from the trash. An entry whose stored
 * path is unsafe or whose file cannot be removed stays in the registry.
 * @param outputDir - the media directory.
 * @param ids - trash entry ids.
 * @throws {HttpError} 500 when the registry is unreadable.
 */
export async function deleteTrashEntries(
  outputDir: string,
  ids: readonly string[],
): Promise<{ readonly deleted: readonly string[]; readonly errors: readonly { readonly id: string; readonly error: string }[] }> {
  const deleted: string[] = []
  const errors: { readonly id: string; readonly error: string }[] = []
  await withLock(outputDir, async () => {
    const dirs = await ensureDirs(outputDir)
    let entries = [...await readReconciled(outputDir, dirs)]
    let changed = false
    for (const id of [...new Set(ids)]) {
      if (!ENTRY_ID.test(id)) {
        errors.push({ id, error: message('trash.badId') })
        continue
      }
      const index = entries.findIndex(entry => entry.id === id)
      const entry = index < 0 ? undefined : entries[index]
      if (entry === undefined) {
        errors.push({ id, error: message('trash.notFound', { id }) })
        continue
      }
      if (entry.state !== 'trashed') {
        errors.push({ id, error: message('trash.notFound', { id }) })
        continue
      }
      const result = await deleteEntryLocked(outputDir, dirs, entry)
      if (!result.ok) {
        errors.push({ id, error: result.error })
        continue
      }
      entries.splice(index, 1)
      deleted.push(id)
      changed = true
    }
    if (changed) await writeRegistry(dirs, entries)
  })
  return { deleted, errors }
}

/**
 * Empty the trash completely, keeping any entry whose stored path cannot be
 * verified (so a hostile registry can never delete outside `.trash/files`).
 * @param outputDir - the media directory.
 * @throws {HttpError} 500 when the registry is unreadable.
 */
export async function emptyTrash(outputDir: string): Promise<{ readonly deleted: number; readonly errors: readonly string[] }> {
  let count = 0
  const errors: string[] = []
  await withLock(outputDir, async () => {
    const dirs = await ensureDirs(outputDir)
    const entries = await readReconciled(outputDir, dirs)
    const kept: StoredEntry[] = []
    let changed = false
    for (const entry of entries) {
      if (entry.state !== 'trashed') {
        kept.push(entry)
        continue
      }
      const result = await deleteEntryLocked(outputDir, dirs, entry)
      if (!result.ok) {
        errors.push(result.error)
        kept.push(entry)
        continue
      }
      count += 1
      changed = true
    }
    if (changed) await writeRegistry(dirs, kept)
  })
  return { deleted: count, errors }
}

/* ------------------------------------------------------- automatic cleanup */

/**
 * Lists the trash as the page shows it, reconciling pending entries on the way.
 * @param outputDir - the media directory.
 * @param now - the moment days-left is computed at.
 * @returns entries (or `corrupt: true` when the registry cannot be read).
 */
export async function listTrash(outputDir: string, now: number = Date.now()): Promise<TrashList> {
  const dirs = dirsOf(outputDir)
  return await withLock(outputDir, async () => {
    const read = await readRegistry(dirs)
    if (!read.ok) {
      console.warn(`[imagine] ${read.reason}`)
      return { entries: [], corrupt: true }
    }
    let entries = read.entries
    if (await lstat(dirs.root).then(info => info.isDirectory() && !info.isSymbolicLink(), () => false)) {
      const reconciled = await reconcileLocked(outputDir, dirs, entries)
      entries = reconciled.entries
      if (reconciled.changed) await writeRegistry(dirs, entries).catch(() => undefined)
    }
    return { entries: entries.filter(entry => entry.state === 'trashed').map(entry => viewOf(entry, now)) }
  })
}

/** The page's view of one entry. */
function viewOf(entry: StoredEntry, now: number): TrashEntryView {
  const deletedAt = typeof entry.deletedAt === 'number' && Number.isFinite(entry.deletedAt) && entry.deletedAt > 0
    ? entry.deletedAt
    : null
  const expiresAt = deletedAt === null ? null : deletedAt + TRASH_RETENTION_MS
  const daysLeft = expiresAt === null ? null : Math.max(0, Math.ceil((expiresAt - now) / DAY_MS))
  return {
    id: entry.id,
    name: entry.name,
    kind: entry.kind,
    size: entry.size,
    deletedAt,
    expiresAt,
    daysLeft,
    ...entry.projectId === undefined ? {} : { projectId: entry.projectId },
    ...entry.projectTitle === undefined ? {} : { projectTitle: entry.projectTitle },
  }
}

/**
 * Permanently delete the entries whose written date is at least 30 full days
 * old. Runs at startup and hourly; also exported for tests with a simulated
 * clock.
 *
 * Never deletes when the registry is corrupt, and leaves alone any entry whose
 * stored path is unsafe, whose date is missing/unreadable/in the future, or
 * whose file could not be removed.
 * @param outputDir - the media directory.
 * @param now - the current instant (epoch ms).
 * @returns the ids removed and how many entries were left alone.
 */
export async function purgeExpiredTrash(
  outputDir: string,
  now: number = Date.now(),
): Promise<{ readonly deleted: readonly string[]; readonly skipped: number; readonly corrupt?: boolean }> {
  const dirs = dirsOf(outputDir)
  return await withLock(outputDir, async () => {
    const read = await readRegistry(dirs)
    if (!read.ok) {
      console.warn(`[imagine] trash cleanup skipped: ${read.reason}`)
      return { deleted: [], skipped: 0, corrupt: true }
    }
    if (read.entries.length === 0) return { deleted: [], skipped: 0 }
    if (!await lstat(dirs.root).then(info => info.isDirectory() && !info.isSymbolicLink(), () => false)) {
      return { deleted: [], skipped: read.entries.length, corrupt: true }
    }
    const dirsReady: TrashDirs = {
      root: dirs.root,
      files: dirs.files,
      registry: dirs.registry,
    }
    const reconciled = await reconcileLocked(outputDir, dirsReady, read.entries)
    const entries = reconciled.entries
    const kept: StoredEntry[] = []
    const deleted: string[] = []
    let skipped = 0
    let changed = reconciled.changed
    for (const entry of entries) {
      const deletedAt = entry.deletedAt
      if (typeof deletedAt !== 'number' || !Number.isFinite(deletedAt) || deletedAt <= 0 || deletedAt > now) {
        skipped += 1
        kept.push(entry)
        continue
      }
      const expiresAt = deletedAt + TRASH_RETENTION_MS
      if (!Number.isFinite(expiresAt) || now < expiresAt) {
        kept.push(entry)
        continue
      }
      if (entry.state === 'trashed') {
        const dest = storedPath(dirsReady.files, entry.storedName)
        if (dest === undefined || await fileKind(dest) === 'unsafe') {
          skipped += 1
          kept.push(entry)
          continue
        }
        const kind = await fileKind(dest)
        if (kind === 'file') {
          try {
            await unlinkWithRetry(dest)
          } catch (error: unknown) {
            if (!isMissing(error)) {
              skipped += 1
              kept.push(entry)
              continue
            }
          }
        }
        const stamp = thumbStampOf(entry.size, entry.mtime)
        await forgetThumbsForStamp(entry.name, stamp).catch(() => undefined)
        const original = sourcePath(outputDir, entry.name)
        if (original !== undefined && await fileKind(original) === 'missing') {
          await Promise.all([forgetNote(entry.name), forgetWrittenPrompt(entry.name)])
          forgetSeen(entry.name)
        }
        forgetGalleryListing(outputDir)
        deleted.push(entry.id)
        changed = true
        continue
      }
      kept.push(entry)
    }
    if (changed) {
      try {
        await writeRegistry(dirsReady, kept)
      } catch (error: unknown) {
        console.warn(`[imagine] trash cleanup could not write the registry: ${String(error)}`)
      }
    }
    return { deleted, skipped }
  })
}

/**
 * Start the automatic trash cleanup: once at startup and then periodically.
 * @param outputDir - the media directory.
 * @param intervalMs - how often to sweep after the startup run.
 * @returns the disposer that stops the timer.
 */
export function startTrashCleanup(outputDir: string, intervalMs: number = TRASH_CLEANUP_INTERVAL_MS): () => void {
  const run = (): void => {
    void purgeExpiredTrash(outputDir).then((result) => {
      if (result.deleted.length > 0) console.log(`[imagine] trash: removed ${String(result.deleted.length)} expired files`)
      if (result.skipped > 0) console.warn(`[imagine] trash: ${String(result.skipped)} entries left alone (invalid date or unsafe path)`)
    }, (error: unknown) => {
      console.warn(`[imagine] trash cleanup failed: ${String(error)}`)
    })
  }
  run()
  const timer = setInterval(run, intervalMs)
  timer.unref?.()
  return () => { clearInterval(timer) }
}

/* ------------------------------------------------------------------ routes */

/** Stream a thumbnail of a trashed file from its stored copy. */
async function serveThumb(
  outputDir: string,
  id: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (!ENTRY_ID.test(id)) {
    sendJson(res, 400, { error: message('trash.badId') })
    return
  }
  const dirs = dirsOf(outputDir)
  const read = await readRegistry(dirs)
  if (!read.ok) {
    sendJson(res, 500, { error: message('trash.registryUnreadable') })
    return
  }
  const entry = read.entries.find(candidate => candidate.id === id && candidate.state === 'trashed')
  if (entry === undefined) {
    sendJson(res, 404, { error: message('trash.notFound', { id }) })
    return
  }
  const dest = storedPath(dirs.files, entry.storedName)
  if (dest === undefined || await fileKind(dest) !== 'file') {
    sendJson(res, 404, { error: message('trash.notFound', { id }) })
    return
  }
  const url = new URL(req.url ?? '/', 'http://x')
  const width = thumbWidthFor(url.searchParams.get('w') ?? '256') ?? 256
  if (entry.kind === 'audio') {
    sendJson(res, 404, { error: message('gallery.notAFile', { name: entry.name }) })
    return
  }
  const thumb = await thumbnailOf(dest, entry.name, width).catch(() => undefined)
  if (thumb === undefined) {
    sendJson(res, 404, { error: message('gallery.notAFile', { name: entry.name }) })
    return
  }
  try {
    const bytes = await readFile(thumb)
    res.writeHead(200, {
      'content-type': 'image/webp',
      'content-length': bytes.byteLength,
      'cache-control': 'no-store',
    })
    res.end(req.method === 'HEAD' ? undefined : bytes)
  } catch {
    sendJson(res, 404, { error: message('trash.notFound', { id }) })
  }
}

/**
 * The `/comfy-trash` route handler:
 * GET lists the trash, GET `<id>/thumb?w=<px>` serves an entry's thumbnail,
 * POST `restore` restores entries, POST `empty` empties the trash, DELETE
 * `<id>` deletes one entry permanently.
 * @param outputDir - the validated media output directory.
 * @returns the route handler.
 */
export function trashHandler(outputDir: string): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  return async (req, res) => {
    const rest = restOf(req, res, '/comfy-trash')
    if (rest === undefined) return
    const method = req.method === 'HEAD' ? 'GET' : req.method ?? 'GET'
    if (rest === '') {
      if (!allowOnly(req, res, 'GET', 'HEAD')) return
      sendJson(res, 200, await listTrash(outputDir))
      return
    }
    if (rest === 'restore') {
      if (method !== 'POST') {
        notAllowed(res, 'POST')
        return
      }
      const body = await readObject<{ ids?: unknown }>(req)
      if (!Array.isArray(body.ids) || body.ids.some(id => typeof id !== 'string')) {
        sendJson(res, 400, { error: message('trash.badId') })
        return
      }
      sendJson(res, 200, await restoreTrashEntries(outputDir, body.ids as string[]))
      return
    }
    if (rest === 'empty') {
      if (method !== 'POST') {
        notAllowed(res, 'POST')
        return
      }
      sendJson(res, 200, { ok: true, ...await emptyTrash(outputDir) })
      return
    }
    const [id, action, ...restParts] = rest.split('/')
    if (id === undefined || id === '' || restParts.length > 0) {
      sendJson(res, 404, { error: message('trash.notFound', { id: rest }) })
      return
    }
    if (action === 'thumb') {
      if (!allowOnly(req, res, 'GET', 'HEAD')) return
      await serveThumb(outputDir, id, req, res)
      return
    }
    if (action !== undefined) {
      sendJson(res, 404, { error: message('trash.notFound', { id: rest }) })
      return
    }
    if (method === 'DELETE') {
      const result = await deleteTrashEntries(outputDir, [id])
      if (result.errors.length > 0 && result.deleted.length === 0) {
        sendJson(res, 404, { error: result.errors[0]?.error ?? message('trash.notFound', { id }) })
        return
      }
      sendJson(res, 200, { ok: true })
      return
    }
    notAllowed(res, 'DELETE')
  }
}

/**
 * Move a file to the trash, or report why not. Kept as a tiny helper for the
 * tests and callers that want the error without the route layer.
 * @param outputDir - the media directory.
 * @param name - the gallery basename.
 * @returns the outcome.
 */
export async function trashAndReport(outputDir: string, name: string): Promise<TrashOutcome> {
  try {
    return await trashGalleryItem(outputDir, name)
  } catch (error: unknown) {
    if (error instanceof HttpError) throw error
    throw new HttpError(500, message('trash.cannotMove', { name }))
  }
}

/** Whether a name refers to a file currently in the trash (never throws). */
export async function isInTrash(outputDir: string, name: string): Promise<boolean> {
  try {
    const read = await readRegistry(dirsOf(outputDir))
    return read.ok && read.entries.some(entry => entry.state === 'trashed' && entry.name === safeBasename(name))
  } catch {
    return false
  }
}
