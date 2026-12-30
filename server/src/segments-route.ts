/**
 * «Segments» over HTTP.
 *
 * - `GET /api/segments?name=<photo>`: where the photo's analysis stands.
 * - `POST /api/segments` `{ name, again? }`: start it (or start it over with
 *   `again`); answers at once, the page asks the state until it is ready.
 * - `GET /api/segments/file/<photo>/<file>`: a mask or a cut-out; `?thumb`
 *   answers the cut-out's small copy.
 * - `GET /api/segments/zip?name=<photo>`: every cut-out, as one ZIP («Download all»).
 * @module segments-route
 */
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rmWithRetry } from '../vendor/retry-fs/index.ts'
import { isSegmentFile, segmentsDir, segmentsStatus, startSegments, storedSegments } from '../vendor/tool-comfy/segments.ts'
import { cutOf, cutThumbOf } from '../vendor/tool-comfy/segment-cuts.ts'
import { streamMediaZip } from '../vendor/tool-comfy/media-zip.ts'
import { segmentZipNames } from '../../shared/imagine-segments.ts'
import { message } from './messages.ts'
import { galleryName, methods, readObject, restOf, sendJson } from './route-kit.ts'
import type { ImagineHost, WebRoute } from './host.ts'

/** Cut-outs made while the archive writes the one before them. */
const ZIP_AHEAD = 3

/** Run a task with a scratch folder of its own, removed when it ends. */
async function withScratch<T>(task: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'imagine-cuts-'))
  try {
    return await task(dir)
  } finally {
    await rmWithRetry(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

export function createSegmentsRoutes(ctx: ImagineHost, outputDir: string): WebRoute[] {
  const photoOf = (value: unknown): string | undefined => galleryName(value, 'image')
  return [
    {
      kind: 'exact',
      path: '/api/segments',
      handler: methods({
        GET: async (req, res) => {
          const photo = photoOf(new URL(req.url ?? '/', 'http://x').searchParams.get('name'))
          if (photo === undefined) { sendJson(res, 400, { error: message('still.photoRequired') }); return }
          sendJson(res, 200, await segmentsStatus(photo))
        },
        POST: async (req, res) => {
          const body = await readObject(req)
          const photo = photoOf(body['name'])
          if (photo === undefined) { sendJson(res, 400, { error: message('still.photoRequired') }); return }
          sendJson(res, 200, await startSegments(ctx, outputDir, photo, body['again'] === true))
        },
      }),
    },
    {
      kind: 'exact',
      path: '/api/segments/zip',
      handler: methods({
        GET: async (req, res) => {
          const photo = photoOf(new URL(req.url ?? '/', 'http://x').searchParams.get('name'))
          const index = photo === undefined ? undefined : await storedSegments(photo)
          if (photo === undefined || index === undefined) { sendJson(res, 404, { error: message('segments.fileMissing') }); return }
          const parts = index.segments.filter(segment => isSegmentFile(segment.cut))
          const byCut = new Map(parts.map(segment => [segment.cut, segment]))
          await withScratch(async (scratch) => {
            // A few made ahead of the archive, which writes them in order.
            const cuts = [...byCut.values()]
            const made = new Map<string, Promise<string>>()
            const make = (at: number): Promise<string> | undefined => {
              const segment = cuts[at]
              if (segment === undefined) return undefined
              let cut = made.get(segment.cut)
              if (cut === undefined) {
                cut = cutOf(outputDir, photo, segment, join(scratch, segment.cut))
                // Awaited when its turn comes; until then a failure is not unhandled.
                cut.catch(() => undefined)
                made.set(segment.cut, cut)
              }
              return cut
            }
            await streamMediaZip(segmentsDir(photo), [...byCut.keys()], res, new Date(), {
              entries: segmentZipNames([...byCut.values()].map(segment => segment.label)),
              filename: 'segments.zip',
              fileOf: async (cut) => {
                const at = cuts.findIndex(segment => segment.cut === cut)
                for (let ahead = 1; ahead <= ZIP_AHEAD; ahead += 1) void make(at + ahead)
                return await make(at)!
              },
            })
            await Promise.allSettled(made.values())
          })
        },
      }),
    },
    {
      kind: 'prefix',
      path: '/api/segments/file',
      handler: methods({
        GET: async (req, res) => {
          const rest = restOf(req, res, '/api/segments/file')
          if (rest === undefined) return
          const [photo, file, ...more] = rest.split('/')
          if (more.length > 0 || photoOf(photo) === undefined || file === undefined || !isSegmentFile(file)) {
            sendJson(res, 404, { error: message('segments.fileMissing') })
            return
          }
          const small = new URL(req.url ?? '/', 'http://x').searchParams.has('thumb')
          let bytes: Buffer
          try {
            const segments = (await storedSegments(photo!))?.segments ?? []
            const segment = segments.find(item => item.cut === file)
            bytes = segment === undefined
              ? await readFile(join(segmentsDir(photo!), file))
              : small
                ? await readFile(await cutThumbOf(outputDir, photo!, segments, segment))
                : await withScratch(async scratch => await readFile(await cutOf(outputDir, photo!, segment, join(scratch, 'cut.png'))))
          } catch {
            sendJson(res, 404, { error: message('segments.fileMissing') })
            return
          }
          res.writeHead(200, { 'content-type': bytes.subarray(0, 4).toString('latin1') === 'RIFF' ? 'image/webp' : 'image/png', 'content-length': bytes.length, 'cache-control': 'private, max-age=86400' })
          res.end(req.method === 'HEAD' ? undefined : bytes)
        },
      }),
    },
  ]
}
