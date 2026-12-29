/**
 * The model a loaded workflow draws with, as a short name for the home card.
 *
 * The task image of a card is its graph: a Krea 2 graph, a Qwen-Image 2.1
 * edit, a MiniMax H3 clip. Until now the card did not say which, so the only
 * way to find out was to open the settings page and read the node names.
 * This reads the graph itself (UNETLoader / CheckpointLoaderSimple and the two
 * special loaders for background removal and RVC) and turns the file name
 * into the family's public name. Nothing is hard-coded per card: a graph
 * swapped in config.yaml changes its label with it.
 * @module tool-comfy/model-label
 */

import type { ComfyGraph } from '../comfyui/index.ts'

/** Public names of the model families, by what their file names contain. */
const MODEL_NAMES: readonly (readonly [RegExp, string | ((text: string) => string)])[] = [
  [/krea.?2/i, 'Krea 2'],
  [/qwen.?image.?edit/i, 'Qwen-Image Edit'],
  [/qwen.?image.?2\.1/i, 'Qwen-Image 2.1'],
  [/qwen.?image/i, 'Qwen-Image'],
  [/flux.?3.*klein/i, 'FLUX.3 Klein'],
  [/flux.?2.*klein/i, 'FLUX.2 Klein'],
  [/minimax.?h3/i, 'MiniMax H3'],
  [/minimax.?music.?3/i, 'MiniMax Music 3'],
  [/seedvr2/i, 'SeedVR2'],
  [/relayvsr/i, 'RelayVSR'],
  [/wan.?2(?:\.1)?/i, 'Wan 2.1'],
  [/birefnet/i, 'BiRefNet'],
  [/ltx.?2/i, 'LTX 2'],
  [/hidream/i, 'HiDream'],
  [/z.?image/i, 'Z-Image'],
  [/pocket.?tts/i, 'PocketTTS'],
  [/rvc|voice-model/i, 'RVC'],
]

/**
 * The short public name of one model file.
 * @param file - the file name as the loader holds it.
 * @returns the family name, or the cleaned file name when the family is unknown.
 */
export function modelNameOfFile(file: string): string {
  const name = file.trim()
  for (const [pattern, label] of MODEL_NAMES) {
    if (pattern.test(name)) return typeof label === 'function' ? label(name) : label
  }
  return name
    .replace(/^.*[\\/]/, '')
    .replace(/\.(?:safetensors|ckpt|pth|pt|gguf|bin)$/i, '')
    .replace(/(?:[_-](?:int8|fp8|fp16|bf16|nvfp4|pruned|convrot|scaled|ema|v\d+))+$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim()
}

/**
 * The primary model files a graph loads.
 *
 * A graph with a UNETLoader names its generator there; the segmentation
 * checkpoints an object-swap graph carries are tools, not the model that
 * draws, so CheckpointLoaderSimple is read only when there is no UNETLoader.
 * The background-removal and RVC loaders are the primary model of their
 * graphs, which have no UNETLoader.
 * @param graph - an API-format graph.
 * @returns the model file names, in graph order, without duplicates.
 */
export function modelFilesOfGraph(graph: ComfyGraph): readonly string[] {
  const unets: string[] = []
  const checkpoints: string[] = []
  const specials: string[] = []
  for (const node of Object.values(graph)) {
    const inputs = node.inputs ?? {}
    const unet = inputs['unet_name']
    if (typeof unet === 'string' && unet.trim() !== '') unets.push(unet)
    const ckpt = inputs['ckpt_name']
    if (typeof ckpt === 'string' && ckpt.trim() !== '') checkpoints.push(ckpt)
    const bg = inputs['bg_removal_name']
    if (typeof bg === 'string' && bg.trim() !== '') specials.push(bg)
    const rvc = inputs['model']
    if (/rvcmodel/i.test(node.class_type ?? '') && typeof rvc === 'string' && /\.(?:pth|pt|safetensors)$/i.test(rvc)) specials.push(rvc)
  }
  const files = unets.length > 0 ? unets : checkpoints.length > 0 ? checkpoints : specials
  return [...new Set(files)]
}

/**
 * The model label of one graph: the family names, joined when the graph uses
 * more than one model (an upscale chain, a relight, a clip with its frame).
 * @param graph - an API-format graph.
 * @returns the label, or undefined when the graph names no model.
 */
export function modelLabelOfGraph(graph: ComfyGraph): string | undefined {
  const names: string[] = []
  for (const file of modelFilesOfGraph(graph)) {
    const name = modelNameOfFile(file)
    if (name !== '' && !names.includes(name)) names.push(name)
  }
  if (Object.values(graph).some(node => node.class_type === 'ImagineTextToSpeech')) names.push('Piper')
  return names.length === 0 ? undefined : names.join(' · ')
}

/**
 * The label of a model named only in the configuration (the text-to-speech
 * service), with the same public-name mapping as the graph files.
 * @param model - the configured model id.
 * @returns the label.
 */
export function modelLabelOfName(model: string): string | undefined {
  const trimmed = model.trim()
  return trimmed === '' ? undefined : modelNameOfFile(trimmed)
}
