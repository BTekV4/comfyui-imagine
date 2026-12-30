/**
 * The jobs still to run, on disk, so a restart does not lose them.
 *
 * One file per job in `<data>/comfy/queue/`, written when the job is queued
 * and removed when it settles: what is left at boot is what the restart
 * interrupted. A painted mask sits beside its job as a PNG. The writes are
 * synchronous on purpose — a few kilobytes, and a job that settles right
 * after it was queued can never leave its file behind.
 *
 * Only ordinary jobs are kept. A music video and its stages are resumed from
 * their own record (`resumeUnfinishedStories`).
 * @module tool-comfy/job-store
 */

import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dataPath } from '../home-paths/index.ts'
import type { ImagineJob } from './job-queue.ts'
import type { LoadedWorkflow } from './index.ts'
import type { WorkflowGraphs } from './workflow-fields.ts'

/** Which loaded graph a job runs: its key in the map, and in which half of it. */
export interface GraphRef {
  readonly key: string
  /** The graph is the entry's high recipe (`workflows.high`). */
  readonly high?: true
}

/** One interrupted job, as its file holds it. */
export interface SavedJob {
  readonly job: ImagineJob
  readonly graph: GraphRef
  /** Its place in the queue: the files are read back in this order. */
  readonly order: number
  /** How many times it has started: a job that takes the server down must not come back forever. */
  readonly starts: number
  readonly mask?: Uint8Array
}

/** The jobs on disk that this process knows of, without their masks. */
const saved = new Map<string, Omit<SavedJob, 'mask'>>()
/** The jobs this process has already counted a start for. */
const started = new Set<string>()
let nextOrder = 1
let closing = false

const folder = (): string => dataPath('comfy', 'queue')
const fileOf = (id: string): string => join(folder(), `${id}.json`)
const maskOf = (id: string): string => join(folder(), `${id}.png`)

/** Replace one file in a single step. */
function writeWhole(path: string, content: string | Uint8Array): void {
  mkdirSync(folder(), { recursive: true, mode: 0o700 })
  const temp = `${path}.tmp`
  writeFileSync(temp, content, { mode: 0o600 })
  renameSync(temp, path)
}

/** A disk that refuses the write costs the resume, never the run. */
function attempt(id: string, write: () => void): void {
  try {
    write()
  } catch (error: unknown) {
    console.warn(`[imagine] job ${id} will not survive a restart: ${String(error)}`)
  }
}

/**
 * Where a loaded graph sits in the map, to find it again after a restart.
 * @param workflows - every loaded graph.
 * @param workflow - the one a job runs.
 * @returns its reference, or undefined when it is not one of them.
 */
export function graphRefOf(workflows: WorkflowGraphs, workflow: LoadedWorkflow): GraphRef | undefined {
  const keyIn = (map: object): string | undefined =>
    Object.entries(map).find(([key, loaded]) => key !== 'high' && loaded === workflow)?.[0]
  const key = keyIn(workflows)
  if (key !== undefined) return { key }
  const high = keyIn(workflows.high ?? {})
  return high === undefined ? undefined : { key: high, high: true }
}

/** The graph a reference names, when this deployment still has it. */
export function graphOf(workflows: WorkflowGraphs, ref: GraphRef): LoadedWorkflow | undefined {
  const map = (ref.high === true ? workflows.high ?? {} : workflows) as Readonly<Record<string, LoadedWorkflow | undefined>>
  return map[ref.key]
}

/**
 * Keep one queued job until it settles.
 * @param job - the job as it was queued.
 * @param graph - the graph it runs.
 * @param mask - its painted zone, when it has one.
 */
export function saveJob(job: ImagineJob, graph: GraphRef, mask?: Uint8Array): void {
  attempt(job.id, () => {
    const entry = { job, graph, order: nextOrder++, starts: 0 }
    if (mask !== undefined) writeWhole(maskOf(job.id), mask)
    writeWhole(fileOf(job.id), JSON.stringify(entry))
    saved.set(job.id, entry)
  })
}

/** Remove one job's files. */
function forgetJob(id: string): void {
  saved.delete(id)
  started.delete(id)
  attempt(id, () => {
    rmSync(fileOf(id), { force: true })
    rmSync(maskOf(id), { force: true })
  })
}

/**
 * Follow a job's status: count its start, drop its file once it settles.
 *
 * While the process is stopping, a run that ends in error or cancelled is the
 * stop itself landing, so the job stays on disk for the next boot; one that
 * finished is really finished, and running it again would make a second copy.
 * @param id - the job.
 * @param status - the status just written.
 */
export function followJob(id: string, status: ImagineJob['status']): void {
  const entry = saved.get(id)
  if (entry === undefined || status === 'queued') return
  if (status === 'running') {
    if (started.has(id)) return
    started.add(id)
    const next = { ...entry, starts: entry.starts + 1 }
    saved.set(id, next)
    attempt(id, () => { writeWhole(fileOf(id), JSON.stringify(next)) })
    return
  }
  if (closing && status !== 'done') return
  forgetJob(id)
}

/** The process is stopping: see {@link followJob}. */
export function closeJobStore(): void {
  closing = true
}

/** One file read back, or undefined when it is not a saved job. */
function readSaved(id: string): SavedJob | undefined {
  try {
    const raw = JSON.parse(readFileSync(fileOf(id), 'utf8')) as Partial<SavedJob> | null
    if (raw?.job?.id !== id || typeof raw.job.action !== 'string' || typeof raw.job.createdAt !== 'number'
      || typeof raw.graph?.key !== 'string' || typeof raw.order !== 'number' || typeof raw.starts !== 'number') return undefined
    const entry = { job: raw.job, graph: raw.graph, order: raw.order, starts: raw.starts }
    if (raw.job.painted !== true) return entry
    try {
      return { ...entry, mask: new Uint8Array(readFileSync(maskOf(id))) }
    } catch {
      // The run says the painted zone was lost.
      return entry
    }
  } catch {
    return undefined
  }
}

/**
 * The jobs the last process left unfinished, in the order they were queued.
 *
 * Called once at boot. A file that does not read, or older than `since`, is
 * removed: a queue found again days later is not one anybody is waiting for.
 * @param since - the oldest `createdAt` still worth resuming.
 * @returns the interrupted jobs; the ones resumed keep their files.
 */
export function readSavedJobs(since: number): SavedJob[] {
  closing = false
  saved.clear()
  started.clear()
  let names: string[]
  try {
    names = readdirSync(folder())
  } catch {
    return []
  }
  const jobs: SavedJob[] = []
  for (const name of names) {
    if (!name.endsWith('.json')) continue
    const id = name.slice(0, -'.json'.length)
    const entry = readSaved(id)
    if (entry === undefined || entry.job.createdAt < since) {
      forgetJob(id)
      continue
    }
    const { mask: _mask, ...kept } = entry
    saved.set(id, kept)
    jobs.push(entry)
  }
  jobs.sort((a, b) => a.order - b.order)
  nextOrder = (jobs.at(-1)?.order ?? 0) + 1
  return jobs
}

/** Remove what the last process left, for a deployment that does not resume. */
export function dropSavedJobs(): void {
  for (const { job } of readSavedJobs(0)) forgetJob(job.id)
}
