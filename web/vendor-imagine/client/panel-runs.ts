/**
 * What each card's panel runs: the action, the file it starts from and what
 * the panel says about it. One entry per card, in place of a chain of
 * conditions inside the runner. Pure but for the page's language.
 * @module panel-runs
 */

import type { GalleryItem, ImagineAction } from '../../../shared/imagine-types.ts'
import { relightLookOf, relightNameOf } from '../../../shared/relight-looks.ts'
import type { ComposerState } from './composer-store.ts'
import { slotsOf } from './job-cards.ts'
import { locale, translate } from './locale-store.ts'
import { pickUpscaleStep } from './upscale-choices.ts'
import type { RunOverride } from './run-extras.ts'
import type { WorkflowSpec } from './workflow-specs.ts'

/** One run, as the runner takes it. */
export interface PanelRun {
  readonly action: ImagineAction
  readonly from: GalleryItem
  readonly over: RunOverride
}

/** What a panel holds when its button is pressed. */
interface PanelState {
  /** The file in each slot, by its key. */
  readonly staged: Readonly<Record<string, GalleryItem | undefined>>
  readonly state: ComposerState
  /** The card's title: the line of a run that has no words of its own. */
  readonly title: string
  /** What was typed, trimmed, or nothing at all. */
  readonly line: RunOverride
}

/**
 * The line of the Video card, which says "What happens · optional"
 * (2026-11-16): left empty, the run used to stop on "Type a prompt first" and,
 * with a song staged, the button seemed to do nothing. The card's own line
 * stands in: the prompt writer and the director still read the photo and the
 * track.
 * @param staged - the panel's files.
 * @param prompt - what was typed.
 * @returns the line the run carries.
 */
export function videoLineOf(staged: PanelState['staged'], prompt: string): RunOverride {
  return {
    prompt: prompt.trim() || translate(staged['song'] === undefined ? 'imagine.videoEmptyLine' : 'imagine.videoEmptyLineSong'),
  }
}

/**
 * The cards whose run is not the composer's own. An entry answers undefined
 * while the file it starts from is missing. The panel's title is the line the
 * runs without words carry: without it the project and its first message were
 * named after the action id ("bg").
 */
const PANEL_RUNS: Readonly<Record<string, (panel: PanelState) => PanelRun | undefined>> = {
  bg: ({ staged: { photo }, title }) => photo && { action: 'bg', from: photo, over: { prompt: title } },
  upscale: ({ staged: { source }, state, title }) => {
    if (source === undefined) return undefined
    const upscaleTo = pickUpscaleStep(source, state.panelUpscaleTo, true)?.short
    return { action: 'upscale', from: source, over: { prompt: title, ...upscaleTo === undefined ? {} : { upscaleTo } } }
  },
  voice: ({ staged: { track } }) => track && { action: 'voice', from: track, over: { prompt: translate('imagine.changeVoice') } },
  coverSong: ({ staged: { track }, line }) => track && { action: 'coverSong', from: track, over: line },
  /*
   * "Recreate video" queues the frame SCAN, not the recreation (2026-10-25):
   * the studio draws the candidate opening frames and the choice is the
   * user's. Picking one starts the second half (`chooseFrame`).
   */
  recreate: ({ staged: { plate }, line }) => plate && { action: 'scanFrame', from: plate, over: line },
  /*
   * "Object swap": the clip and, for the `change` mode, the photo of the
   * object to put in. The other three modes have no photo; the sentence
   * describes them.
   */
  objectSwap: ({ staged: { clip, reference }, state: { objectMode, placement }, line }) => clip && {
    action: 'objectSwap',
    from: clip,
    over: { ...line, reference, objectMode, ...objectMode === 'add' ? { placement } : {} },
  },
  // "Character swap": the clip and the photo of who plays the part.
  swapPerson: ({ staged: { clip, reference }, line, title }) => clip && {
    action: 'swapPerson', from: clip, over: { prompt: line.prompt ?? title, reference },
  },
  /*
   * "Light the photo": the look IS the prompt, and the server writes it. The
   * line here is the sentence the user reads on the board: the action's title
   * and the chosen light, in the page's language.
   */
  relight: ({ staged: { photo }, state: { light }, title }) => {
    if (photo === undefined) return undefined
    const look = relightLookOf(light)
    return {
      action: 'relight',
      from: photo,
      over: { light, prompt: look === undefined ? title : `${title} · ${relightNameOf(look, locale())}` },
    }
  },
  // Two photos: the person and the reference, in a single image.
  compose: ({ staged: { photo, reference }, line }) => photo && reference && {
    action: 'compose', from: photo, over: { ...line, reference },
  },
  // The front of the object, and its other sides when there are any.
  model3d: ({ staged: { photo, left, back, right }, title }) => photo && {
    action: 'model3d',
    from: photo,
    over: {
      prompt: title,
      views: {
        ...left === undefined ? {} : { left: left.name },
        ...back === undefined ? {} : { back: back.name },
        ...right === undefined ? {} : { right: right.name },
      },
    },
  },
  // Two photos: one clip from the first to the second, not one clip each.
  video: ({ staged, state }) => (staged['start']?.kind === 'image' && staged['end'] !== undefined
    ? { action: 'video', from: staged['start'], over: { lastSource: staged['end'].name, ...videoLineOf(staged, state.prompt) } }
    : undefined),
}

/**
 * The run a panel's button starts.
 * @param spec - the card.
 * @param state - the composer, which holds the panel's fields.
 * @returns the run, or undefined when it is the composer's own.
 */
export function panelRunOf(spec: WorkflowSpec, state: ComposerState): PanelRun | undefined {
  const prompt = state.prompt.trim()
  return PANEL_RUNS[spec.id]?.({
    staged: slotsOf(spec, state.sources, state.slotFiles),
    state,
    title: translate(spec.titleKey),
    line: prompt === '' ? {} : { prompt },
  })
}
