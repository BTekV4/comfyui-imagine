/**
 * What each action sends to the host beside its prompt and its source: the
 * canvas, the length, the second file, the recipe's own switches. Pure, so
 * the table can be tested without a page; `use-runner` adds what every run
 * carries whatever its action.
 * @module run-extras
 */

import type { ModelViews } from '../../../shared/model-views.ts'
import type { ImagineAspect, ImagineResolution } from '../../../shared/imagine-media.ts'
import type { ImagineProject } from '../../../shared/imagine-projects.ts'
import type {
  GalleryItem, ImagineAction, ImagineObjectMode, ImaginePlacement, ImagineQuality, ImagineRegion, ImagineSpeed,
} from '../../../shared/imagine-types.ts'
import type { ComposerState } from './composer-store.ts'
import type { startImagineJob } from './gallery-api.ts'
import {
  canvasMegapixelsFor, clampSeconds, clampStorySeconds, editSizeFor, megapixelsFor, sizeFor, swapResolutionOf, videoAspectLabel,
} from './imagine-settings.ts'

/**
 * What a run takes instead of the composer's state.
 *
 * Inside a project the composer holds nothing but the text, so the written
 * line is what carries the ratio, the step and the duration. They arrive here
 * because the reading and the run happen in the same event, and from controls
 * far from the composer (a tile, a dialog, a scan's picker).
 */
export interface RunOverride {
  /** `custom` only: which uploaded workflow to run. */
  customWorkflowId?: string
  /** `custom` only: the card's own controls, keyed `<node>.<field>`. */
  customFields?: Readonly<Record<string, unknown>>
  /** `custom` only: the card's file slots, keyed by node id (gallery names). */
  customFiles?: Readonly<Record<string, string>>
  /** Upscale only: the short side the user picked in the upscale menu. */
  upscaleTo?: number
  /** The «Quality» pill's photo half, when the written line chose it. */
  quality?: ImagineQuality
  /** The same pill's clip half (the slower, higher-quality recipe). */
  speed?: ImagineSpeed
  /** Remix only: the zone "Precise edit" marked on the photo. */
  region?: ImagineRegion
  /**
   * Remix only: the thing the zone was grounded on, when the reading found it.
   *
   * Set only with `grounded`: the server cuts the object's own outline with
   * SAM 3 instead of regenerating the whole rectangle.
   */
  target?: string
  /** Video only: the photo the clip arrives at. */
  lastSource?: string
  /** The second photo (object swap, composition), when the caller named one rather than staging it. */
  reference?: GalleryItem
  /**
   * The canvas area the run was queued with.
   *
   * The picker of "Recreate video" sends the recreation with the canvas its
   * scan recorded, not with what the composer has been set to since: the click
   * on a frame comes minutes later, from another part of the page.
   */
  megapixels?: number
  /** A recreation only: keep the reference clip's own soundtrack. */
  keepAudio?: boolean
  /** A character swap only: false turns lip-sync off. */
  lipSync?: boolean
  /** `objectSwap` only: which of the four recipes runs. */
  objectMode?: ImagineObjectMode
  /** `objectSwap` → `add`: the box the new object goes into. */
  placement?: ImaginePlacement
  /** `model3d` only: the object's other sides, by gallery name. */
  views?: ModelViews
  /** `relight` only: the light look to paint, by slug. */
  light?: string
  /**
   * A recreation only: the opening frame the scan drew and the user clicked.
   *
   * Handed back so the run draws nothing and renders from that picture — the
   * request carries `frame`, which the host already honours on a retry.
   */
  frame?: GalleryItem
  /** Remix only: a zone painted with the brush, as a PNG data URL. */
  mask?: string
  prompt?: string
  /** The voice a `voice` run sings its source with, and its pitch shift. */
  voice?: string
  pitch?: number
  aspect?: ImagineAspect
  resolution?: ImagineResolution
  seconds?: number
  count?: number
  lyrics?: string
  source?: GalleryItem
  /**
   * One photo per shot: a long video cut together rather than grown from one
   * still. `source` is the single take's opening frame; these are a montage's
   * pictures, in the order they play.
   */
  sources?: readonly string[]
  song?: GalleryItem
  /** The user's line is already in the column, so the run must not repeat it. */
  quiet?: boolean
  /** The line the column shows for the run, when it is not the prompt itself. */
  line?: string
  /** The title of the project the run opens, when it is not made from the prompt. */
  title?: string
  /**
   * The project as the caller has it, messages and all.
   *
   * `current` is the render's copy, and the written lane has already added two
   * lines to the project since that render: reading it here and saving it
   * again wrote those lines back out of existence.
   */
  project?: ImagineProject
  /**
   * The run comes from a written line rather than from a control.
   *
   * A refusal from the lane has to reach the column: the composer's note sits
   * under the conversation, and a note there is what the user does not see
   * while waiting for a run that never started.
   */
  lane?: boolean
}

/**
 * The extras a run sends, as `startImagineJob` declares them (the recipe's
 * speed and quality and the recreation's chosen frame included).
 */
export type JobExtras = NonNullable<Parameters<typeof startImagineJob>[3]>

/** What a run is made of, read from the override first and the composer second. */
export interface RunChoices {
  /** The composer as it was when the run was asked for. */
  readonly state: ComposerState
  readonly over: RunOverride | undefined
  /** The ratio, already one the run's surface accepts. */
  readonly aspect: ImagineAspect
  /** The step, already clamped to the action's ladder. */
  readonly resolution: ImagineResolution
  readonly seconds: number
  readonly lyrics: string
  /** The track a long video is cut to. */
  readonly song: GalleryItem | undefined
  /** The second photo of a swap, a composition or an edit. */
  readonly reference: GalleryItem | undefined
}

/**
 * The extras of one run.
 * @param action - what is run.
 * @param choices - what the run was asked with.
 * @returns the fields the action's graph reads, and no other.
 */
export function extrasFor(action: ImagineAction, choices: RunChoices): JobExtras {
  const { state, over, aspect, resolution, seconds, lyrics, song, reference } = choices
  switch (action) {
    case 'story':
      return {
        aspectRatio: videoAspectLabel(aspect),
        megapixels: megapixelsFor(resolution),
        // The opening frame is a still, and it is generated at the ratio the
        // whole video is rendered in.
        size: sizeFor(aspect, resolution),
        // A video with a song on it lasts as long as the song, so the length
        // the composer is showing is not sent at all.
        ...song === undefined ? { seconds: clampStorySeconds(seconds) } : { song: song.name },
        /*
         * The photos a videoclip cuts between. Without them a story grows one
         * still through the whole video, and a project holding eight pictures
         * gets a video made from one.
         */
        ...over?.sources === undefined || over.sources.length < 2 ? {} : { sources: over.sources },
        /*
         * Lyrics with no track go to the clips themselves: the video model
         * writes its own audio and sings the words it is given. With a song
         * they are already in that file, and a second voice over it is not
         * the ask.
         */
        ...song === undefined && lyrics.trim().length > 0 ? { lyrics: lyrics.trim() } : {},
      }
    case 'video':
    case 'loop':
    case 'extend':
      return {
        aspectRatio: videoAspectLabel(aspect),
        // The step decides the ladder, so a length the composer is no longer
        // showing is never the one sent. A background has a ladder of its
        // own: it reaches the minute, and past ten seconds the studio renders
        // the segments and joins them.
        seconds: clampSeconds(action === 'loop' ? 'loop' : 'video', resolution, seconds),
        megapixels: megapixelsFor(resolution),
      }
    case 'music':
      return {
        // A length only when the sentence said one: otherwise the writer
        // that structures the words decides how long they take to sing.
        ...over?.seconds === undefined ? {} : { seconds: over.seconds },
        // Left out when nobody wrote any: the studio writes them, and an empty
        // string would ask for an instrumental.
        ...lyrics.trim().length === 0 ? {} : { lyrics: lyrics.trim() },
      }
    // The song decides the length; no words is an instrumental cover.
    case 'coverSong':
      return {
        ...over?.seconds === undefined ? {} : { seconds: over.seconds },
        ...lyrics.trim().length === 0 ? {} : { lyrics: lyrics.trim() },
      }
    // A voice change carries no size, no length and no prompt: the track
    // it is given decides all three.
    case 'voice':
      return { voice: over?.voice, pitch: over?.pitch }
    /*
     * "Object swap": the clip decides the canvas (the composer's step is
     * the area), and the mode is the one chosen
     * in the panel. The photo travels only for `change`.
     */
    case 'objectSwap':
      return {
        swapResolution: swapResolutionOf(over?.resolution ?? state.resolution),
        objectMode: over?.objectMode ?? state.objectMode,
        ...(over?.objectMode ?? state.objectMode) !== 'add'
          ? {}
          : { placement: over?.placement ?? state.placement },
        ...reference === undefined ? {} : { reference: reference.name },
      }
    // The photo sizes the model; only its other sides travel.
    case 'model3d':
      return over?.views === undefined ? {} : { views: over.views }
    // The light decides the prompt: the look's id is sent, not a sentence.
    case 'relight':
      return { light: over?.light ?? state.light }
    // The clip decides the frame's ratio; the two controls that matter for
    // the recreation travel now and come back with the click.
    case 'scanFrame':
      return { candidates: state.frameCandidates, megapixels: canvasMegapixelsFor(resolution) }
    /*
     * "Regenerate detail" has no controls: the clip decides the size
     * (1.5× its sides), the length is its own, and the prompt is optional.
     * Sending the composer's `size` here would override it with an
     * unrelated canvas.
     */
    case 'regenerate':
      return {}
    // «Character swap»: the graph sizes, cuts and describes by itself; only the photo travels.
    case 'swapPerson':
      return {
        // The swaps' own ladder reaches 1080p, past the clips' 720p.
        swapResolution: swapResolutionOf(over?.resolution ?? state.resolution),
        ...reference === undefined ? {} : { reference: reference.name },
        ...(over?.lipSync ?? state.lipSync) ? {} : { lipSync: false },
      }
    // A recreation takes its canvas and its length from the clip; the one
    // thing the composer decides is where the soundtrack comes from.
    case 'recreate':
      return {
        ...(over?.keepAudio ?? state.keepAudio) ? { keepAudio: true } : {},
        // The chosen frame, when the click on a candidate is what started
        // this run: the host then skips its own drawing.
        ...over?.frame === undefined ? {} : { frame: over.frame.name },
        ...over?.megapixels === undefined ? {} : { megapixels: over.megapixels },
      }
    default: {
      if (action === 'compose') return reference === undefined ? {} : { reference: reference.name }
      /*
       * An edit keeps the photo's own shape unless the line named a
       * ratio: the graph measures the photo it is given, and a canvas
       * sent anyway is what made a 4:5 photo come back cropped. A run
       * from a control (a tile, the panel) still sends the composer's
       * canvas, which is the choice the user made there.
       */
      const namedCanvas = over?.lane !== true || over?.aspect !== undefined
      const size = editSizeFor(namedCanvas, aspect, resolution)
      return {
        ...size === undefined ? {} : { size },
        ...action === 'remix' && reference !== undefined ? { reference: reference.name } : {},
      }
    }
  }
}
