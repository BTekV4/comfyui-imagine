/**
 * ComfyUI's own copies of the studio's files, and what the Trash does to them.
 *
 * Every run leaves its files in ComfyUI's output folder too — a second copy,
 * and a third in the cloud when that folder is a synced one. The comfyui-imagine
 * pack says which files a run saved (`/imagine/outputs/made`); they are filed in
 * the produced file's note, and with `trashComfyCopies` on they leave the output
 * folder when the file goes to the Trash, come back when it is restored, and are
 * removed when it is deleted for good.
 *
 * ComfyUI is often another machine, and it may be off: what has to be done is
 * kept in `<data>/comfy/comfy-copies.json` and tried again until it answers.
 * @module tool-comfy/comfy-copies
 */

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import { dataPath } from '../home-paths/index.ts'
import { ComfyError, type ComfyMediaRef } from '../comfyui/types.ts'
import type { ComfyUi } from '../comfyui/index.ts'

/** One file in ComfyUI's output folder, as it was when the run ended. */
export interface ComfyCopy {
  /** Relative to the output folder, with `/`. */
  readonly path: string
  readonly size: number
  readonly mtime: number
}

/** One thing to do on ComfyUI's side; `id` is the Trash entry's. */
type CopyTask =
  | { readonly do: 'hold'; readonly id: string; readonly files: readonly ComfyCopy[] }
  | { readonly do: 'restore' | 'purge'; readonly id: string }

type OutputsClient = Pick<ComfyUi, 'outputsCall'>

const RETRY_MS = 5 * 60_000
const CALL_TIMEOUT_MS = 20_000
/** Produced files whose note was never written: a run's scratch, mostly. */
const MAX_UNFILED = 500

/** The copies of files just produced, until their note is written. */
const unfiled = new Map<string, readonly ComfyCopy[]>()

let client: OutputsClient | undefined
let enabled = (): boolean => false
let tasks: CopyTask[] | undefined
let working: Promise<void> | undefined
let retry: ReturnType<typeof setTimeout> | undefined

const queuePath = (): string => dataPath('comfy', 'comfy-copies.json')

/** A copy read back from JSON, or undefined when it is not one. */
function copyOf(value: unknown): ComfyCopy | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { path, size, mtime } = value as Record<string, unknown>
  return typeof path === 'string' && path !== '' && typeof size === 'number' && typeof mtime === 'number'
    ? { path, size, mtime }
    : undefined
}

/** The copies filed in a note, whatever else is there. */
export function copiesOf(value: unknown): readonly ComfyCopy[] {
  return Array.isArray(value) ? value.flatMap(entry => copyOf(entry) ?? []) : []
}

/**
 * Learn what one run saved on ComfyUI's side, for the notes of its files.
 *
 * Each file gets the output it was downloaded from. A picture the run saved
 * without reporting it goes with the run's file when there is only one: with
 * several there is no telling which it belongs to, and it is left alone.
 * Never throws: an older pack, or none, only means nothing is known.
 * @param comfy - the ComfyUI client.
 * @param promptId - the finished run.
 * @param produced - every downloaded file with the reference it came from.
 */
export async function learnCopies(
  comfy: OutputsClient,
  promptId: string,
  produced: readonly { readonly path: string; readonly ref: ComfyMediaRef }[],
): Promise<void> {
  try {
    const answer = await comfy.outputsCall('made', { prompt_id: promptId }, AbortSignal.timeout(CALL_TIMEOUT_MS)) as { files?: unknown } | undefined
    if (!Array.isArray(answer?.files)) return
    const found = (answer.files as unknown[]).flatMap((entry) => {
      const copy = copyOf(entry)
      return copy === undefined ? [] : [{ copy, reported: (entry as { reported?: unknown }).reported === true }]
    })
    for (const { path, ref } of produced) {
      const own = ref.subfolder === '' ? ref.filename : `${ref.subfolder.replaceAll('\\', '/')}/${ref.filename}`
      const copies = found.filter(entry => entry.reported
        ? ref.type === 'output' && entry.copy.path === own
        : produced.length === 1).map(entry => entry.copy)
      if (copies.length > 0) unfiled.set(basename(path), copies)
    }
    for (const name of unfiled.keys()) {
      if (unfiled.size <= MAX_UNFILED) break
      unfiled.delete(name)
    }
  } catch { /* the copies stay where they are; the generation is what matters */ }
}

/** The copies learned for a file, handed to its note once. */
export function takeCopies(name: string): readonly ComfyCopy[] | undefined {
  const copies = unfiled.get(name)
  unfiled.delete(name)
  return copies
}

/** The tasks on disk, read once. */
function pending(): CopyTask[] {
  if (tasks !== undefined) return tasks
  tasks = []
  try {
    const raw = JSON.parse(readFileSync(queuePath(), 'utf8')) as unknown
    for (const entry of Array.isArray(raw) ? raw as Record<string, unknown>[] : []) {
      if (typeof entry?.id !== 'string') continue
      if (entry.do === 'hold') tasks.push({ do: 'hold', id: entry.id, files: copiesOf(entry.files) })
      else if (entry.do === 'restore' || entry.do === 'purge') tasks.push({ do: entry.do, id: entry.id })
    }
  } catch { /* none yet, or unreadable: nothing is owed */ }
  return tasks
}

function savePending(): void {
  const path = queuePath()
  try {
    if (pending().length === 0) {
      rmSync(path, { force: true })
      return
    }
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(`${path}.tmp`, JSON.stringify(pending()), { mode: 0o600 })
    renameSync(`${path}.tmp`, path)
  } catch (error: unknown) {
    console.warn(`[imagine] ComfyUI copies: ${String(error)}`)
  }
}

/**
 * Do what is owed, in order; stop at a ComfyUI that does not answer and come back.
 * @returns whether it ran to the end.
 */
async function work(): Promise<boolean> {
  const comfy = client
  if (comfy === undefined) return false
  for (let task = pending()[0]; task !== undefined; task = pending()[0]) {
    try {
      await comfy.outputsCall(task.do, task.do === 'hold'
        ? { id: task.id, files: task.files }
        : task.do === 'purge' ? { ids: [task.id] } : { id: task.id }, AbortSignal.timeout(CALL_TIMEOUT_MS))
    } catch (error: unknown) {
      if (!(error instanceof ComfyError) || error.code !== 'COMFY_WAIT_FAILED') {
        clearTimeout(retry)
        retry = setTimeout(run, RETRY_MS)
        retry.unref()
        return false
      }
      // It answered no: asking again gets the same answer.
      console.warn(`[imagine] ComfyUI copies of ${task.id}: ${error.message}`)
    }
    pending().shift()
    savePending()
  }
  return true
}

function run(): void {
  working ??= work().then((done) => {
    working = undefined
    // Owed in the instant between the last look and here.
    if (done && pending().length > 0) run()
  })
}

function owe(task: CopyTask): void {
  pending().push(task)
  savePending()
  run()
}

/**
 * Wire the ComfyUI client and the switch, and take up what is still owed.
 * @param comfy - the client.
 * @param on - whether the Trash also moves ComfyUI's copies, read at each file.
 * @returns the disposer that stops the retries.
 */
export function configureComfyCopies(comfy: OutputsClient, on: () => boolean): () => void {
  client = comfy
  enabled = on
  if (pending().length > 0) run()
  return () => {
    clearTimeout(retry)
    client = undefined
  }
}

/** For the tests: when the work under way has ended. */
export async function copiesSettled(): Promise<void> {
  await working
}

/** The copies a note's text files. */
function filedIn(noteRaw: string | undefined): readonly ComfyCopy[] {
  if (noteRaw === undefined) return []
  try {
    return copiesOf((JSON.parse(noteRaw) as { copies?: unknown } | null)?.copies)
  } catch {
    return []
  }
}

/** A file went to the Trash: its copies leave ComfyUI's output folder, when the owner wants it. */
export function holdCopies(id: string, noteRaw: string | undefined): void {
  const files = filedIn(noteRaw)
  if (files.length > 0 && enabled()) owe({ do: 'hold', id, files })
}

/** A file came back from the Trash, or left it for good: its copies follow. */
export function settleCopies(id: string, noteRaw: string | undefined, outcome: 'restore' | 'purge'): void {
  // Whatever the switch says now: it may have been on when they were held.
  if (filedIn(noteRaw).length > 0) owe({ do: outcome, id })
}
