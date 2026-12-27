/**
 * The studio's web build: the covers it ships are served from the build, and
 * a name with a media extension that exists nowhere is a 404, not the page.
 */
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

const root = await mkdtemp(join(tmpdir(), 'imagine-static-'))
const webDir = join(root, 'web')
const dataDir = join(root, 'data')
const page = '<!doctype html><title>Imagine</title>'
const repoCover = Buffer.from('the repo cover')
const repoReel = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from('ftypisom', 'ascii'),
  Buffer.from('isomiso2avc1mp41', 'ascii'),
  Buffer.from('fake video bytes', 'ascii'),
])

await mkdir(join(webDir, 'imagine'), { recursive: true })
await mkdir(join(webDir, 'assets'), { recursive: true })
// A leftover from when a cover could be replaced from Settings: it must not
// win over the repo's file any more.
await mkdir(join(dataDir, 'covers'), { recursive: true })
await writeFile(join(webDir, 'index.html'), page)
await writeFile(join(webDir, 'imagine', 'video.webp'), repoCover)
await writeFile(join(webDir, 'imagine', 'recreate.webp'), Buffer.from('only in the repo'))
await writeFile(join(webDir, 'imagine', 'reel.mp4'), repoReel)
await writeFile(join(dataDir, 'covers', 'video.webp'), Buffer.from('the personal cover, ignored'))

process.env.IMAGINE_HOME = dataDir
const { serveStatic } = await import('../server/src/static.ts')

const server = createServer((req, res) => {
  void serveStatic(webDir, req, res, new URL(req.url ?? '/', 'http://x').pathname)
})
await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
const port = (server.address() as AddressInfo).port
const get = (path: string): Promise<Response> => fetch(`http://127.0.0.1:${String(port)}${path}`)

after(async () => {
  await new Promise<void>((resolve) => { server.close(() => { resolve() }) })
  await rm(root, { recursive: true, force: true })
})

test('a cover shipped with the build is served', async () => {
  const response = await get('/imagine/video.webp')
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'image/webp')
  assert.equal(response.headers.get('cache-control'), 'public, max-age=86400')
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), repoCover)
})

test('a cover file in the data folder no longer overrides the repo one', async () => {
  const response = await get('/imagine/video.webp')
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'image/webp')
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), repoCover)
})

test('a cover that exists nowhere is a 404, not the page', async () => {
  // The page under a .webp address went out with the covers' day of cache:
  // the browser kept a broken image for 24 hours (2026-11-15).
  const response = await get('/imagine/never-existed.webp')
  assert.equal(response.status, 404)
})

test('/imagine/post/<id> is still a route of the page', async () => {
  const response = await get('/imagine/post/abc123')
  assert.equal(response.status, 200)
  assert.equal(await response.text(), page)
})

test('a missing build asset is a 404, not the page', async () => {
  const response = await get('/assets/never-existed.js')
  assert.equal(response.status, 404)
})

test('a repo clip is a video, served in ranges: 206, content-range and accept-ranges', async () => {
  const whole = await get('/imagine/reel.mp4')
  assert.equal(whole.status, 200)
  assert.equal(whole.headers.get('content-type'), 'video/mp4')
  assert.equal(whole.headers.get('accept-ranges'), 'bytes')
  const response = await fetch(`http://127.0.0.1:${String(port)}/imagine/reel.mp4`, { headers: { range: 'bytes=0-7' } })
  assert.equal(response.status, 206)
  assert.equal(response.headers.get('content-range'), `bytes 0-7/${String(repoReel.length)}`)
  assert.equal(response.headers.get('accept-ranges'), 'bytes')
  assert.equal(response.headers.get('content-length'), '8')
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), repoReel.subarray(0, 8))
})

test('a range starting past the end is a 416', async () => {
  const response = await fetch(`http://127.0.0.1:${String(port)}/imagine/reel.mp4`, { headers: { range: 'bytes=999999-' } })
  assert.equal(response.status, 416)
  assert.equal(response.headers.get('content-range'), `bytes */${String(repoReel.length)}`)
})
