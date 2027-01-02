/**
 * The home's grid: which type each card belongs to, and the order the cards
 * come in.
 *
 * The cards are separated by what they make (2027-01-01): Images, Video,
 * Audio, 3D, and the user's own workflows last. Under «All» each type is a
 * section with its title; a chip keeps one of them. The earlier chips (Photo,
 * People, Product, Graphics) cut the pictures by subject and mixed clips in.
 *
 * Pure: no DOM but the two guarded `localStorage` calls at the bottom.
 * @module home-groups
 */

import { TEMPLATES, type Template } from '../../../shared/imagine-templates.ts'
import { JOB_CARDS, type JobCardId } from './job-cards.ts'
import type { ComfyLocaleKey } from './locales.ts'

/** The types, in the order the chips and the sections show them; `all` is not one. */
export const HOME_GROUPS = ['image', 'video', 'audio', 'threeD', 'custom'] as const

/** One type of workflow. */
export type HomeGroupId = (typeof HOME_GROUPS)[number]

/** What a chip filters by: one group, or everything. */
export type HomeFilter = HomeGroupId | 'all'

/** The words of each chip. */
export const FILTER_LABEL: Readonly<Record<HomeFilter, ComfyLocaleKey>> = {
  all: 'imagine.home.group.all',
  image: 'imagine.home.group.image',
  video: 'imagine.home.group.video',
  audio: 'imagine.home.group.audio',
  threeD: 'imagine.home.group.threeD',
  custom: 'imagine.home.group.custom',
}

/** A model's id, as the catalog spells it. */
export type TemplateId = (typeof TEMPLATES)[number]['id']

/** The type of each workflow card: what it is used to make. */
export const FLOW_GROUP: Readonly<Record<JobCardId, HomeGroupId>> = {
  generate: 'image',
  remix: 'image',
  style: 'image',
  video: 'video',
  objectSwap: 'video',
  swapPerson: 'video',
  relight: 'image',
  recreate: 'video',
  regenerate: 'video',
  compose: 'image',
  model3d: 'threeD',
  loop: 'video',
  bg: 'image',
  // A still comes out, but it is a clip one works on.
  frames: 'video',
  // It takes clips too; a photo is what it is opened for.
  upscale: 'image',
  music: 'audio',
  coverSong: 'audio',
  voice: 'audio',
  tts: 'audio',
  clip: 'video',
}

/** The type of a ready-made model: a clip when one of its runs renders one. */
export function modelGroup(template: Template): HomeGroupId {
  return template.runs.some(step => 'action' in step && (step.action === 'video' || step.action === 'loop')) ? 'video' : 'image'
}

/** An uploaded workflow, as much of it as its place in the grid needs. */
export interface CustomCardRef {
  readonly id: string
}

/** One card of the grid, whichever kind it is. */
export type HomeEntry =
  | { readonly kind: 'flow'; readonly id: JobCardId; readonly group: HomeGroupId }
  | { readonly kind: 'model'; readonly id: TemplateId; readonly group: HomeGroupId }
  | { readonly kind: 'custom'; readonly id: string; readonly group: HomeGroupId }

/**
 * The order of «All»: one type after the other, each with the studio's own
 * cards before the ready-made models, both in catalog order; the user's
 * workflows are the last type, in the order the host lists them.
 * @param custom - the user's uploaded workflows.
 * @returns every card of the grid.
 */
export function homeOrder(custom: readonly CustomCardRef[] = []): HomeEntry[] {
  const entries: HomeEntry[] = [
    ...JOB_CARDS.map((card): HomeEntry => ({ kind: 'flow', id: card.id, group: FLOW_GROUP[card.id] })),
    ...TEMPLATES.map((template): HomeEntry => ({ kind: 'model', id: template.id, group: modelGroup(template) })),
    ...custom.map((workflow): HomeEntry => ({ kind: 'custom', id: workflow.id, group: 'custom' })),
  ]
  return HOME_GROUPS.flatMap(group => entries.filter(entry => entry.group === group))
}

/** One type of the grid with its cards. */
export interface HomeSection {
  readonly group: HomeGroupId
  readonly entries: readonly HomeEntry[]
}

/**
 * The sections a chip shows.
 *
 * «All» leaves out a type with no cards, except the user's own: its section
 * is where a workflow is added. A chip always shows its type, even empty, so
 * the page can say there is nothing there yet.
 * @param entries - the whole grid ({@link homeOrder}).
 * @param filter - the chip.
 * @returns the sections, in the order of the chips.
 */
export function homeSections(entries: readonly HomeEntry[], filter: HomeFilter): HomeSection[] {
  return HOME_GROUPS
    .map(group => ({ group, entries: entries.filter(entry => entry.group === group) }))
    .filter(section => filter === 'all' ? section.entries.length > 0 || section.group === 'custom' : section.group === filter)
}

/** Whether a stored value is a chip. */
export function isHomeFilter(value: unknown): value is HomeFilter {
  return value === 'all' || HOME_GROUPS.includes(value as HomeGroupId)
}

const FILTER_KEY = 'imagine.homeFilter.v1'

/** The chip this viewer picked last; All when none, or when storage is closed. */
export function storedHomeFilter(): HomeFilter {
  try {
    const raw = localStorage.getItem(FILTER_KEY)
    return isHomeFilter(raw) ? raw : 'all'
  } catch {
    return 'all'
  }
}

/** Remember the chip for this viewer; a closed storage just forgets it. */
export function storeHomeFilter(filter: HomeFilter): void {
  try { localStorage.setItem(FILTER_KEY, filter) } catch { /* private mode */ }
}
