/**
 * The picture a 3D model is shown with, kept inside the `.glb` itself.
 *
 * A browser cannot draw a model in a tile without loading the whole of it, and
 * ffmpeg cannot cut a thumbnail from one. The graph renders a still of the
 * model it made, and the run files it as one more chunk at the end of the
 * model: glTF 2.0 tells readers to ignore the chunks they do not know, so the
 * file stays an ordinary `.glb`, and the picture follows it through a rename,
 * the trash and a download, which a file beside it would not.
 * @module tool-comfy/mesh-poster
 */

import { open, type FileHandle } from 'node:fs/promises'

/** `glTF`, the first four bytes of the format. */
const MAGIC = 0x46546c67
/** Bytes of the file's header: magic, version, total length. */
const FILE_HEADER = 12
/** Bytes of a chunk's header: length, type. */
const CHUNK_HEADER = 8
/** The chunk's type, `IMGP`. */
const POSTER_CHUNK = 0x50474d49
/** The largest picture read back; a 1024 px render is well under it. */
const MAX_POSTER_BYTES = 16 * 1024 * 1024
/** Chunks walked before giving up on a damaged file. */
const MAX_CHUNKS = 64

/** A chunk of the file: where its content starts and how long it is. */
interface Chunk {
  readonly start: number
  readonly length: number
}

/** The length the file declares, or undefined when it is not a GLB. */
async function declaredLength(file: FileHandle): Promise<number | undefined> {
  const head = Buffer.alloc(FILE_HEADER)
  const { bytesRead } = await file.read(head, 0, FILE_HEADER, 0)
  return bytesRead === FILE_HEADER && head.readUInt32LE(0) === MAGIC ? head.readUInt32LE(8) : undefined
}

/** The poster's chunk, found by the chunk headers alone. */
async function posterChunk(file: FileHandle, end: number): Promise<Chunk | undefined> {
  const head = Buffer.alloc(CHUNK_HEADER)
  let at = FILE_HEADER
  for (let n = 0; n < MAX_CHUNKS && at + CHUNK_HEADER <= end; n++) {
    const { bytesRead } = await file.read(head, 0, CHUNK_HEADER, at)
    if (bytesRead < CHUNK_HEADER) return undefined
    const length = head.readUInt32LE(0)
    if (head.readUInt32LE(4) === POSTER_CHUNK) return { start: at + CHUNK_HEADER, length }
    at += CHUNK_HEADER + length
  }
  return undefined
}

/**
 * File a picture inside a model.
 * @param path - the `.glb`, changed in place.
 * @param picture - the encoded picture (PNG).
 * @returns false when the file is not a GLB or already carries a picture: it
 *   is then left as it was.
 */
export async function embedPoster(path: string, picture: Uint8Array): Promise<boolean> {
  const file = await open(path, 'r+')
  try {
    const end = await declaredLength(file)
    if (end === undefined || (await file.stat()).size !== end) return false
    if (await posterChunk(file, end) !== undefined) return false
    // A chunk's length is a multiple of four; a PNG ends at its own IEND.
    const length = Math.ceil(picture.byteLength / 4) * 4
    const chunk = Buffer.alloc(CHUNK_HEADER + length)
    chunk.writeUInt32LE(length, 0)
    chunk.writeUInt32LE(POSTER_CHUNK, 4)
    chunk.set(picture, CHUNK_HEADER)
    await file.write(chunk, 0, chunk.byteLength, end)
    // The declared length last: until then the file is the model as it was.
    const total = Buffer.alloc(4)
    total.writeUInt32LE(end + chunk.byteLength, 0)
    await file.write(total, 0, 4, 8)
    return true
  } finally {
    await file.close()
  }
}

/**
 * The picture filed inside a model.
 * @param path - the `.glb`.
 * @returns the picture's bytes, or undefined when the file carries none (a
 *   model the user uploaded).
 */
export async function posterOf(path: string): Promise<Uint8Array | undefined> {
  const file = await open(path, 'r')
  try {
    const end = await declaredLength(file)
    if (end === undefined) return undefined
    const chunk = await posterChunk(file, Math.min(end, (await file.stat()).size))
    if (chunk === undefined || chunk.length === 0 || chunk.length > MAX_POSTER_BYTES) return undefined
    const bytes = Buffer.alloc(chunk.length)
    const { bytesRead } = await file.read(bytes, 0, chunk.length, chunk.start)
    return bytesRead === chunk.length ? bytes : undefined
  } finally {
    await file.close()
  }
}
