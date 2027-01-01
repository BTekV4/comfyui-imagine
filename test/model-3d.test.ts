/**
 * «Photo to 3D»: the picture filed inside a model, the sides a run does not
 * have leaving the graph, and the panel's slots keeping their place.
 */
import './helpers/page-globals.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { embedPoster, posterOf } from '../server/vendor/tool-comfy/mesh-poster.ts'
import { bytesMatchExt, kindOf, mimeOf } from '../server/vendor/tool-comfy/gallery.ts'
import { dropUnused } from '../server/vendor/tool-comfy/high-inputs.ts'
import type { ComfyGraph } from '../server/vendor/comfyui/types.ts'
import { modelViewsOf } from '../shared/model-views.ts'
import type { GalleryItem } from '../shared/imagine-types.ts'
import { createComposerStore } from '../web/vendor-imagine/client/composer-store.ts'
import { slotsOf } from '../web/vendor-imagine/client/job-cards.ts'
import { panelRunOf } from '../web/vendor-imagine/client/panel-runs.ts'
import { extrasFor } from '../web/vendor-imagine/client/run-extras.ts'
import { WORKFLOW_SPECS } from '../web/vendor-imagine/client/workflow-specs.ts'

/** The smallest GLB: a header and its JSON chunk. */
function glb(): Buffer {
  const json = Buffer.from('{"asset":{"version":"2.0"}} ')
  assert.equal(json.length % 4, 0)
  const file = Buffer.alloc(20 + json.length)
  file.write('glTF', 0, 'latin1')
  file.writeUInt32LE(2, 4)
  file.writeUInt32LE(file.length, 8)
  file.writeUInt32LE(json.length, 12)
  file.write('JSON', 16, 'latin1')
  json.copy(file, 20)
  return file
}

test('a model carries its picture and stays the same model', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'imagine-glb-'))
  try {
    const path = join(dir, 'model.glb')
    const picture = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
    await writeFile(path, glb())
    assert.equal(await posterOf(path), undefined)
    assert.equal(await embedPoster(path, picture), true)
    assert.deepEqual(Buffer.from(await posterOf(path) ?? []).subarray(0, picture.length), picture)
    const after = await readFile(path)
    assert.equal(after.readUInt32LE(8), after.length, 'the declared length is the file’s')
    assert.equal(after.length % 4, 0)
    assert.deepEqual(after.subarray(12, glb().length), glb().subarray(12), 'the model itself is untouched')
    assert.equal(await embedPoster(path, picture), false, 'one picture only')
    assert.deepEqual(await readFile(path), after)
  } finally {
    await rm(dir, { recursive: true })
  }
})

test('a file that is not a model, or is cut short, is left alone', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'imagine-glb-'))
  try {
    for (const [name, bytes] of [['text.glb', Buffer.from('not a model at all')], ['short.glb', glb().subarray(0, 30)], ['empty.glb', Buffer.alloc(0)]] as const) {
      const path = join(dir, name)
      await writeFile(path, bytes)
      assert.equal(await embedPoster(path, Buffer.from([1, 2, 3, 4])), false, name)
      assert.equal(await posterOf(path), undefined, name)
      assert.deepEqual(await readFile(path), bytes, name)
    }
  } finally {
    await rm(dir, { recursive: true })
  }
})

test('a .glb is a 3D model by its name and by its bytes', () => {
  assert.equal(kindOf('create_model-1.glb'), 'mesh')
  assert.equal(mimeOf('create_model-1.glb'), 'model/gltf-binary')
  assert.ok(bytesMatchExt(glb(), 'glb'))
  assert.ok(!bytesMatchExt(Buffer.from('<html></html>000'), 'glb'))
})

test('the views are the three known sides, by name', () => {
  assert.deepEqual(modelViewsOf({ left: 'a.png', back: '', top: 'c.png', right: 4 }), { left: 'a.png' })
  for (const none of [undefined, null, 'a.png', {}, { top: 'c.png' }]) assert.equal(modelViewsOf(none), undefined)
})

test('the shipped graph of several sides loses a side whole, and keeps what the others share', async () => {
  const graph = JSON.parse(await readFile(new URL('../workflows/model_pixal3d_views_API.json', import.meta.url), 'utf8')) as ComfyGraph
  const before = Object.keys(graph).length
  const reader = graph['324']!
  const link = reader.inputs['left'] as [string, number]
  Reflect.deleteProperty(reader.inputs, 'left')
  dropUnused(graph, [link[0]])
  assert.equal(graph['view:left'], undefined)
  assert.equal(Object.keys(graph).length, before - 3, 'the loader, its cut-out and its crop')
  assert.ok(graph['193'] !== undefined, 'the cut-out model still serves the other sides')
  for (const node of Object.values(graph)) {
    for (const value of Object.values(node.inputs)) {
      if (Array.isArray(value)) assert.ok(graph[String(value[0])] !== undefined, `a link to ${String(value[0])} dangles`)
    }
  }
})

test('the back stays the back with no left given', () => {
  const photo = (name: string): GalleryItem => ({ name, kind: 'image', size: 1, mtime: 1 })
  const spec = WORKFLOW_SPECS.model3d
  const state = { ...createComposerStore().get(), sources: [photo('f.png'), photo('b.png')], slotFiles: { photo: 'f.png', back: 'b.png' } }
  const slots = slotsOf(spec, state.sources, state.slotFiles)
  assert.deepEqual([slots['photo']?.name, slots['left'], slots['back']?.name], ['f.png', undefined, 'b.png'])
  const run = panelRunOf(spec, state)
  assert.deepEqual([run?.action, run?.from.name, run?.over.views], ['model3d', 'f.png', { back: 'b.png' }])
  const sent = extrasFor('model3d', { state, over: run?.over, aspect: '16:9', resolution: '720p', seconds: 5, lyrics: '', song: undefined, reference: undefined })
  assert.deepEqual(sent, { views: { back: 'b.png' } })
  // Without the front there is nothing to start, whatever else is there.
  assert.equal(panelRunOf(spec, { ...state, slotFiles: { back: 'b.png' } }), undefined)
  // Another panel still fills its slots in order.
  assert.equal(slotsOf(WORKFLOW_SPECS.compose, state.sources, state.slotFiles)['reference']?.name, 'b.png')
})
