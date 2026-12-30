/**
 * What the studio knows about one produced file, kept beside the file's life.
 *
 * Two things the chat needs about a picture on the board and could not have:
 * how it was made — the action, the prompt, the format — and what is
 * in it. The first lives on the job, and the job map is pruned half an hour
 * after a run; the second was a description the chat cached in memory for the
 * files staged in it, and only those. So "rifai queste foto in 9:16" met a
 * reading that had thirteen file names and nothing else, and asked which
 * poses were meant when every one of them had been chosen by the studio.
 *
 * A note is filed under the produced file's name, next to the written prompts
 * in the data folder: the origin when the run finishes, the sight as soon as
 * something has looked at the file. Both outlive the job and the process.
 * @module tool-comfy/imagine-notes
 */

import { readFile, unlink } from 'node:fs/promises'
import { serialized, writeFileAtomic } from '../atomic-write/index.ts'
import { copiesOf, takeCopies, type ComfyCopy } from './comfy-copies.ts'
import { producedFilePath } from './written-prompts.ts'
import type { HostEdit, ImagineAction } from '../../../shared/imagine-types.ts'

/** How a produced file came to be: the fields a run would need to redo it. */
export interface ImagineFileOrigin {
  /** The studio action that made it, or the host's own edit (trim, crop, …). */
  readonly action: ImagineAction | HostEdit
  /** The prompt the run was given. */
  readonly prompt: string
  /**
   * `custom` only: the personal card that made it, by id and title, and the
   * controls it ran with (`<node>.<field>` → value).
   *
   * The chat has to know what a card's run was given: "rigenera tutte le pose"
   * after a Lookbook batch is meaningless without the look title the batch
   * used, and the graph's own default is a different look. The job map is
   * pruned half an hour after a run, so the note is where those values live.
   */
  readonly customWorkflowId?: string
  readonly card?: string
  readonly customFields?: Readonly<Record<string, string | number | boolean>>
  /**
   * @deprecated Legacy lookbook: no run writes it any more. Still read from
   * older notes on disk, which media search and «Details» show.
   */
  readonly pose?: string
  readonly aspect?: string
  readonly resolution?: string
  readonly seconds?: number
  /** The file the run started from, when it started from one. */
  readonly source?: string
  /** @deprecated Legacy `look` action: no run writes it; read from older notes only. */
  readonly changes?: string
  /** @deprecated Legacy `look` action: no run writes it; read from older notes only. */
  readonly subject?: string
  /** How well a sung shot's mouth followed the voice, 0-1, when measured. */
  readonly lipsync?: number
  /**
   * A story's shot: the beat in the language of the page it was planned from,
   * and that language. The `prompt` stays the English line the model read;
   * this is the sentence «Dettagli» shows instead. Absent on every file the
   * studio drew before captions existed.
   */
  readonly caption?: string
  readonly captionLanguage?: string
  /**
   * How long the run took, in milliseconds.
   *
   * The page reads it in "Dettagli" as "Generazione": how long this file was
   * in the making, which nothing else on disk records — the job map that knew
   * is pruned half an hour after the run.
   */
  readonly tookMs?: number
}

/** Everything filed about one produced file. */
export interface ImagineFileNote {
  readonly origin?: ImagineFileOrigin
  /** What a vision model saw in it, in the user's language. */
  readonly sight?: string
  /** What ComfyUI kept of it in its own output folder (`comfy-copies.ts`). */
  readonly copies?: readonly ComfyCopy[]
}

/** Longest description kept: past this it is a story, not a caption. */
const MAX_SIGHT_CHARS = 1200

/** Where one produced file's note is kept. */
function notePath(name: string): string | undefined {
  return producedFilePath('notes', name, '.json')
}

/**
 * Read one file's note.
 * @param name - the produced file's basename.
 * @returns the note, or undefined when nothing was ever filed about it.
 */
export async function recallNote(name: string): Promise<ImagineFileNote | undefined> {
  const path = notePath(name)
  if (path === undefined) return undefined
  try {
    const parsed: unknown = JSON.parse(await readFile(path, 'utf8'))
    return noteOf(parsed)
  } catch {
    return undefined
  }
}

/**
 * Read one file's note as it was written, for the trash to keep while the
 * file is away. The exact bytes are kept so a restore puts the same note back
 * without reinterpreting it.
 * @param name - the produced file's basename.
 * @returns the note file's text, or undefined when there is none.
 */
export async function captureNoteRaw(name: string): Promise<string | undefined> {
  const path = notePath(name)
  if (path === undefined) return undefined
  try {
    return await readFile(path, 'utf8')
  } catch {
    return undefined
  }
}

/**
 * Put a note saved by {@link captureNoteRaw} back, atomically and in the
 * note's own writer queue.
 * @param name - the produced file's basename (the restored name).
 * @param raw - the note text captured when the file was trashed.
 */
export async function restoreNoteRaw(name: string, raw: string): Promise<void> {
  const path = notePath(name)
  if (path === undefined) return
  await serialized(path, async () => {
    await writeFileAtomic(path, raw, { mode: 0o600 })
  })
}

/**
 * Read several files' notes at once, keeping only the ones that exist.
 * @param names - produced file basenames.
 * @returns the notes by name.
 */
export async function recallNotes(names: readonly string[]): Promise<ReadonlyMap<string, ImagineFileNote>> {
  const out = new Map<string, ImagineFileNote>()
  const unique = [...new Set(names)]
  const notes = await Promise.all(unique.map(name => recallNote(name)))
  unique.forEach((name, index) => {
    const note = notes[index]
    if (note !== undefined) out.set(name, note)
  })
  return out
}

/**
 * File how a produced file was made.
 *
 * Never throws: a note that cannot be filed costs the chat one file's
 * history, which is not worth failing a finished generation over.
 * @param name - the produced file's basename.
 * @param origin - the run that produced it.
 */
export async function rememberOrigin(name: string, origin: ImagineFileOrigin): Promise<void> {
  const copies = takeCopies(name)
  await amend(name, note => ({ ...note, origin, ...copies === undefined ? {} : { copies } }))
}

/**
 * File what was seen in a produced file.
 * @param name - the produced file's basename.
 * @param sight - the vision model's description.
 */
export async function rememberSight(name: string, sight: string): Promise<void> {
  const text = sight.trim().slice(0, MAX_SIGHT_CHARS)
  if (text.length === 0) return
  await amend(name, note => ({ ...note, sight: text }))
}

/**
 * Add the caption of a story's shot to a file already filed on disk.
 *
 * A shot that was drawn before the fallback reply landed has its note already
 * written, without a caption: the Details card would keep showing the English
 * beat for the rest of the file's life. The note is amended rather than
 * replaced, so everything else filed about the file — what was seen in it, the
 * seconds, the source — stays as it was.
 * @param name - the produced file's basename.
 * @param caption - the caption the plan now carries for that shot.
 * @param language - the language of the page it was written for.
 */
export async function rememberCaption(name: string, caption: string, language: string): Promise<void> {
  const text = caption.trim()
  if (text.length === 0) return
  await amend(name, (note) => note.origin === undefined
    ? note
    : { ...note, origin: { ...note.origin, caption: text, captionLanguage: language } })
}

/**
 * Drop everything filed about a deleted file.
 * @param name - the produced file's basename.
 */
export async function forgetNote(name: string): Promise<void> {
  const path = notePath(name)
  if (path === undefined) return
  // In the same queue as the amends: an amend that had already read the note
  // would otherwise write it back after the unlink, an orphan note for a file
  // that is gone.
  await serialized(path, async () => { await unlinkNote(path) }).catch(() => undefined)
}

/** Remove a note file; the caller holds the note's queue. */
async function unlinkNote(path: string): Promise<void> {
  try {
    await unlink(path)
  } catch { /* already gone, or never filed */ }
}

/**
 * Read-modify-write one note, never throwing.
 *
 * One change at a time per note, written by rename: the origin of a finished
 * run and the sight of the same file arrive together, and two unserialised
 * amends each wrote back the note they had read, dropping the other's half;
 * a crash in the middle of a plain write left a truncated JSON.
 */
async function amend(name: string, change: (note: ImagineFileNote) => ImagineFileNote): Promise<void> {
  const path = notePath(name)
  if (path === undefined) return
  try {
    await serialized(path, async () => {
      const next = change(await recallNote(name) ?? {})
      if (next.origin === undefined && next.sight === undefined) {
        await unlinkNote(path)
        return
      }
      await writeFileAtomic(path, JSON.stringify(next), { mode: 0o600 })
    })
  } catch { /* the note is a convenience, the file is the deliverable */ }
}

/** Read a note back off disk, dropping anything that is not its shape. */
function noteOf(value: unknown): ImagineFileNote | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const record = value as Record<string, unknown>
  const origin = originOf(record.origin)
  const sight = typeof record.sight === 'string' && record.sight.trim().length > 0 ? record.sight : undefined
  if (origin === undefined && sight === undefined) return undefined
  const copies = copiesOf(record.copies)
  return {
    ...origin === undefined ? {} : { origin },
    ...sight === undefined ? {} : { sight },
    ...copies.length === 0 ? {} : { copies },
  }
}

function originOf(value: unknown): ImagineFileOrigin | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const record = value as Record<string, unknown>
  if (typeof record.action !== 'string' || typeof record.prompt !== 'string') return undefined
  const text = (key: string): string | undefined => {
    const value = record[key]
    return typeof value === 'string' ? value : undefined
  }
  const fields = (): Readonly<Record<string, string | number | boolean>> | undefined => {
    if (typeof record.customFields !== 'object' || record.customFields === null || Array.isArray(record.customFields)) return undefined
    const kept: Record<string, string | number | boolean> = {}
    for (const [key, entry] of Object.entries(record.customFields as Record<string, unknown>)) {
      if (typeof entry === 'string' || typeof entry === 'number' || typeof entry === 'boolean') kept[key] = entry
    }
    return Object.keys(kept).length === 0 ? undefined : kept
  }
  return {
    action: record.action as ImagineAction | HostEdit,
    prompt: record.prompt,
    ...text('customWorkflowId') === undefined ? {} : { customWorkflowId: text('customWorkflowId') as string },
    ...text('card') === undefined || text('card')?.length === 0 ? {} : { card: text('card') },
    ...fields() === undefined ? {} : { customFields: fields() },
    ...text('pose') === undefined ? {} : { pose: text('pose') as string },
    ...text('aspect') === undefined ? {} : { aspect: text('aspect') as string },
    ...text('resolution') === undefined ? {} : { resolution: text('resolution') as string },
    ...typeof record.seconds === 'number' && Number.isFinite(record.seconds) ? { seconds: record.seconds } : {},
    ...text('source') === undefined ? {} : { source: text('source') as string },
    ...text('changes') === undefined ? {} : { changes: text('changes') as string },
    ...text('subject') === undefined ? {} : { subject: text('subject') as string },
    ...typeof record.lipsync === 'number' && Number.isFinite(record.lipsync) ? { lipsync: record.lipsync } : {},
    ...typeof record.tookMs === 'number' && Number.isFinite(record.tookMs) ? { tookMs: record.tookMs } : {},
    ...text('caption') === undefined || text('caption')?.length === 0 ? {} : { caption: text('caption') },
    ...text('captionLanguage') === undefined || text('captionLanguage')?.length === 0
      ? {}
      : { captionLanguage: text('captionLanguage') },
  }
}
