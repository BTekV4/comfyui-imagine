/** Adding and removing a LoRA whose model is read by a switch. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ComfyGraph } from '../server/vendor/comfyui/index.ts'
import { danglingLinks, insertLora, removeLora } from '../server/vendor/tool-comfy/lora.ts'

const lora = (from: string) => ({ class_type: 'LoraLoaderModelOnly', inputs: { lora_name: 'a.safetensors', strength_model: 1, model: [from, 0] } })
const graph = (): ComfyGraph => ({
  ckpt: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'c.safetensors' } },
  text: { class_type: 'CLIPTextEncode', inputs: { text: 'x', clip: ['ckpt', 1] } },
  first: lora('ckpt'),
  extra: lora('first'),
  pick: { class_type: 'ComfySwitchNode', inputs: { switch: true, on_false: ['first', 0], on_true: ['extra', 0] } },
  sampler: { class_type: 'KSampler', inputs: { model: ['pick', 0], positive: ['text', 0] } },
} as unknown as ComfyGraph)

test('removing a LoRA hands its model to a switch as well', () => {
  const next = removeLora(graph(), 'first')
  assert.deepEqual(danglingLinks(next), [])
  assert.deepEqual(next.pick?.inputs.on_false, ['ckpt', 0])
  assert.deepEqual(next.extra?.inputs.model, ['ckpt', 0])
  assert.deepEqual(removeLora(next, 'extra').pick?.inputs.on_true, ['ckpt', 0])
})

test('adding one reaches a switch and leaves the clip alone', () => {
  const plain = removeLora(removeLora(graph(), 'first'), 'extra')
  const { graph: next, node } = insertLora(plain, { loraName: 'b.safetensors', strength: 0.5 })
  assert.deepEqual([next.pick?.inputs.on_false, next.pick?.inputs.on_true], [[node, 0], [node, 0]])
  assert.deepEqual(next.text?.inputs.clip, ['ckpt', 1])
  assert.deepEqual(next[node]?.inputs.model, ['ckpt', 0])
})
