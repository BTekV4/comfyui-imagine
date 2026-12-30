/**
 * ComfyUI's own copies: learned when a run ends, moved with the Trash, and
 * owed until ComfyUI answers.
 */
import { after, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'imagine-copies-'))
const media = join(home, 'media')
process.env.IMAGINE_HOME = home
const { ComfyError } = await import('../server/vendor/comfyui/types.ts')
const { configureComfyCopies, copiesSettled, learnCopies, takeCopies } = await import('../server/vendor/tool-comfy/comfy-copies.ts')
const { recallNote, rememberOrigin, rememberSight } = await import('../server/vendor/tool-comfy/imagine-notes.ts')
const { deleteTrashEntries, restoreTrashEntries, trashGalleryItem } = await import('../server/vendor/tool-comfy/trash.ts')
const { mkdirSync } = await import('node:fs')
mkdirSync(media)
after(() => { rmSync(home, { recursive: true, force: true }) })

let calls: [string, unknown][] = []
let answer: (route: string) => unknown = () => ({})
const comfy = {
  outputsCall: async (route: string, body: unknown) => {
    calls.push([route, body])
    return await Promise.resolve(answer(route))
  },
}
const owed = join(home, 'comfy', 'comfy-copies.json')
const image = (name: string, reported: boolean) => ({ path: `out/${name}`, size: 3, mtime: 5, reported })
const ref = (filename: string, type = 'output') => ({ filename, subfolder: 'out', type })

beforeEach(() => { calls = []; answer = () => ({}) })

/** A produced file on disk, with the copies its run left. */
async function produce(name: string): Promise<void> {
  writeFileSync(join(media, name), 'abc')
  answer = route => route === 'made' ? { files: [image(`${name}.webp`, false)] } : {}
  await learnCopies(comfy, 'p', [{ path: join(media, name), ref: ref('x.png', 'temp') }])
  await rememberOrigin(name, { action: 'generate', prompt: 'x' })
  calls = []
}

test('each file gets its own output; an unreported picture only a lone file', async () => {
  answer = () => ({ files: [image('a.png', true), image('b.png', true), image('c.webp', false)] })
  await learnCopies(comfy, 'p1', [{ path: '/m/one.png', ref: ref('a.png') }, { path: '/m/two.png', ref: ref('b.png') }])
  assert.deepEqual(takeCopies('one.png')?.map(copy => copy.path), ['out/a.png'])
  assert.deepEqual(takeCopies('two.png')?.map(copy => copy.path), ['out/b.png'])
  await learnCopies(comfy, 'p2', [{ path: '/m/three.png', ref: ref('preview.png', 'temp') }])
  assert.deepEqual(takeCopies('three.png')?.map(copy => copy.path), ['out/c.webp'])
  assert.equal(takeCopies('three.png'), undefined)
})

test('an older pack or a ComfyUI that fails costs nothing', async () => {
  answer = () => undefined
  await learnCopies(comfy, 'p', [{ path: '/m/x.png', ref: ref('a.png') }])
  answer = () => { throw new Error('down') }
  await learnCopies(comfy, 'p', [{ path: '/m/x.png', ref: ref('a.png') }])
  assert.equal(takeCopies('x.png'), undefined)
})

test('the Trash holds, restores and purges the copies', async () => {
  const stop = configureComfyCopies(comfy, () => true)
  await produce('one.png')
  await rememberSight('one.png', 'a lighthouse')
  assert.equal((await recallNote('one.png'))?.copies?.length, 1)
  const first = await trashGalleryItem(media, 'one.png')
  await copiesSettled()
  assert.deepEqual(calls, [['hold', { id: first.id, files: [{ path: 'out/one.png.webp', size: 3, mtime: 5 }] }]])
  await restoreTrashEntries(media, [first.id as string])
  await copiesSettled()
  assert.deepEqual(calls[1], ['restore', { id: first.id }])
  // The note is back with them: the next time works the same.
  const second = await trashGalleryItem(media, 'one.png')
  await deleteTrashEntries(media, [second.id as string])
  await copiesSettled()
  assert.deepEqual(calls.slice(2).map(([route]) => route), ['hold', 'purge'])
  assert.equal(existsSync(owed), false)
  stop()
})

test('with the switch off nothing is asked', async () => {
  const stop = configureComfyCopies(comfy, () => false)
  await produce('off.png')
  await trashGalleryItem(media, 'off.png')
  await copiesSettled()
  assert.deepEqual(calls, [])
  stop()
})

test('a ComfyUI that is off is owed the work; one that refuses is not asked again', async () => {
  let stop = configureComfyCopies(comfy, () => true)
  await produce('late.png')
  answer = () => { throw new ComfyError('off', 'COMFY_UNREACHABLE') }
  const { id } = await trashGalleryItem(media, 'late.png')
  await copiesSettled()
  assert.equal(existsSync(owed), true)
  stop()
  calls = []
  answer = () => ({})
  stop = configureComfyCopies(comfy, () => true)
  await copiesSettled()
  assert.deepEqual(calls.map(([route, body]) => [route, (body as { id: string }).id]), [['hold', id]])
  assert.equal(existsSync(owed), false)
  await produce('refused.png')
  answer = () => { throw new ComfyError('HTTP 400', 'COMFY_WAIT_FAILED') }
  await trashGalleryItem(media, 'refused.png')
  await copiesSettled()
  assert.equal(existsSync(owed), false)
  stop()
})
