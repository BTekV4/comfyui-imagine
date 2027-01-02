/**
 * What a run is made of, without a page: the fields each action sends
 * (run-extras), the run each card's panel starts (panel-runs) and what a turn
 * of the chat leaves in its project (chat-turn).
 */
import './helpers/page-globals.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AgentChatAnswer } from '../shared/agent-chat.ts'
import type { ImagineProject } from '../shared/imagine-projects.ts'
import { RELIGHT_LOOKS, relightNameOf } from '../shared/relight-looks.ts'
import type { GalleryItem } from '../shared/imagine-types.ts'
import { adoptAnswer, attachRuns, tellAnswer, turnEnd, watchTurn } from '../web/vendor-imagine/client/chat-turn.ts'
import { createComposerStore } from '../web/vendor-imagine/client/composer-store.ts'
import { panelRunOf } from '../web/vendor-imagine/client/panel-runs.ts'
import type { ImagineThought } from '../web/vendor-imagine/client/reading-trace.ts'
import { extrasFor } from '../web/vendor-imagine/client/run-extras.ts'
import { WORKFLOW_SPECS, type WorkflowCardId } from '../web/vendor-imagine/client/workflow-specs.ts'

const photo = (name: string): GalleryItem => ({ name, kind: 'image', size: 1, mtime: 1 })
const clip: GalleryItem = { name: 'clip.mp4', kind: 'video', size: 1, mtime: 1 }
const song: GalleryItem = { name: 'song.mp3', kind: 'audio', size: 1, mtime: 1 }
const state = createComposerStore().get()
const choices = {
  state, over: undefined, aspect: '16:9', resolution: '720p', seconds: 10, lyrics: '', song: undefined, reference: undefined,
} as const
const specOf = (id: WorkflowCardId) => WORKFLOW_SPECS[id]

const project: ImagineProject = { id: 'p-1', title: 'One', createdAt: 1, messages: [], itemNames: ['old.webp'], jobIds: [] }
const answer: AgentChatAnswer = { mode: 'agent', reply: 'Done', jobIds: ['j1', 'j2'], files: [], intents: [], read: true }

test('a long video takes its length from the song, or from the composer without one', () => {
  const silent = extrasFor('story', { ...choices, lyrics: ' la la ' })
  assert.equal(typeof silent.seconds, 'number')
  assert.equal(silent.lyrics, 'la la')
  const sung = extrasFor('story', { ...choices, song, lyrics: ' la la ' })
  assert.equal(sung.song, 'song.mp3')
  assert.equal(sung.seconds, undefined)
  assert.equal(sung.lyrics, undefined)
})

test('a song sends a length only when the line said one', () => {
  assert.equal(extrasFor('music', choices).seconds, undefined)
  assert.equal(extrasFor('music', { ...choices, over: { seconds: 40 } }).seconds, 40)
})

test('a panel without its file starts nothing of its own', () => {
  for (const id of ['bg', 'upscale', 'voice', 'coverSong', 'recreate', 'objectSwap', 'swapPerson', 'relight', 'compose', 'video'] as const) {
    assert.equal(panelRunOf(specOf(id), { ...state, sources: [] }), undefined, id)
  }
})

test('each panel runs its action from the file in its slot', () => {
  const run = (id: WorkflowCardId, sources: readonly GalleryItem[], prompt = '') => panelRunOf(specOf(id), { ...state, sources, prompt })
  assert.equal(run('bg', [photo('a.webp')])?.action, 'bg')
  assert.equal(run('recreate', [clip])?.action, 'scanFrame')
  const swap = run('swapPerson', [clip, photo('who.webp')], 'dance')
  assert.deepEqual([swap?.action, swap?.from.name, swap?.over.prompt, swap?.over.reference?.name], ['swapPerson', 'clip.mp4', 'dance', 'who.webp'])
  const frames = run('video', [photo('a.webp'), photo('b.webp')])
  assert.deepEqual([frames?.from.name, frames?.over.lastSource], ['a.webp', 'b.webp'])
  assert.notEqual(frames?.over.prompt, '')
  assert.equal(run('compose', [photo('a.webp')]), undefined)
})

test('a light is named in the language of the page', () => {
  const look = RELIGHT_LOOKS.find(entry => entry.name !== entry.nameEn)!
  assert.equal(relightNameOf(look, 'it'), look.name)
  assert.equal(relightNameOf(look, 'en'), look.nameEn)
  assert.equal(relightNameOf(look, 'fr'), look.nameEn)
  const run = panelRunOf(specOf('relight'), { ...state, sources: [photo('a.webp')], light: look.id })
  assert.ok(run?.over.prompt?.endsWith(look.nameEn))
})

test('a run is told the moment it is queued, and thinking grows one line', () => {
  let lines: readonly ImagineThought[] = []
  const queued: string[] = []
  const watcher = watchTurn({ set: (next) => { lines = typeof next === 'function' ? next(lines) : next } }, (id) => { queued.push(id) })
  watcher.note({ kind: 'reasoning', text: 'Let me ' })
  watcher.note({ kind: 'reasoning', text: 'think' })
  watcher.note({ kind: 'step', step: 'queued', jobId: 'j1', detail: 'image' })
  assert.deepEqual(queued, ['j1'])
  assert.equal(watcher.thinking(), 'Let me think')
  assert.deepEqual(lines.map(line => line.kind), ['reasoning', 'step'])
  assert.equal(lines[0]?.text, 'Let me think')
})

test('a turn that never read the line keeps saying so', () => {
  assert.equal(turnEnd({ ...answer, read: false }).keep, true)
  assert.equal(turnEnd(answer).keep, undefined)
})

test('the reply carries its thinking, and a turn without a reply writes no bubble', () => {
  const told = tellAnswer(project, 'Done', ' because ', 7)
  assert.equal(told.line, 'a-7')
  assert.equal(told.project.messages[0]?.thinking, 'because')
  assert.deepEqual(tellAnswer(project, '  ', 'because', 7), { project, line: undefined })
})

test('an offer keeps the runs queued before it, without a line to hang them on', () => {
  const next = adoptAnswer(project, { ...answer, reply: '' }, undefined)
  assert.deepEqual(next.jobIds, ['j1', 'j2'])
  assert.deepEqual(next.messages, [])
})

test('the runs and the made files join the project once', () => {
  const told = tellAnswer({ ...project, jobIds: ['j1'] }, 'Done', '', 7)
  const next = adoptAnswer(told.project, { ...answer, files: [{ name: 'old.webp', kind: 'image' }, { name: 'new.webp', kind: 'image' }] }, told.line)
  assert.deepEqual(next.jobIds, ['j1', 'j2'])
  assert.deepEqual(next.itemNames, ['old.webp', 'new.webp'])
  assert.deepEqual(next.messages[0]?.jobIds, ['j1', 'j2'])
  assert.deepEqual(attachRuns(next, 'a-7', ['j2', 'j3']).messages[0]?.jobIds, ['j1', 'j2', 'j3'])
})
