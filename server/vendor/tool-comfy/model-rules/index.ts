/**
 * The written rules for each model family the studio runs: one guide per
 * family, which family a graph draws with, and the notes a studio may file in
 * its own data folder.
 *
 * The guides are data, not code. The built-in text is generic and safe to
 * ship; what one installation learned on its own pictures (its characters,
 * its fixed blocks) stays in `<data>/comfy/model-rules/<slug>.md` and is
 * appended to the built-in text when it exists. A prompt-writing pass reads
 * the guide of the model it writes for, and the agent reads the guides of the
 * graphs it can run.
 * @module tool-comfy/model-rules
 */

import { readFile } from 'node:fs/promises'
import type { ComfyGraph } from '../../comfyui/index.ts'
import { dataPath } from '../../home-paths/index.ts'
import { modelFilesOfGraph } from '../model-label.ts'
import { KREA_2_RULES } from './krea-2.ts'
import { MINIMAX_H3_RULES } from './minimax-h3.ts'
import { MINIMAX_MUSIC_3_RULES } from './minimax-music-3.ts'
import { QWEN_IMAGE_RULES } from './qwen-image.ts'
import { FLUX_3_KLEIN_RULES } from './flux-3-klein.ts'
import { SEEDVR2_RULES } from './seedvr2.ts'
import { RELAYVSR_RULES } from './relayvsr.ts'
import { BIREFNET_RULES } from './birefnet.ts'
import { RVC_RULES } from './rvc.ts'
import { PIXAL3D_RULES } from './pixal3d.ts'
import { PIPER_RULES } from './piper-tts.ts'

/** One family's guide in the form a caller passes around. */
export interface ModelRuleSet {
  /** The family's key, like `krea-2`. */
  readonly family: string
  /** The public name a person reads, like `Krea 2`. */
  readonly label: string
  /** The base name of the file that carries the installation's own notes. */
  readonly slug: string
  /** The guide's text, built-in plus the local notes when any were filed. */
  readonly text: string
}

/** The built-in guide of one family. */
interface BuiltInRuleSet extends ModelRuleSet {}

/** Which family a model file names, by what its file name contains. */
const FAMILY_FILES: readonly (readonly [string, RegExp])[] = [
  ['krea-2', /krea.?2/i],
  ['minimax-h3', /minimax.?h3|fast\w*h3/i],
  ['minimax-music-3', /minimax.?music.?3/i],
  ['qwen-image', /qwen.?image/i],
  ['flux-3-klein', /flux.?3.*klein/i],
  ['seedvr2', /seedvr2/i],
  ['relayvsr', /relayvsr/i],
  ['birefnet', /birefnet/i],
  ['rvc', /rvc|voice-model/i],
  ['pixal3d', /pixal3d/i],
]

const BUILT_IN: readonly BuiltInRuleSet[] = [
  { family: 'krea-2', label: 'Krea 2', slug: 'krea-2', text: KREA_2_RULES },
  { family: 'minimax-h3', label: 'MiniMax H3', slug: 'minimax-h3', text: MINIMAX_H3_RULES },
  { family: 'minimax-music-3', label: 'MiniMax Music 3', slug: 'minimax-music-3', text: MINIMAX_MUSIC_3_RULES },
  { family: 'qwen-image', label: 'Qwen-Image 2.1', slug: 'qwen-image', text: QWEN_IMAGE_RULES },
  { family: 'flux-3-klein', label: 'FLUX.3 Klein', slug: 'flux-3-klein', text: FLUX_3_KLEIN_RULES },
  { family: 'seedvr2', label: 'SeedVR2', slug: 'seedvr2', text: SEEDVR2_RULES },
  { family: 'relayvsr', label: 'RelayVSR', slug: 'relayvsr', text: RELAYVSR_RULES },
  { family: 'birefnet', label: 'BiRefNet', slug: 'birefnet', text: BIREFNET_RULES },
  { family: 'rvc', label: 'RVC', slug: 'rvc', text: RVC_RULES },
  { family: 'pixal3d', label: 'Pixal3D', slug: 'pixal3d', text: PIXAL3D_RULES },
  { family: 'piper-tts', label: 'Piper', slug: 'piper-tts', text: PIPER_RULES },
]

/**
 * The model family a graph draws with, read off the model files its loaders
 * name. A graph whose text-to-speech node is Imagine's is the speech family,
 * which has no model file.
 * @param graph - an API-format graph.
 * @returns the family key, or undefined when no family matches.
 */
export function familyOfGraph(graph: ComfyGraph): string | undefined {
  for (const file of modelFilesOfGraph(graph)) {
    const found = FAMILY_FILES.find(([, pattern]) => pattern.test(file))
    if (found !== undefined) return found[0]
  }
  if (Object.values(graph).some(node => node.class_type === 'ImagineTextToSpeech')) return 'piper-tts'
  return undefined
}

/**
 * The built-in guide of one family.
 * @param family - the family key.
 * @returns the guide, or undefined for an unknown family.
 */
export function builtInRulesOf(family: string): BuiltInRuleSet | undefined {
  return BUILT_IN.find(entry => entry.family === family)
}

/**
 * Where a studio's own notes for one family live.
 * @param family - the family key.
 * @returns the file's path, or undefined for an unknown family.
 */
export function localRulesPath(family: string): string | undefined {
  const entry = builtInRulesOf(family)
  return entry === undefined ? undefined : dataPath('comfy', 'model-rules', `${entry.slug}.md`)
}

/**
 * What the studio filed for one family in its data folder, when anything was.
 * @param family - the family key.
 * @returns the notes' text, or undefined when the file is absent or empty.
 */
export async function localRulesOf(family: string): Promise<string | undefined> {
  const path = localRulesPath(family)
  if (path === undefined) return undefined
  try {
    const text = (await readFile(path, 'utf8')).trim()
    return text.length === 0 ? undefined : text
  } catch {
    return undefined
  }
}

/**
 * The guide of one family: the built-in text plus the studio's own notes,
 * when it filed any. Never throws.
 * @param family - the family key.
 * @returns the guide, or undefined for an unknown family.
 */
export async function modelRulesOf(family: string | undefined): Promise<ModelRuleSet | undefined> {
  if (family === undefined) return undefined
  const entry = builtInRulesOf(family)
  if (entry === undefined) return undefined
  const local = await localRulesOf(family)
  const text = local === undefined
    ? entry.text
    : `${entry.text}\n\nSTUDIO NOTES FOR THIS INSTALLATION (learned on this studio's own pictures; follow them too):\n${local}`
  return { ...entry, text }
}

/**
 * The guide of the model a graph draws with.
 * @param graph - the run's graph, when known.
 * @returns the guide, or undefined when the graph names no known family.
 */
export async function modelRulesForGraph(graph: ComfyGraph | undefined): Promise<ModelRuleSet | undefined> {
  return graph === undefined ? undefined : await modelRulesOf(familyOfGraph(graph))
}

/**
 * The guide of one family as a section ready to append to an instruction.
 * Empty when the family has no guide.
 * @param family - the family key.
 * @param heading - the section title.
 * @returns the section, with the blank lines before it, or an empty string.
 */
export async function modelRulesSection(family: string | undefined, heading = 'MODEL RULES'): Promise<string> {
  const rules = await modelRulesOf(family)
  if (rules === undefined) return ''
  return `\n\n${heading} — ${rules.label} (written for this model; follow them when you write the prompt):\n${rules.text}`
}
