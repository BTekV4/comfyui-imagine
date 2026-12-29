/**
 * The model label a home card shows on its cover: read from the graph's own
 * loaders, not from a table of card names, so a swapped graph changes it.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { modelLabelOfGraph, modelLabelOfName } from '../server/vendor/tool-comfy/model-label.ts'
import type { ComfyGraph } from '../server/vendor/comfyui/index.ts'

const graph = (nodes: Record<string, { class_type: string; inputs: Record<string, unknown> }>): ComfyGraph =>
  nodes as unknown as ComfyGraph

test('a UNETLoader names the model, its family turned into a public name', () => {
  assert.equal(modelLabelOfGraph(graph({ '1': { class_type: 'UNETLoader', inputs: { unet_name: 'krea2_turbo_int8_convrot.safetensors' } } })), 'Krea 2')
  assert.equal(modelLabelOfGraph(graph({ '1': { class_type: 'UNETLoader', inputs: { unet_name: 'qwen_image_2.1_int8_convrot.safetensors' } } })), 'Qwen-Image 2.1')
  assert.equal(modelLabelOfGraph(graph({ '1': { class_type: 'UNETLoader', inputs: { unet_name: 'flux3-image-klein-int8-convrot.safetensors' } } })), 'FLUX.3 Klein')
  assert.equal(modelLabelOfGraph(graph({ '1': { class_type: 'UNETLoader', inputs: { unet_name: 'minimax_music3_dit_fp16.safetensors' } } })), 'MiniMax Music 3')
})

test('a segmentation checkpoint beside an H3 UNET does not join the label', () => {
  assert.equal(modelLabelOfGraph(graph({
    '1': { class_type: 'UNETLoader', inputs: { unet_name: 'minimax_h3_fl2va_pruned_int8_convrot.safetensors' } },
    '2': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'sam3.1_multiplex_fp16.safetensors' } },
  })), 'MiniMax H3')
})

test('the background-removal and RVC loaders are their graph\u2019s primary model', () => {
  assert.equal(modelLabelOfGraph(graph({ '1': { class_type: 'LoadBackgroundRemovalModel', inputs: { bg_removal_name: 'birefnet.safetensors' } } })), 'BiRefNet')
  assert.equal(modelLabelOfGraph(graph({ '1': { class_type: 'LoadRVCModelNode', inputs: { model: 'voice-model.pth' } } })), 'RVC')
})

test('two models in one graph keep both names, without repeats', () => {
  assert.equal(modelLabelOfGraph(graph({
    '1': { class_type: 'UNETLoader', inputs: { unet_name: 'relayvsr_x4_int8_convrot.safetensors' } },
    '2': { class_type: 'UNETLoader', inputs: { unet_name: 'seedvr2_7b_sharp_int8_convrot.safetensors' } },
    '3': { class_type: 'UNETLoader', inputs: { unet_name: 'relayvsr_x4_int8_convrot.safetensors' } },
  })), 'RelayVSR · SeedVR2')
})

test('the Piper text-to-speech node labels its card', () => {
  assert.equal(modelLabelOfGraph(graph({ '1': { class_type: 'ImagineTextToSpeech', inputs: { voice: 'it_IT-paola-medium' } } })), 'Piper')
})

test('a configured model id gets the same public name; no model means no label', () => {
  assert.equal(modelLabelOfName('pocket-tts'), 'PocketTTS')
  assert.equal(modelLabelOfGraph(graph({ '1': { class_type: 'LoadImage', inputs: { image: 'input.png' } } })), undefined)
})
