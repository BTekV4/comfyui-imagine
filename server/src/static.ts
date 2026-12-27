/**
 * The studio's web build: the files of `webDir`, compressed with brotli or
 * gzip once per file version, with an ETag of size and mtime, and the page
 * itself for any path that is not a file (the studio routes on the client).
 * @module static
 */
import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join, posix, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { brotliCompress, constants as zlibConstants, gzip } from 'node:zlib'
import { decodePath, rangeOf } from './route-kit.ts'
import { mediaTypeOfExt } from '../../shared/media-types.ts'

/**
 * The web build's own types. The media a cover can be (images, videos) come
 * from the studio's one table, `shared/media-types.ts`.
 */
const MIME: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
}

/** The type a file of the build or a cover is served as. */
const mimeOf = (ext: string): string => MIME[ext] ?? mediaTypeOfExt(ext)?.mime ?? 'application/octet-stream'

/** Text types worth compressing; images and fonts already are. */
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.svg', '.json', '.webmanifest', '.txt'])

const brotliAsync = promisify(brotliCompress)
const gzipAsync = promisify(gzip)

/**
 * Compressed copies of the web build, made once per file version.
 *
 * The build is a few files that change only on deploy, so compressing each
 * the first time it is asked for and keeping the result costs a few hundred
 * KB of memory and saves ~70 % of the JS on every cold load.
 */
const packed = new Map<string, { readonly tag: string; br?: Promise<Buffer>; gzip?: Promise<Buffer> }>()

/**
 * More entries than one build has files: what is left belongs to bundles a
 * deploy has removed, which nobody asks for again, so the cache starts over.
 */
const PACKED_MAX = 300

/**
 * One file of the build compressed one way, made the first time that encoding
 * is asked for. Each encoding is made on its own: every browser asks for
 * brotli, and computing the gzip beside it (as until 2026-11-15) spent a
 * level-9 pass per file that almost nobody downloads.
 * @param file - the file.
 * @param tag - its version (size + date): a new version starts over.
 * @param encoding - the encoding asked for.
 * @returns the compressed bytes.
 */
function packedOf(file: string, tag: string, encoding: 'br' | 'gzip'): Promise<Buffer> {
  let entry = packed.get(file)
  if (entry?.tag !== tag) {
    if (packed.size >= PACKED_MAX) packed.clear()
    entry = { tag }
    packed.set(file, entry)
  }
  const known = entry[encoding]
  if (known !== undefined) return known
  const made = readFile(file).then(bytes => encoding === 'br'
    ? brotliAsync(bytes, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 9 } })
    : gzipAsync(bytes, { level: 9 }))
  entry[encoding] = made
  // A failed read must not stay cached for the next request.
  const kept = entry
  made.catch(() => { if (kept[encoding] === made) delete kept[encoding] })
  return made
}

/**
 * Serve one GET or HEAD from the web build.
 * @param webDir - the build's folder.
 * @param req - the request.
 * @param res - the response.
 * @param path - the request's pathname, still escaped.
 */
export async function serveStatic(webDir: string, req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  const decoded = decodePath(path)
  if (decoded === undefined) {
    res.writeHead(400).end()
    return
  }
  /*
   * A request path is a URL path, so it is normalized with the POSIX rules
   * whatever the platform: `path.normalize` on Windows turns `/imagine/x.webp`
   * into `\imagine\x.webp`, which no longer starts with `imagine/` (and a
   * missing cover fell through to index.html with a day of cache). The
   * separator is converted when `join` builds the filesystem path below.
   */
  const relative = posix.normalize(decoded).replace(/^(\.\.[/\\])+/, '').replace(/^\/+/, '')
  const isAsset = relative.startsWith('assets/')
  // Source maps stay on the box: the build is not published as source.
  if (relative.endsWith('.map')) {
    res.writeHead(404).end()
    return
  }
  const webRoot = resolve(webDir)
  /** Whether a path the request built still stays under the folder it is served from. */
  const inside = (root: string, candidate: string): boolean => candidate === root || candidate.startsWith(root + sep)
  let file = join(webRoot, relative)
  let info = inside(webRoot, file) ? await stat(file).catch(() => undefined) : undefined
  if (info === undefined || info.isDirectory()) {
    /*
     * A missing cover is a 404, not the page: index.html under
     * /imagine/<key>.webp went out with the covers' day of cache, and a
     * browser that saw the public copy before its covers existed kept the
     * broken image for 24 hours (2026-11-15). Only names with a media
     * extension: /imagine/post/<id> is a route of the page.
     */
    const missingCover = relative.startsWith('imagine/') && /\.(webp|png|jpe?g|gif|avif|mp4|webm)$/i.test(relative)
    if (isAsset || missingCover) {
      res.writeHead(404).end()
      return
    }
    file = join(webRoot, 'index.html')
    info = await stat(file)
  }
  const ext = extname(file)
  const tag = `"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`
  const headers: Record<string, string> = {
    'content-type': mimeOf(ext),
    // Hashed bundles never change; the covers change only on deploy, so a day
    // is safe; the page itself is revalidated (a 304 when nothing moved).
    'cache-control': isAsset
      ? 'public, max-age=31536000, immutable'
      : relative.startsWith('imagine/') ? 'public, max-age=86400' : 'no-cache',
    'etag': tag,
    'last-modified': new Date(info.mtimeMs).toUTCString(),
    'vary': 'accept-encoding',
    // A cover that is a video can be watched from the middle: the player asks
    // for a byte range, and without this header it does not ask at all.
    'accept-ranges': 'bytes',
  }
  if (req.headers['if-none-match'] === tag) {
    res.writeHead(304, headers).end()
    return
  }
  /*
   * Videos are served in ranges: Chromium asks for `bytes=0-` even for a
   * cover playing in a loop, and a server answering 200 with the whole file
   * makes it download it entirely instead of starting while it arrives.
   */
  const range = rangeOf(req.headers.range, info.size)
  if (range === 'invalid') {
    res.writeHead(416, { ...headers, 'content-range': `bytes */${String(info.size)}` }).end()
    return
  }
  if (range !== undefined) {
    res.writeHead(206, {
      ...headers,
      'content-range': `bytes ${String(range.start)}-${String(range.end)}/${String(info.size)}`,
      'content-length': String(range.end - range.start + 1),
    })
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    const part = createReadStream(file, { start: range.start, end: range.end })
    part.on('error', () => { res.destroy() })
    part.pipe(res)
    return
  }
  const accepts = String(req.headers['accept-encoding'] ?? '')
  const encoding = !COMPRESSIBLE.has(ext) ? undefined : /\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : undefined
  if (encoding !== undefined) {
    let body: Buffer
    try {
      body = await packedOf(file, tag, encoding)
    } catch {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, { ...headers, 'content-encoding': encoding, 'content-length': String(body.length) })
    res.end(req.method === 'HEAD' ? undefined : body)
    return
  }
  res.writeHead(200, { ...headers, 'content-length': String(info.size) })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  // A file a deploy removes between the stat and the open must not take the
  // process down with an unhandled stream error.
  const stream = createReadStream(file)
  stream.on('error', () => { res.destroy() })
  stream.pipe(res)
}
