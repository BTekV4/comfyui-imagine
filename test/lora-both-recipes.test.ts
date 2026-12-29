/** A LoRA edit on a card that ships a fast and a quality recipe reaches both. */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = await mkdtemp(join(tmpdir(), 'imagine-lora-recipes-'))
process.env.IMAGINE_HOME = root
const { customWorkflowsHandler } = await import('../server/vendor/tool-comfy/custom-workflow-routes.ts')
const { graphEditor } = await import('../server/vendor/tool-comfy/workflow-inventory.ts')
const { listLoras } = await import('../server/vendor/tool-comfy/lora.ts')

const { highRecipesOf } = await import('../server/vendor/tool-comfy/workflow-load.ts')
const { loadCustomHighWorkflowsSync } = await import('../server/vendor/tool-comfy/custom-workflows.ts')

const highOf = (file: string) => highRecipesOf(file, [], [], loadCustomHighWorkflowsSync())
const handler = customWorkflowsHandler({} as never, async () => undefined, graphEditor(() => [], undefined, highOf))
const server = createServer((req, res) => { void handler(req, res) })
await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
after(async () => { server.close(); await rm(root, { recursive: true, force: true }) })

const lora = (name: string, from: string) => ({ class_type: 'LoraLoaderModelOnly', inputs: { lora_name: name, strength_model: 1, model: [from, 0] } })
const fast = {
  unet: { class_type: 'UNETLoader', inputs: {} },
  look: lora('look.safetensors', 'unet'),
  distill: lora('distill.safetensors', 'look'),
  sampler: { class_type: 'KSampler', inputs: { model: ['distill', 0] } },
}
const high = {
  unet: { class_type: 'UNETLoader', inputs: {} },
  other_id: lora('look.safetensors', 'unet'),
  sampler: { class_type: 'KSampler', inputs: { model: ['other_id', 0] } },
}

async function card(id: string, graphs: Record<string, unknown>) {
  const dir = join(root, 'custom-workflows', id)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'meta.json'), JSON.stringify({ id, title: 'x', description: '', output: 'image', outputExt: 'png', inputs: [], hasCover: false }))
  for (const [name, graph] of Object.entries(graphs)) await writeFile(join(dir, name), JSON.stringify(graph))
  return {
    loras: async (name: string) => Object.fromEntries(listLoras(JSON.parse(await readFile(join(dir, name), 'utf8'))).map(entry => [entry.loraName, entry.strength])),
    send: async (method: string, path: string, body?: unknown) => {
      const { port } = server.address() as AddressInfo
      const res = await fetch(`http://127.0.0.1:${String(port)}/comfy-custom-workflows/${id}/loras${path}`, {
        method, ...body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } },
      })
      assert.equal(res.status, 200, await res.clone().text())
    },
  }
}

test('adding, tuning and removing a LoRA change both recipes', async () => {
  const { loras, send } = await card('11111111-2222-4333-8444-555555555555', { 'graph.json': fast, 'graph_quality.json': high })
  await send('POST', '', { loraName: 'new.safetensors', strength: 0.5 })
  assert.equal((await loras('graph.json'))['new.safetensors'], 0.5)
  assert.equal((await loras('graph_quality.json'))['new.safetensors'], 0.5)
  await send('PATCH', '/look', { strength: 0.3 })
  assert.equal((await loras('graph_quality.json'))['look.safetensors'], 0.3)
  await send('DELETE', '/look')
  assert.deepEqual(await loras('graph.json'), { 'distill.safetensors': 1, 'new.safetensors': 0.5 })
  assert.deepEqual(await loras('graph_quality.json'), { 'new.safetensors': 0.5 })
  // Only the fast recipe loads this one: the other is left as it is.
  await send('DELETE', '/distill')
  assert.deepEqual(await loras('graph_quality.json'), { 'new.safetensors': 0.5 })
})

test('a card with one recipe is edited as before', async () => {
  const { loras, send } = await card('22222222-2222-4333-8444-555555555555', { 'graph.json': fast })
  await send('DELETE', '/look')
  assert.deepEqual(await loras('graph.json'), { 'distill.safetensors': 1 })
})

test('an entry of the settings page reaches its pathHigh and the card behind it', async () => {
  const id = '33333333-2222-4333-8444-555555555555'
  const { loras } = await card(id, { 'graph.json': fast, 'graph_quality.json': high })
  const teacher = join(root, 'teacher.json')
  await writeFile(teacher, JSON.stringify(high))
  const main = join(root, 'custom-workflows', id, 'graph.json')
  const row = { run: 'imageFromText', key: 'image', label: 'Image', path: `custom:${id}`, loaded: undefined }
  const loaded = { graph: structuredClone(high) } as never
  const holders = [{ file: teacher, loaded }]
  const recipes = () => highRecipesOf(main, [row], holders, { ...loadCustomHighWorkflowsSync(), imageFromText: loaded })
  assert.equal(recipes().length, 2)
  const editor = graphEditor(() => holders, undefined, recipes)
  await editor.editLora(main, { remove: 'look' })
  assert.deepEqual(await loras('graph.json'), { 'distill.safetensors': 1 })
  assert.deepEqual(await loras('graph_quality.json'), {})
  assert.deepEqual(listLoras(JSON.parse(await readFile(teacher, 'utf8'))), [])
  assert.deepEqual(listLoras((loaded as { graph: never }).graph), [])
})
