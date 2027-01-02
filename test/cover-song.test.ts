/**
 * «Cover a song»: how long it lasts, which words it sings, what the graph is
 * given, and the files it starts from.
 */
import './helpers/page-globals.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { parse } from 'yaml'
import type { ComfyGraph } from '../server/vendor/comfyui/types.ts'
import { toolOf } from '../server/vendor/tool-comfy/gallery.ts'
import { readJobRequest } from '../server/vendor/tool-comfy/job-request.ts'
import { modelLabelOfGraph } from '../server/vendor/tool-comfy/model-label.ts'
import { setImagineModels } from '../server/vendor/tool-comfy/imagine-models.ts'
import { coverCeiling, coverSeconds, writeCoverScore } from '../server/vendor/tool-comfy/music-prompt.ts'
import type { GalleryItem } from '../shared/imagine-types.ts'
import { createComposerStore } from '../web/vendor-imagine/client/composer-store.ts'
import { panelRunOf } from '../web/vendor-imagine/client/panel-runs.ts'
import { extrasFor } from '../web/vendor-imagine/client/run-extras.ts'
import { WORKFLOW_SPECS } from '../web/vendor-imagine/client/workflow-specs.ts'

const root = new URL('../', import.meta.url)
const graph = JSON.parse(await readFile(new URL('workflows/audio_cover_ace_yue2_API.json', root), 'utf8')) as ComfyGraph

/** A host whose text model gives this answer, and records what it was asked. */
function writer(answer: unknown, asked: string[] = []): never {
  setImagineModels({ vision: { provider: 'p', model: 'm' }, text: { provider: 'p', model: 'm' } })
  return { llm: { stream: async function* (request: unknown) {
    asked.push(JSON.stringify(request))
    yield { type: 'text-delta', text: JSON.stringify(answer) }
  } } } as never
}

test('a cover lasts as long as its song, inside what the graph composes', () => {
  assert.equal(coverSeconds(undefined, 183.2), 184)
  assert.equal(coverSeconds(40, 183.2), 40)
  assert.equal(coverSeconds(undefined, 4000), 600)
  assert.equal(coverSeconds(undefined, 2), 10)
  for (const unread of [undefined, 0, Number.NaN]) assert.equal(coverSeconds(undefined, unread), 120)
})

test('a sung cover has room to finish its last line, unless a length was asked for', () => {
  assert.equal(coverCeiling(60, true, false), 90)
  assert.equal(coverCeiling(60, false, false), 60)
  assert.equal(coverCeiling(60, true, true), 60)
  assert.equal(coverCeiling(500, true, false), 600)
})

test('the words sung are the user\'s, and none make an instrumental', async () => {
  const mine = 'uno due tre quattro cinque sei sette otto'
  const tagged = await writeCoverScore(writer({ caption: 'Jazz', lyrics: `[Verse]\n${mine}` }), 'jazz', mine)
  assert.deepEqual([tagged?.caption, tagged?.lyrics], ['Jazz', `[Verse]\n${mine}`])
  const rewritten = await writeCoverScore(writer({ caption: 'Jazz', lyrics: '[Verse]\nparole del tutto diverse da quelle date' }), 'jazz', mine)
  assert.equal(rewritten?.lyrics, mine)
  const asked: string[] = []
  const played = await writeCoverScore(writer({ caption: 'Bossa', lyrics: 'la la' }, asked), 'bossa', ' ')
  assert.equal(played?.lyrics, '')
  assert.match(asked[0] ?? '', /no words to sing/)
})

test('the shipped entry points at inputs its graph has', async () => {
  const config = parse(await readFile(new URL('config.example.yaml', root), 'utf8')) as { toolComfy: { workflows: Record<string, Record<string, unknown>> } }
  const entry = config.toolComfy.workflows['coverSong'] as Record<string, string> & { lyrics: { nodeId: string; field: string }; duration: { nodeId: string; field: string } }
  const pins = [[entry['audioNodeId'], entry['audioField']], [entry['promptNodeId'], entry['promptField']], [entry['seedNodeId'], entry['seedField']],
    [entry.lyrics.nodeId, entry.lyrics.field], [entry.duration.nodeId, entry.duration.field]]
  for (const [node, field] of pins) assert.ok(field !== undefined && field in (graph[node ?? '']?.inputs ?? {}), `${String(node)}.${String(field)}`)
  // Every link lands on a node of the graph.
  for (const [id, node] of Object.entries(graph)) {
    for (const value of Object.values(node.inputs)) if (Array.isArray(value)) assert.ok(graph[String(value[0])] !== undefined, `${id} -> ${String(value[0])}`)
  }
  assert.equal(modelLabelOfGraph(graph), 'ACE Music v1 Flash · YuE2')
})

test('a cover starts from a track or a clip, and says so when it has neither', async () => {
  const workflows = { coverSong: { graph } } as never as Parameters<typeof readJobRequest>[0]
  const plan = await readJobRequest(workflows, '/nowhere', { action: 'coverSong', prompt: 'jazz', source: 'song.mp3' })
  assert.deepEqual([plan.source, plan.prompt], ['song.mp3', 'jazz'])
  for (const source of [undefined, 'photo.png']) {
    await assert.rejects(readJobRequest(workflows, '/nowhere', { action: 'coverSong', prompt: 'jazz', ...source === undefined ? {} : { source } }))
  }
  await assert.rejects(readJobRequest({}, '/nowhere', { action: 'coverSong', prompt: 'jazz', source: 'song.mp3' }), /coverSong/)
  assert.equal(toolOf('cover_song-1.mp3'), 'cover_song')
})

test('the panel sends the song, the style and the words, and names the models', () => {
  const spec = WORKFLOW_SPECS.coverSong
  const song = { name: 'song.mp3', kind: 'audio', size: 1, mtime: 1 } as GalleryItem
  const state = { ...createComposerStore().get(), sources: [song], prompt: ' jazz ' }
  const run = panelRunOf(spec, state)
  assert.deepEqual([run?.action, run?.from.name, run?.over.prompt], ['coverSong', 'song.mp3', 'jazz'])
  const choices = { state, over: run?.over, aspect: '16:9', resolution: '720p', seconds: 10, song: undefined, reference: undefined } as never as Parameters<typeof extrasFor>[1]
  assert.deepEqual(extrasFor('coverSong', { ...choices, lyrics: ' ' }), {})
  assert.deepEqual(extrasFor('coverSong', { ...choices, lyrics: ' la ' }), { lyrics: 'la' })
  assert.ok(spec?.credits?.some(credit => credit.name === 'ACE Music' && credit.href === 'https://acemusic.ai'))
})
