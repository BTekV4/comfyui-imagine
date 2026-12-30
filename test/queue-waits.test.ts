/**
 * The queue and a ComfyUI that is not there: what waits for it, what says so.
 */
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ImagineHost } from '../server/src/host.ts'
import type { ImagineJob } from '../server/vendor/tool-comfy/job-queue.ts'

const home = mkdtempSync(join(tmpdir(), 'imagine-waits-'))
process.env.IMAGINE_HOME = home
const { ComfyError } = await import('../server/vendor/comfyui/index.ts')
const { resumeQueuedJobs } = await import('../server/vendor/tool-comfy/imagine-jobs.ts')
const { cancelImagineJob, getImagineJob, putJob } = await import('../server/vendor/tool-comfy/job-queue.ts')
const { saveJob } = await import('../server/vendor/tool-comfy/job-store.ts')
const { enqueueJob, waitForComfy } = await import('../server/vendor/tool-comfy/run-job.ts')
after(() => { rmSync(home, { recursive: true, force: true }) })

const away = (): never => { throw new ComfyError('ComfyUI unreachable: fetch failed', 'COMFY_UNREACHABLE') }
const card = { graph: { a: { class_type: 'KSampler', inputs: {} } }, outputExt: 'webp' }
const workflows = { 'custom:card-1': card } as never
const jobOf = (id: string): ImagineJob => ({
  id, action: 'custom', prompt: 'x', status: 'queued', createdAt: Date.now(), customWorkflowId: 'card-1',
})
const pause = async (ms: number): Promise<void> => { await new Promise((resolve) => { setTimeout(resolve, ms) }) }

test('a turn is held until ComfyUI answers', async () => {
  let asked = 0
  const ctx = { comfy: { serverReport: async () => { asked += 1; if (asked < 4) away() } } } as unknown as ImagineHost
  putJob('held', jobOf('held'))
  await waitForComfy(ctx, 'held', 1)
  assert.equal(asked, 4)
  assert.equal(getImagineJob('held')?.status, 'queued')
})

test('cancelling a held job ends its wait', async () => {
  const ctx = { comfy: { serverReport: async () => away(), cancel: async () => undefined } } as unknown as ImagineHost
  putJob('dropped', jobOf('dropped'))
  const held = waitForComfy(ctx, 'dropped', 5)
  await cancelImagineJob(ctx, 'dropped')
  await held
  assert.equal(getImagineJob('dropped')?.status, 'cancelled')
})

test('asked for on an idle queue it fails at once; resumed it stays queued and on disk', async () => {
  const ctx = {
    comfy: new Proxy({}, { get: () => async () => away() }),
    logger: console,
  } as unknown as ImagineHost
  putJob('fresh', jobOf('fresh'))
  enqueueJob(ctx, card as never, workflows, home, jobOf('fresh'))
  for (let turn = 0; turn < 100 && getImagineJob('fresh')?.status !== 'error'; turn += 1) await pause(20)
  assert.equal(getImagineJob('fresh')?.status, 'error')

  for (const id of ['back-1', 'back-2']) saveJob(jobOf(id), { key: 'custom:card-1' })
  assert.equal(resumeQueuedJobs(ctx, workflows, home, Promise.resolve()), 2)
  await pause(300)
  assert.deepEqual(['back-1', 'back-2'].map(id => getImagineJob(id)?.status), ['queued', 'queued'])
  assert.equal(readdirSync(join(home, 'comfy', 'queue')).length, 2)
  for (const id of ['back-1', 'back-2']) await cancelImagineJob(ctx, id)
})
