/**
 * Cut-outs made on request: the photo under its mask, cropped to the box, the
 * same pixels the ComfyUI node writes; the small copy is made once; an older
 * analysis serves the cut-out it stored.
 */
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ImagineHost } from '../server/src/host.ts'

const home = await mkdtemp(join(tmpdir(), 'imagine-cuts-test-'))
process.env.IMAGINE_HOME = home
after(async () => { await rm(home, { recursive: true, force: true }) })
const { createSegmentsRoutes } = await import('../server/src/segments-route.ts')

const media = join(home, 'media')
const dir = join(home, 'comfy', 'segments', 'photo.png')
await mkdir(media, { recursive: true })
await mkdir(dir, { recursive: true })
const ffmpeg = (...args: string[]): Buffer => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args])
const pixels = (path: string): Buffer => ffmpeg('-i', path, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-')
const BOX = { x: 7, y: 5, w: 31, h: 23 }
ffmpeg('-f', 'lavfi', '-i', 'testsrc=size=64x48', '-frames:v', '1', '-pix_fmt', 'rgb24', join(media, 'photo.png'))
// White inside the box but for its top left corner, which the mask leaves out.
ffmpeg('-f', 'lavfi', '-i', `color=black:size=64x48,format=gray,drawbox=${String(BOX.x)}:${String(BOX.y)}:${String(BOX.w)}:${String(BOX.h)}:white:fill,drawbox=${String(BOX.x)}:${String(BOX.y)}:4:4:black:fill`,
  '-frames:v', '1', join(dir, 'seg_00001_mask_000.png'))
const segment = (index: number) => ({
  index, kind: 'object', label: `part ${String(index)}`, score: 1, bbox: BOX, area: 0.1,
  mask: 'seg_00001_mask_000.png', cut: `seg_00001_cut_00${String(index)}.png`,
})
await writeFile(join(dir, 'index.json'), JSON.stringify({
  photo: 'photo.png', width: 64, height: 48, createdAt: '2026-01-01T00:00:00.000Z', segments: [segment(0), segment(1)],
}))
await writeFile(join(dir, 'seg_00001_cut_001.png'), 'stored before')

const routes = createSegmentsRoutes({} as ImagineHost, media)
const server = createServer((req, res) => {
  const path = (req.url ?? '/').split('?')[0]!
  const route = routes.find(entry => entry.kind === 'exact' ? entry.path === path : path.startsWith(entry.path))
  void route!.handler(req, res)
})
await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
after(() => { server.close() })
const base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/api/segments`

test('a cut-out is the photo cropped to the box, the mask as its alpha', async () => {
  const answer = await fetch(`${base}/file/photo.png/seg_00001_cut_000.png?v=1`)
  assert.equal(answer.status, 200)
  assert.equal(answer.headers.get('content-type'), 'image/png')
  const out = join(home, 'cut.png')
  await writeFile(out, Buffer.from(await answer.arrayBuffer()))
  const cut = pixels(out)
  const photo = pixels(join(media, 'photo.png'))
  assert.equal(cut.length, BOX.w * BOX.h * 4)
  for (let y = 0; y < BOX.h; y += 1) {
    for (let x = 0; x < BOX.w; x += 1) {
      const at = (y * BOX.w + x) * 4
      const from = ((y + BOX.y) * 64 + x + BOX.x) * 4
      assert.deepEqual([...cut.subarray(at, at + 3)], [...photo.subarray(from, from + 3)], `${String(x)},${String(y)}`)
      assert.equal(cut[at + 3], x < 4 && y < 4 ? 0 : 255)
    }
  }
  assert.ok(!(await readdir(dir)).includes('seg_00001_cut_000.png'), 'nothing full-size is kept')
})

test('the small copy is made once and kept', async () => {
  const url = `${base}/file/photo.png/seg_00001_cut_000.png?v=1&thumb`
  const answers = await Promise.all([fetch(url), fetch(url)])
  assert.deepEqual(answers.map(answer => [answer.status, answer.headers.get('content-type')]), [[200, 'image/webp'], [200, 'image/webp']])
  const kept = join(dir, 'seg_00001_cut_000.thumb.webp')
  const made = (await stat(kept)).mtimeMs
  await fetch(url)
  assert.equal((await stat(kept)).mtimeMs, made)
  assert.ok(!(await readdir(dir)).some(name => name.endsWith('.part')))
})

test('a cut-out an older analysis stored is served as it is', async () => {
  const answer = await fetch(`${base}/file/photo.png/seg_00001_cut_001.png`)
  assert.equal(await answer.text(), 'stored before')
})

test('the archive makes the cut-outs that are not on disk', async () => {
  const answer = await fetch(`${base}/zip?name=photo.png`)
  assert.equal(answer.status, 200)
  const zip = Buffer.from(await answer.arrayBuffer()).toString('latin1')
  assert.ok(zip.includes('part-0.png') && zip.includes('part-1.png') && zip.includes('stored before'))
})

test('a photo that is gone, or a file nobody listed, is a 404', async () => {
  assert.equal((await fetch(`${base}/file/photo.png/seg_00001_cut_009.png`)).status, 404)
  const bytes = await readFile(join(media, 'photo.png'))
  await rm(join(media, 'photo.png'))
  assert.equal((await fetch(`${base}/file/photo.png/seg_00001_cut_000.png`)).status, 404)
  await writeFile(join(media, 'photo.png'), bytes)
})
