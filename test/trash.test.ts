/**
 * The 30-day trash: moving files out of the gallery, restoring them with
 * their place and metadata, never overwriting on a name clash, expiring only
 * after 30 full days from the date in the registry, and refusing to delete
 * anything when the registry or a stored path cannot be trusted.
 */
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'

const home = await mkdtemp(join(tmpdir(), 'imagine-trash-'))
process.env.IMAGINE_HOME = home
after(async () => { await rm(home, { recursive: true, force: true }) })

const trash = await import('../server/vendor/tool-comfy/trash.ts')
const { listGallery } = await import('../server/vendor/tool-comfy/gallery.ts')
const store = await import('../server/vendor/tool-comfy/imagine-store.ts')
const notes = await import('../server/vendor/tool-comfy/imagine-notes.ts')
const prompts = await import('../server/vendor/tool-comfy/written-prompts.ts')
const { mediaHandler } = await import('../server/vendor/tool-comfy/media-routes.ts')
const { thumbnailOf, thumbStampOf } = await import('../server/vendor/tool-comfy/media-thumbs.ts')

const DAY = 24 * 60 * 60 * 1000
const ONE_PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

let counter = 0
async function freshMedia(): Promise<string> {
  const dir = join(home, `media-${String(++counter)}`)
  await mkdir(dir, { recursive: true })
  return dir
}

/** Write a file with a fixed, whole-second mtime so the thumb stamp is known. */
async function mediaFile(dir: string, name: string, seconds: number, bytes: Buffer = ONE_PIXEL_PNG): Promise<void> {
  const path = join(dir, name)
  await writeFile(path, bytes)
  await utimes(path, seconds, seconds)
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch {
    return false
  }
}

function project(id: string, title: string, itemNames: readonly string[]): {
  readonly id: string; readonly title: string; readonly createdAt: number;
  readonly itemNames: readonly string[]; readonly jobIds: readonly string[]; readonly messages: readonly []
} {
  return { id, title, createdAt: 1, itemNames, jobIds: [], messages: [] }
}

/** A JSON registry entry as the tests rewrite it. */
interface RegistryFile {
  version: number
  entries: Record<string, unknown>[]
}
async function readRegistry(media: string): Promise<RegistryFile> {
  return JSON.parse(await readFile(join(media, '.trash', 'registry.json'), 'utf8')) as RegistryFile
}
async function writeRegistry(media: string, registry: RegistryFile): Promise<void> {
  await writeFile(join(media, '.trash', 'registry.json'), JSON.stringify(registry))
}
async function trashFileOf(entry: Record<string, unknown>): Promise<string> {
  return join(entry['storedName'] as string)
}

test('a file deleted from the gallery goes to the trash with date, project and position, and restores fully', async () => {
  const media = await freshMedia()
  const name = 'photo-1.png'
  await mediaFile(media, name, 1_700_000_000)
  const pid = 'project-1'
  await store.saveImagineStore({
    projects: [project(pid, 'Progetto uno', [name])],
    placed: { [name]: { id: name, x: 11, y: 22, w: 200, h: 300, scale: 2 } },
  })
  await notes.rememberOrigin(name, { action: 'generate', prompt: 'a red cat on a sofa' })
  await notes.rememberSight(name, 'a cat on a sofa')
  await prompts.rememberWrittenPrompt(name, 'the written clip prompt')
  // A cached thumbnail of this file (the same stamp the server computes).
  const info = await lstat(join(media, name))
  const stamp = thumbStampOf(info.size, info.mtimeMs)
  const thumbDir = join(home, 'comfy', 'thumbs')
  await mkdir(thumbDir, { recursive: true })
  const cachedThumb = join(thumbDir, `${name}.256.${stamp}.webp`)
  await writeFile(cachedThumb, 'thumb-bytes')
  assert.equal(await thumbnailOf(join(media, name), name, 256), cachedThumb)

  const deleted = await trash.trashGalleryItem(media, name, { projectId: pid })
  assert.equal(deleted.trashed, true)
  assert.equal(typeof deleted.id, 'string')
  assert.equal(await exists(join(media, name)), false)
  assert.deepEqual((await listGallery(media)).map(item => item.name), [])
  // The registry is written inside the media folder and holds the metadata.
  const registry = await readRegistry(media)
  assert.equal(registry.entries.length, 1)
  const entry = registry.entries[0]
  assert.equal(entry?.['name'], name)
  assert.equal(entry?.['state'], 'trashed')
  assert.equal(entry?.['projectId'], pid)
  assert.equal(entry?.['projectTitle'], 'Progetto uno')
  assert.deepEqual(entry?.['rect'], { id: name, x: 11, y: 22, w: 200, h: 300, scale: 2 })
  assert.equal(typeof entry?.['deletedAt'], 'number')
  assert.equal(await exists(join(media, '.trash', 'files', entry?.['storedName'] as string)), true)
  // The active metadata was taken off the live folders, kept in the entry.
  assert.equal(await notes.recallNote(name), undefined)
  assert.equal(await prompts.recallWrittenPrompt(name), undefined)
  assert.equal((await store.loadImagineStore()).placed[name], undefined)
  // The cached thumbnail stays with the trashed copy and can be served from
  // the stored file without cutting it again.
  const storedName = entry?.['storedName'] as string
  assert.equal(await thumbnailOf(join(media, '.trash', 'files', storedName), name, 256), cachedThumb)

  // The list shows the days left and the project title.
  const listed = await trash.listTrash(media, (entry?.['deletedAt'] as number) + 1000)
  assert.equal(listed.entries.length, 1)
  assert.equal(listed.entries[0]?.name, name)
  assert.equal(listed.entries[0]?.projectTitle, 'Progetto uno')
  assert.equal(listed.entries[0]?.daysLeft, 30)

  const restored = await trash.restoreTrashEntries(media, [deleted.id as string])
  assert.deepEqual(restored.errors, [])
  assert.deepEqual(restored.restored, [{ id: deleted.id, name }])
  assert.equal(await exists(join(media, name)), true)
  assert.deepEqual(await readFile(join(media, name)), ONE_PIXEL_PNG)
  assert.deepEqual((await listGallery(media)).map(item => item.name), [name])
  assert.equal((await trash.listTrash(media)).entries.length, 0)
  // The note, prompt, project membership and canvas position came back.
  assert.deepEqual(await notes.recallNote(name), {
    origin: { action: 'generate', prompt: 'a red cat on a sofa' },
    sight: 'a cat on a sofa',
  })
  assert.equal(await prompts.recallWrittenPrompt(name), 'the written clip prompt')
  assert.equal(await thumbnailOf(join(media, name), name, 256), cachedThumb)
  assert.deepEqual(await readFile(cachedThumb), Buffer.from('thumb-bytes'))
  const after = await store.loadImagineStore()
  assert.deepEqual(after.projects.find(item => item.id === pid)?.itemNames, [name])
  assert.deepEqual(after.placed[name], { id: name, x: 11, y: 22, w: 200, h: 300, scale: 2 })
})

test('restoring several files never overwrites an occupied name and carries the metadata', async () => {
  const media = await freshMedia()
  const first = 'clash.png'
  const second = 'other.png'
  await mediaFile(media, first, 1_700_000_100)
  await mediaFile(media, second, 1_700_000_120)
  const pid = 'project-clash'
  await store.saveImagineStore({
    projects: [project(pid, 'Clash project', [first, second])],
    placed: {
      [first]: { id: first, x: 1, y: 2, w: 100, h: 120 },
      [second]: { id: second, x: 3, y: 4, w: 110, h: 130 },
    },
  })
  await notes.rememberOrigin(first, { action: 'generate', prompt: 'old first' })
  await notes.rememberOrigin(second, { action: 'generate', prompt: 'second' })
  await prompts.rememberWrittenPrompt(first, 'first prompt')
  const firstInfo = await lstat(join(media, first))
  const firstStamp = thumbStampOf(firstInfo.size, firstInfo.mtimeMs)
  const thumbDir = join(home, 'comfy', 'thumbs')
  await mkdir(thumbDir, { recursive: true })
  const oldThumb = join(thumbDir, `${first}.256.${firstStamp}.webp`)
  await writeFile(oldThumb, 'first-thumb')
  assert.equal(await thumbnailOf(join(media, first), first, 256), oldThumb)

  const one = await trash.trashGalleryItem(media, first)
  const two = await trash.trashGalleryItem(media, second)
  // Another file took the old name while the first was in the trash.
  const replacement = Buffer.from('a new file with the same name')
  await writeFile(join(media, first), replacement)

  const result = await trash.restoreTrashEntries(media, [one.id as string, two.id as string])
  assert.deepEqual(result.errors, [])
  assert.equal(result.restored.length, 2)
  const restoredFirst = result.restored.find(entry => entry.id === one.id)
  assert.equal(restoredFirst?.name, first)
  assert.equal(restoredFirst?.restoredName, 'clash-2.png')
  assert.deepEqual(result.restored.find(entry => entry.id === two.id), { id: two.id, name: second })
  // The occupied name kept its new contents; the restored file is beside it.
  assert.deepEqual(await readFile(join(media, first)), replacement)
  assert.deepEqual(await readFile(join(media, 'clash-2.png')), ONE_PIXEL_PNG)
  assert.deepEqual((await listGallery(media)).map(item => item.name).sort(), [first, second, 'clash-2.png'].sort())
  assert.deepEqual(await notes.recallNote('clash-2.png'), { origin: { action: 'generate', prompt: 'old first' } })
  assert.equal(await prompts.recallWrittenPrompt('clash-2.png'), 'first prompt')
  const movedThumb = join(thumbDir, `clash-2.png.256.${firstStamp}.webp`)
  assert.equal(await thumbnailOf(join(media, 'clash-2.png'), 'clash-2.png', 256), movedThumb)
  assert.equal(await exists(oldThumb), false)
  assert.equal(await notes.recallNote(first), undefined)
  const saved = await store.loadImagineStore()
  assert.ok(saved.projects.find(item => item.id === pid)?.itemNames.includes('clash-2.png'))
  assert.deepEqual(saved.placed['clash-2.png'], { id: 'clash-2.png', x: 1, y: 2, w: 100, h: 120 })
  assert.deepEqual(saved.placed[second], { id: second, x: 3, y: 4, w: 110, h: 130 })
})

test('when the project is gone the file still restores to the gallery, without recreating the project', async () => {
  const media = await freshMedia()
  const name = 'orphan.png'
  await mediaFile(media, name, 1_700_000_200)
  const pid = 'project-gone'
  await store.saveImagineStore({
    projects: [project(pid, 'To delete', [name])],
    placed: { [name]: { id: name, x: 5, y: 6, w: 80, h: 90 } },
  })
  const trashed = await trash.trashGalleryItem(media, name, { projectId: pid })
  await store.saveImagineStore({ deleted: { [pid]: Date.now() }, projects: [] })
  assert.equal((await store.loadImagineStore()).projects.some(item => item.id === pid), false)

  const result = await trash.restoreTrashEntries(media, [trashed.id as string])
  assert.deepEqual(result.errors, [])
  assert.equal(await exists(join(media, name)), true)
  const saved = await store.loadImagineStore()
  assert.equal(saved.projects.some(item => item.id === pid), false, 'a deleted project is not resurrected')
  assert.deepEqual(saved.placed[name], { id: name, x: 5, y: 6, w: 80, h: 90 })
})

test('the automatic sweep keeps 29-day files, deletes at 30 full days and after 31', async () => {
  const media = await freshMedia()
  const names = ['old-29.png', 'old-30.png', 'old-31.png']
  for (const [index, name] of names.entries()) await mediaFile(media, name, 1_700_000_300 + index)
  const ids: string[] = []
  for (const name of names) ids.push((await trash.trashGalleryItem(media, name)).id as string)
  const now = 1_800_000_000_000
  const registry = await readRegistry(media)
  for (const entry of registry.entries) {
    if (entry['name'] === 'old-29.png') entry['deletedAt'] = now - 29 * DAY
    if (entry['name'] === 'old-30.png') entry['deletedAt'] = now - 30 * DAY
    if (entry['name'] === 'old-31.png') entry['deletedAt'] = now - 31 * DAY
  }
  await writeRegistry(media, registry)

  const result = await trash.purgeExpiredTrash(media, now)
  assert.equal(result.corrupt, undefined)
  assert.equal(result.deleted.length, 2)
  assert.ok(result.deleted.includes(ids[1] as string), '30 full days deletes')
  assert.ok(result.deleted.includes(ids[2] as string), 'past 30 days deletes')
  assert.equal(result.deleted.includes(ids[0] as string), false, '29 days stays')
  const left = await readRegistry(media)
  assert.deepEqual(left.entries.map(entry => entry['name']), ['old-29.png'])
  assert.equal(await exists(join(media, '.trash', 'files', (registry.entries[0]?.['storedName'] as string))), true)
  for (const entry of registry.entries.slice(1)) {
    assert.equal(await exists(join(media, '.trash', 'files', await trashFileOf(entry))), false)
  }
  // A second sweep with the same clock leaves the 29-day file alone and is stable.
  assert.equal((await trash.purgeExpiredTrash(media, now)).deleted.length, 0)
})

test('a corrupt registry deletes nothing, and lists as corrupt', async () => {
  const media = await freshMedia()
  const name = 'safe.png'
  await mediaFile(media, name, 1_700_000_400)
  const trashed = await trash.trashGalleryItem(media, name)
  const storedName = (await readRegistry(media)).entries[0]?.['storedName'] as string
  const registryPath = join(media, '.trash', 'registry.json')
  const original = await readFile(registryPath, 'utf8')
  // Invalid JSON: nothing may be deleted.
  await writeFile(registryPath, '{ this is not json')
  const invalid = await trash.purgeExpiredTrash(media, Date.now() + 31 * DAY)
  assert.equal(invalid.corrupt, true)
  assert.deepEqual(invalid.deleted, [])
  assert.equal(await exists(join(media, '.trash', 'files', storedName)), true)
  assert.equal(await readFile(registryPath, 'utf8'), '{ this is not json')
  assert.deepEqual(await trash.listTrash(media), { entries: [], corrupt: true })
  await assert.rejects(trash.restoreTrashEntries(media, [trashed.id as string]), (error: unknown) => {
    return typeof error === 'object' && error !== null && 'status' in error && error.status === 500
  })
  // A structurally wrong registry is treated the same way.
  await writeFile(registryPath, JSON.stringify({ version: 1, entries: [{ id: 'bad..id' }] }))
  const malformed = await trash.purgeExpiredTrash(media, Date.now() + 31 * DAY)
  assert.equal(malformed.corrupt, true)
  assert.equal(await exists(join(media, '.trash', 'files', storedName)), true)
  await writeFile(registryPath, original)
})

test('an entry with a missing, unreadable or future date is never deleted', async () => {
  const media = await freshMedia()
  const names = ['nodate.png', 'baddate.png', 'future.png']
  for (const [index, name] of names.entries()) await mediaFile(media, name, 1_700_000_500 + index)
  const ids: string[] = []
  for (const name of names) ids.push((await trash.trashGalleryItem(media, name)).id as string)
  const now = 1_800_000_000_000
  const registry = await readRegistry(media)
  for (const entry of registry.entries) {
    if (entry['name'] === 'nodate.png') delete entry['deletedAt']
    if (entry['name'] === 'baddate.png') entry['deletedAt'] = 'yesterday'
    if (entry['name'] === 'future.png') entry['deletedAt'] = now + 10 * DAY
  }
  await writeRegistry(media, registry)
  const result = await trash.purgeExpiredTrash(media, now)
  assert.equal(result.corrupt, undefined)
  assert.deepEqual(result.deleted, [])
  assert.equal(result.skipped, 3)
  assert.equal((await readRegistry(media)).entries.length, 3)
  for (const entry of registry.entries) {
    assert.equal(await exists(join(media, '.trash', 'files', await trashFileOf(entry))), true)
  }
  // The view reports the unusable dates without inventing an expiry.
  const listed = await trash.listTrash(media, now)
  for (const entry of listed.entries) {
    if (entry.name === 'future.png') {
      assert.equal(entry.deletedAt, now + 10 * DAY)
      assert.equal(entry.expiresAt, now + 40 * DAY)
      assert.equal(entry.daysLeft, 40)
      continue
    }
    assert.equal(entry.deletedAt, null)
    assert.equal(entry.expiresAt, null)
    assert.equal(entry.daysLeft, null)
  }
  assert.equal(ids.length, 3)
})

test('hostile stored paths, traversal and symlinks are never followed or deleted', async () => {
  const media = await freshMedia()
  const outside = join(home, 'outside-victim.txt')
  await writeFile(outside, 'must survive')
  const name = 'hostile.png'
  await mediaFile(media, name, 1_700_000_600)
  const trashed = await trash.trashGalleryItem(media, name)
  const registryPath = join(media, '.trash', 'registry.json')
  const good = await readFile(registryPath, 'utf8')

  // A stored name trying to escape the trash folder makes the registry untrusted.
  const traversal = JSON.parse(good) as RegistryFile
  traversal.entries[0] = { ...traversal.entries[0], storedName: '../outside-victim.txt' }
  await writeRegistry(media, traversal)
  const escaped = await trash.purgeExpiredTrash(media, Date.now() + 31 * DAY)
  assert.equal(escaped.corrupt, true)
  assert.equal(await readFile(outside, 'utf8'), 'must survive')
  assert.deepEqual(escaped.deleted, [])

  // A symlink stored inside `.trash/files` must never be unlinked through the
  // link nor cause its target to be touched; the entry stays for a human.
  const linkName = 'link-stored.png'
  await symlink(outside, join(media, '.trash', 'files', linkName))
  const linked = JSON.parse(good) as RegistryFile
  linked.entries[0] = { ...linked.entries[0], storedName: linkName }
  await writeRegistry(media, linked)
  const throughLink = await trash.purgeExpiredTrash(media, Date.now() + 31 * DAY)
  assert.equal(throughLink.deleted.length, 0)
  assert.equal(throughLink.skipped, 1)
  assert.equal(await readFile(outside, 'utf8'), 'must survive')
  assert.equal((await readRegistry(media)).entries.length, 1)

  // Trashing a symlink in the gallery refuses instead of moving or losing it.
  await symlink(outside, join(media, 'symlinked.png'))
  await assert.rejects(trash.trashGalleryItem(media, 'symlinked.png'), (error: unknown) => {
    return typeof error === 'object' && error !== null && 'status' in error && error.status === 400
  })
  assert.equal(await readFile(outside, 'utf8'), 'must survive')
  // Traversal names and ids are refused before touching the filesystem.
  await assert.rejects(trash.trashGalleryItem(media, '../outside-victim.txt'), (error: unknown) => {
    return typeof error === 'object' && error !== null && 'status' in error && error.status === 400
  })
  await assert.rejects(trash.trashGalleryItem(media, '.trash/registry.json'), (error: unknown) => {
    return typeof error === 'object' && error !== null && 'status' in error && error.status === 400
  })
  await writeRegistry(media, JSON.parse(good) as RegistryFile)
  const badRestore = await trash.restoreTrashEntries(media, ['../outside-victim.txt', trashed.id as string])
  assert.equal(badRestore.restored.length, 1)
  assert.equal(badRestore.errors.length, 1)
  assert.equal(await readFile(outside, 'utf8'), 'must survive')

  // A `.trash` folder that is a symlink is refused, not followed.
  const linkedMedia = await freshMedia()
  const target = join(home, 'outside-trash-dir')
  await mkdir(target, { recursive: true })
  await symlink(target, join(linkedMedia, '.trash'))
  await mediaFile(linkedMedia, 'one.png', 1_700_000_610)
  await assert.rejects(trash.trashGalleryItem(linkedMedia, 'one.png'), (error: unknown) => {
    return typeof error === 'object' && error !== null && 'status' in error && error.status === 500
  })
  assert.deepEqual(await readdir(target), [])
  assert.equal(await exists(join(linkedMedia, 'one.png')), true)
})

test('a crash before the rename leaves the file in the gallery; a crash after the rename completes the trash', async () => {
  // Case 1: registry intent written, rename never happened.
  const media = await freshMedia()
  const still = 'still-here.png'
  await mediaFile(media, still, 1_700_000_700)
  await mkdir(join(media, '.trash', 'files'), { recursive: true })
  await writeFile(join(media, '.trash', 'registry.json'), JSON.stringify({
    version: 1,
    entries: [{
      id: 'crash1', name: still, storedName: 'crash1.png', size: ONE_PIXEL_PNG.length,
      mtime: (await lstat(join(media, still))).mtimeMs, kind: 'image', deletedAt: Date.now(), state: 'moving',
    }],
  }))
  assert.deepEqual((await trash.listTrash(media)).entries, [])
  assert.equal(await exists(join(media, still)), true)
  assert.deepEqual((await listGallery(media)).map(item => item.name), [still])
  assert.equal((await readRegistry(media)).entries.length, 0)

  // Case 2: rename landed, crash before the entry was marked trashed and the
  // note was moved into the registry.
  const media2 = await freshMedia()
  const gone = 'renamed-by-crash.png'
  await mediaFile(media2, gone, 1_700_000_720)
  await mkdir(join(media2, '.trash', 'files'), { recursive: true })
  const storedName = 'crash2.png'
  const src = join(media2, gone)
  const info = await lstat(src)
  await writeFile(join(media2, '.trash', 'files', storedName), await readFile(src))
  await rm(src)
  const entry = {
    id: 'crash2', name: gone, storedName, size: info.size, mtime: info.mtimeMs, kind: 'image',
    deletedAt: Date.now(), state: 'moving', projectId: 'project-crash', projectTitle: 'Crash',
    rect: { id: gone, x: 7, y: 8, w: 90, h: 100 },
    noteRaw: JSON.stringify({ origin: { action: 'generate', prompt: 'recovered note' } }),
    prompt: 'recovered prompt',
  }
  await writeFile(join(media2, '.trash', 'registry.json'), JSON.stringify({ version: 1, entries: [entry] }))
  const listed = await trash.listTrash(media2)
  assert.equal(listed.entries.length, 1)
  assert.equal(listed.entries[0]?.name, gone)
  assert.equal((await readRegistry(media2)).entries[0]?.['state'], 'trashed')
  const restored = await trash.restoreTrashEntries(media2, ['crash2'])
  assert.deepEqual(restored.errors, [])
  assert.equal(await exists(join(media2, gone)), true)
  assert.deepEqual(await notes.recallNote(gone), { origin: { action: 'generate', prompt: 'recovered note' } })
  assert.equal(await prompts.recallWrittenPrompt(gone), 'recovered prompt')
  const saved = await store.loadImagineStore()
  assert.deepEqual(saved.placed[gone], { id: gone, x: 7, y: 8, w: 90, h: 100 })

  // Case 3: crash during a restore, after the rename back, before the
  // registry entry was removed: the next read finishes the restore.
  const media3 = await freshMedia()
  const back = 'restore-interrupted.png'
  await mediaFile(media3, back, 1_700_000_740)
  const pid = 'project-restore-crash'
  await store.saveImagineStore({
    projects: [project(pid, 'Restore crash', [back])],
    placed: { [back]: { id: back, x: 9, y: 10, w: 70, h: 80 } },
  })
  await notes.rememberOrigin(back, { action: 'generate', prompt: 'note before crash' })
  await trash.trashGalleryItem(media3, back, { projectId: pid })
  const registry3 = await readRegistry(media3)
  const originalEntry = registry3.entries[0]
  assert.ok(originalEntry)
  // The rename back happened, then the process died before updating the registry.
  await renameStoredTo(media3, originalEntry, back)
  await writeRegistry(media3, {
    version: 1,
    entries: [{ ...originalEntry, state: 'restoring', restoredName: back }],
  })
  assert.deepEqual((await trash.listTrash(media3)).entries, [])
  assert.equal(await exists(join(media3, back)), true)
  assert.deepEqual(await notes.recallNote(back), { origin: { action: 'generate', prompt: 'note before crash' } })
  const saved3 = await store.loadImagineStore()
  assert.ok(saved3.projects.find(item => item.id === pid)?.itemNames.includes(back))
  assert.deepEqual(saved3.placed[back], { id: back, x: 9, y: 10, w: 70, h: 80 })
})

async function renameStoredTo(media: string, entry: Record<string, unknown>, name: string): Promise<void> {
  const stored = join(media, '.trash', 'files', entry['storedName'] as string)
  await writeFile(join(media, name), await readFile(stored))
  await rm(stored)
}

test('an active Instagram queue entry guards the file; a published one does not', async () => {
  const media = await freshMedia()
  const name = 'queued.png'
  await mediaFile(media, name, 1_700_000_800)
  const social = join(home, 'social')
  await mkdir(social, { recursive: true })
  const post = (status: string) => ({
    id: 'p1', kind: 'photo', files: [name], caption: '', hashtags: '', status,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  })
  await writeFile(join(social, 'posts.json'), JSON.stringify([post('scheduled')]))
  await assert.rejects(trash.trashGalleryItem(media, name), (error: unknown) => {
    return typeof error === 'object' && error !== null && 'status' in error && error.status === 409
  })
  assert.equal(await exists(join(media, name)), true)
  assert.deepEqual((await listGallery(media)).map(item => item.name), [name])

  // A scheduled story holding the absolute path blocks it too.
  await writeFile(join(social, 'posts.json'), JSON.stringify([post('draft')]))
  await writeFile(join(social, 'stories.json'), JSON.stringify([{
    id: 's1', file: join(media, name), source: 'x', publishAt: new Date().toISOString(),
    status: 'scheduled', createdAt: new Date().toISOString(),
  }]))
  await assert.rejects(trash.trashGalleryItem(media, name), (error: unknown) => {
    return typeof error === 'object' && error !== null && 'status' in error && error.status === 409
  })

  // Once the post and story are published, the file is history and can go.
  await writeFile(join(social, 'posts.json'), JSON.stringify([post('published')]))
  await writeFile(join(social, 'stories.json'), JSON.stringify([{
    id: 's1', file: join(media, name), source: 'x', publishAt: new Date().toISOString(),
    status: 'published', createdAt: new Date().toISOString(),
  }]))
  const trashed = await trash.trashGalleryItem(media, name)
  assert.equal(trashed.trashed, true)

  // A custom plugin stateDir is honoured as well.
  const custom = join(home, 'custom-social')
  await mkdir(custom, { recursive: true })
  const otherMedia = await freshMedia()
  const other = 'queued-other.png'
  await mediaFile(otherMedia, other, 1_700_000_820)
  await writeFile(join(custom, 'posts.json'), JSON.stringify([{
    id: 'p2', kind: 'photo', files: [other], caption: '', hashtags: '', status: 'scheduled',
  }]))
  await mkdir(join(home, 'plugins', 'instagram'), { recursive: true })
  await writeFile(join(home, 'plugins', 'instagram', 'config.json'), JSON.stringify({ stateDir: custom }))
  await assert.rejects(trash.trashGalleryItem(otherMedia, other), (error: unknown) => {
    return typeof error === 'object' && error !== null && 'status' in error && error.status === 409
  })
  await rm(join(home, 'plugins', 'instagram', 'config.json'))
})

test('project deletion and empty-project purge leave shared files on disk; a fresh install has an empty trash', async () => {
  const media = await freshMedia()
  const shared = 'shared.png'
  await mediaFile(media, shared, 1_700_000_900)
  await store.saveImagineStore({
    projects: [
      project('p-one', 'One', [shared]),
      project('p-two', 'Two', [shared]),
    ],
    placed: { [shared]: { id: shared, x: 1, y: 1, w: 10, h: 10 } },
  })
  // Deleting one project is only a tombstone: the shared file (used by p-two)
  // stays in the gallery and is not put in the trash.
  await store.saveImagineStore({ deleted: { 'p-one': Date.now() }, projects: [] })
  assert.deepEqual((await listGallery(media)).map(item => item.name), [shared])
  assert.equal(await exists(join(media, shared)), true)
  assert.equal(await exists(join(media, '.trash')), false)

  // A brand new media folder has no trash yet: nothing manual, empty list.
  const fresh = await freshMedia()
  assert.deepEqual(await trash.listTrash(fresh), { entries: [] })
  const swept = await trash.purgeExpiredTrash(fresh, Date.now() + 31 * DAY)
  assert.deepEqual(swept, { deleted: [], skipped: 0 })
  assert.equal(await exists(join(fresh, '.trash')), false)
})

test('the HTTP routes move a media delete to the trash and expose list/restore/empty', async () => {
  const media = await freshMedia()
  const name = 'through-route.png'
  await mediaFile(media, name, 1_700_001_000)
  const handler = mediaHandler(media)
  const req = {
    method: 'DELETE',
    url: `/comfy-media/${name}?project=ignored&x=5&y=6&w=100&h=120`,
    headers: {},
  } as IncomingMessage
  const res = fakeResponse()
  await handler(req, res as unknown as ServerResponse)
  assert.equal(res.statusCode, 200)
  assert.equal(JSON.parse(res.body).trashed, true)
  assert.equal(await exists(join(media, name)), false)
  assert.deepEqual((await readRegistry(media)).entries[0]?.['rect'], { id: name, x: 5, y: 6, w: 100, h: 120 })

  const trashRoute = trash.trashHandler(media)
  const listReq = fakeRequest('GET', '/comfy-trash')
  const listRes = fakeResponse()
  await trashRoute(listReq, listRes as unknown as ServerResponse)
  const listed = JSON.parse(listRes.body) as { entries: { id: string; name: string }[] }
  assert.equal(listed.entries.length, 1)
  assert.equal(listed.entries[0]?.name, name)

  const restoreReq = fakeRequest('POST', '/comfy-trash/restore', { ids: [listed.entries[0]?.id] })
  const restoreRes = fakeResponse()
  await trashRoute(restoreReq, restoreRes as unknown as ServerResponse)
  const restored = JSON.parse(restoreRes.body) as { restored: { name: string }[]; errors: string[] }
  assert.deepEqual(restored.errors, [])
  assert.equal(restored.restored[0]?.name, name)
  assert.equal(await exists(join(media, name)), true)

  // Empty with two files goes through the same route.
  const second = 'through-route-2.png'
  await mediaFile(media, second, 1_700_001_010)
  await trash.trashGalleryItem(media, name)
  await trash.trashGalleryItem(media, second)
  const emptyRes = fakeResponse()
  await trashRoute(fakeRequest('POST', '/comfy-trash/empty', {}), emptyRes as unknown as ServerResponse)
  assert.equal(JSON.parse(emptyRes.body).deleted, 2)
  assert.equal((await trash.listTrash(media)).entries.length, 0)
})

/** A response stub that `sendJson` can write to. */
function fakeResponse(): { statusCode: number; body: string; headers: Record<string, string>; req: { method: string }; writeHead: (status: number, headers?: Record<string, string>) => unknown; setHeader: (name: string, value: string) => void; end: (body?: string) => void } {
  const response = {
    statusCode: 200,
    body: '',
    headers: {} as Record<string, string>,
    req: { method: 'GET' },
    writeHead(status: number, headers?: Record<string, string>) {
      response.statusCode = status
      if (headers !== undefined) Object.assign(response.headers, headers)
      return response
    },
    setHeader(name: string, value: string) { response.headers[name] = value },
    end(body?: string) { response.body = body ?? '' },
  }
  return response
}

/** A request object for the routes: a readable body when a POST carries one. */
function fakeRequest(method: string, url: string, body?: unknown): IncomingMessage {
  const stream = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))])
  return Object.assign(stream, { method, url, headers: {} }) as unknown as IncomingMessage
}

test('the analysis and the edit state stay while a file can come back, and go with it', async () => {
  const dir = await freshMedia()
  const side = (name: string): readonly string[] => [
    join(home, 'comfy', 'segments', name, 'index.json'), join(home, 'comfy', 'edits', `${name}.json`),
  ]
  const now = Date.now()
  for (const name of ['by-hand.png', 'expired.png']) {
    await mediaFile(dir, name, 1_700_000_000)
    await mkdir(join(home, 'comfy', 'segments', name), { recursive: true })
    await mkdir(join(home, 'comfy', 'edits'), { recursive: true })
    for (const path of side(name)) await writeFile(path, '{}')
    await trash.trashGalleryItem(dir, name)
    for (const path of side(name)) assert.ok(await exists(path), `${path} is kept in the trash`)
  }
  const entry = (await trash.listTrash(dir)).entries.find(item => item.name === 'by-hand.png')
  assert.ok(entry)
  await trash.deleteTrashEntries(dir, [entry.id])
  for (const path of side('by-hand.png')) assert.ok(!await exists(path), `${path} goes with the file`)
  for (const path of side('expired.png')) assert.ok(await exists(path))
  await trash.purgeExpiredTrash(dir, now + 31 * DAY)
  for (const path of side('expired.png')) assert.ok(!await exists(path), `${path} goes when the trash expires`)
})
