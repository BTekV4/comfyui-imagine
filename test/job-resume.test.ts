/**
 * The queue across a restart: what is kept on disk, what comes back, in which
 * order, and what must never run twice.
 */
import { after, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ImagineHost } from '../server/src/host.ts'
import type { ImagineJob } from '../server/vendor/tool-comfy/job-queue.ts'

// The data root is read once, when the modules load.
const home = mkdtempSync(join(tmpdir(), 'imagine-queue-'))
process.env.IMAGINE_HOME = home
const { resumeQueuedJobs, startImagineJob } = await import('../server/vendor/tool-comfy/imagine-jobs.ts')
const { cancelImagineJob, getImagineJob, putJob, takePaintedMask } = await import('../server/vendor/tool-comfy/job-queue.ts')
const { closeJobStore, dropSavedJobs, graphOf, graphRefOf, readSavedJobs, saveJob } = await import('../server/vendor/tool-comfy/job-store.ts')
after(() => { rmSync(home, { recursive: true, force: true }) })

const host = { comfy: { cancel: async () => undefined } } as unknown as ImagineHost
const card = { graph: { a: { class_type: 'KSampler', inputs: {} } }, outputExt: 'webp' }
const cardHigh = { graph: { b: { class_type: 'KSampler', inputs: {} } }, outputExt: 'webp' }
const workflows = { 'custom:card-1': card, high: { 'custom:card-1': cardHigh } } as never
const never = new Promise<void>(() => undefined)
const ref = { key: 'custom:card-1' }

let counter = 0
const jobOf = (fields: Partial<ImagineJob> = {}): ImagineJob => ({
  id: `job-${String(++counter)}`, action: 'custom', prompt: 'x', status: 'queued', createdAt: Date.now(),
  customWorkflowId: 'card-1', ...fields,
})
const files = (): string[] => existsSync(join(home, 'comfy', 'queue')) ? readdirSync(join(home, 'comfy', 'queue')).sort() : []

beforeEach(() => {
  rmSync(join(home, 'comfy'), { recursive: true, force: true })
  readSavedJobs(0)
})

test('a graph is found again by its key, the high recipe apart', () => {
  assert.deepEqual(graphRefOf(workflows, card as never), ref)
  assert.deepEqual(graphRefOf(workflows, cardHigh as never), { ...ref, high: true })
  assert.equal(graphRefOf(workflows, { graph: {} } as never), undefined)
  assert.equal(graphOf(workflows, { ...ref, high: true }), cardHigh)
})

test('a job is on disk until it settles, whichever way it does', async () => {
  for (const status of ['done', 'error'] as const) {
    const job = jobOf()
    putJob(job.id, job)
    saveJob(job, ref)
    assert.deepEqual(files(), [`${job.id}.json`])
    putJob(job.id, { ...job, status })
    assert.deepEqual(files(), [])
  }
  const job = jobOf()
  putJob(job.id, job)
  saveJob(job, ref, new Uint8Array([1]))
  assert.equal(files().length, 2)
  await cancelImagineJob(host, job.id)
  assert.deepEqual(files(), [])
})

test('the jobs come back with their ids, in order, the rendering one from the start', () => {
  const jobs = Array.from({ length: 12 }, () => jobOf({ createdAt: Date.now() }))
  for (const job of jobs) saveJob(job, ref)
  const first = jobs[0] as ImagineJob
  putJob(first.id, { ...first, status: 'running', promptId: 'old', startedAt: 1 })
  putJob(first.id, { ...first, status: 'running', promptId: 'old', startedAt: 1, prompt: 'patched' })
  const back = readSavedJobs(0)
  assert.deepEqual(back.map(entry => entry.job.id), jobs.map(job => job.id))
  assert.deepEqual(back.map(entry => entry.starts), [1, ...Array.from({ length: 11 }, () => 0)])
  assert.equal(resumeQueuedJobs(host, workflows, home, never), 12)
  const live = getImagineJob(first.id)
  assert.equal(live?.status, 'queued')
  assert.equal(live?.promptId, undefined)
  assert.equal(files().length, 12)
})

test('stopping keeps a job the stop interrupted, not one that finished', () => {
  const [cut, done] = [jobOf(), jobOf()]
  saveJob(cut, ref)
  saveJob(done, ref)
  closeJobStore()
  putJob(cut.id, { ...cut, status: 'error' })
  putJob(done.id, { ...done, status: 'done' })
  assert.deepEqual(files(), [`${cut.id}.json`])
})

test('a job interrupted three times, or without its graph, is reported and let go', () => {
  const [looping, gone] = [jobOf(), jobOf()]
  saveJob(looping, ref)
  saveJob(gone, { key: 'custom:removed' })
  for (let boot = 0; boot < 3; boot++) {
    putJob(looping.id, { ...looping, status: 'running' })
    readSavedJobs(0)
  }
  assert.equal(resumeQueuedJobs(host, workflows, home, never), 0)
  assert.equal(getImagineJob(looping.id)?.status, 'error')
  assert.match(getImagineJob(looping.id)?.error ?? '', /riavviato più volte/)
  assert.equal(getImagineJob(gone.id)?.status, 'error')
  assert.deepEqual(files(), [])
})

test('a painted zone comes back; an old or broken file is removed', () => {
  const [painted, old] = [jobOf({ painted: true }), jobOf({ createdAt: Date.now() - 25 * 3_600_000 })]
  saveJob(painted, ref, new Uint8Array([1, 2, 3]))
  saveJob(old, ref)
  writeFileSync(join(home, 'comfy', 'queue', 'broken.json'), '{"job":')
  assert.equal(resumeQueuedJobs(host, workflows, home, never), 1)
  assert.deepEqual([...takePaintedMask(painted.id) ?? []], [1, 2, 3])
  assert.deepEqual(files(), [`${painted.id}.json`, `${painted.id}.png`])
  dropSavedJobs()
  assert.deepEqual(files(), [])
})

test('a studio request is kept, a stage of a music video is not', async () => {
  const request = { action: 'custom', prompt: '', customWorkflowId: 'card-1', customFields: {} } as const
  // The queue is held by the tests above, so nothing runs.
  await startImagineJob(host, workflows, home, { ...request, clipId: 'video-1' })
  assert.deepEqual(files(), [])
  await startImagineJob(host, workflows, home, { ...request, count: 2, quality: 'high' })
  const saved = readSavedJobs(0)
  assert.equal(saved.length, 2)
  assert.deepEqual(saved[0]?.graph, { ...ref, high: true })
})
