/**
 * Pure size and length math for a run: the pixel size of a still, the video
 * node's aspect label and megapixel budget, the swap's canvas area, and the
 * duration ladders.
 *
 * Shared by the page (`web/vendor-imagine/client/imagine-settings.ts`
 * re-exports all of it) and the MCP server, which until 2026-11-07 imported
 * it from the UI layer. No DOM, no I/O.
 * @module shared/imagine-sizing
 */

import {
  MAX_STORY_SECONDS, MIN_SHOT_SECONDS, VIDEO_ASPECT_LABELS, aspectFor,
  type ImagineAspect, type ImagineResolution,
} from './imagine-media.ts'

/** Video ladder — MiniMax I2V in this deployment tops out at 720p. */
export const VIDEO_RESOLUTIONS = ['480p', '720p'] as const

/**
 * The swaps (character and object) run Openjutsu's plan, which renders 6 s
 * clips at 480p, 736p or 1080p and chains them: they get the third step.
 */
export const SWAP_RESOLUTIONS = ['480p', '720p', '1080p'] as const

/** One step of the swaps' ladder. */
export type SwapResolution = typeof SWAP_RESOLUTIONS[number]

/**
 * The swaps' step for whatever the composer shows: its own value when the
 * ladder has it, 1080p past it, 720p otherwise. The request carries this
 * label; until 2026-11-15 it carried megapixels the server decoded back with
 * thresholds, which only agreed with this side by convention.
 * @param resolution - the composer's step.
 * @returns the swap step to send.
 */
export function swapResolutionOf(resolution: ImagineResolution): SwapResolution {
  return resolution === '480p' ? '480p' : resolution === '1080p' || resolution === '1440p' ? '1080p' : '720p'
}

/**
 * The label the Openjutsu plan takes for each swap step, or undefined to keep
 * the graph's own 736p (the plan has no 720p).
 */
export const SWAP_PLAN_RESOLUTION: Readonly<Record<SwapResolution, string | undefined>> = {
  '480p': '480p',
  '720p': undefined,
  '1080p': '1080p',
}

/** Video lengths the PrimitiveFloat node accepts (workflow converts to frames). */
const VIDEO_SECONDS = [5, 10] as const

/**
 * The longer rung only 480p offers. Length costs frames and frames cost VRAM,
 * so the 15s clip fits on this 16 GB card at the smaller budget and not at
 * 720p; the ladder is picked from the step rather than offered everywhere and
 * refused by the sampler.
 */
const VIDEO_SECONDS_480P = [5, 10, 15] as const

/**
 * Lengths no single clip can reach, which the composer builds as a chain.
 *
 * The sampler renders a handful of seconds at a time; past that the studio
 * plans a shot per clip and continues each into the next, so these rungs are
 * on the same button as the short ones — a minute of video is a duration to
 * the user, not a different feature.
 */
const STORY_SECONDS = [20, 30, 45, 60] as const

/**
 * Lengths an animated background can ask for.
 *
 * The sampler renders ten seconds at a time, so anything past that is a chain
 * of segments the studio renders and joins into one file. The ladder reaches
 * the whole minute anyway: a background is played in a loop, and what matters
 * is the length the player needs, not the length of one render.
 */
export const LOOP_SECONDS = [5, 10, 15, 20, 30, 45, 60] as const

/** The short side of a still, per ladder step. */
const SHORT: Readonly<Record<ImagineResolution, number>> = {
  '480p': 480,
  '720p': 720,
  '1080p': 1080,
  '1440p': 1440,
}

/**
 * Flat megapixel budget per video ladder step.
 *
 * 720p is 0.9 since 2026-09-21, the user's choice (it was 1.0, 768x1376 at
 * 9:16, which peaked at 15.1 GB for a 10 s clip on this 16 GB card even with
 * the H3 workflows chunking the feedforward and the attention heads).
 */
export const VIDEO_MEGAPIXELS: Readonly<Record<ImagineResolution, number>> = {
  '480p': 0.4,
  '720p': 0.9,
  '1080p': 0.9,
  '1440p': 0.9,
}

/**
 * Keep a resolution that the current mode can send.
 * @param mode - image, video, or a mode that sends no size at all.
 * @param resolution - the last picked ladder step.
 * @returns a valid step for that mode.
 */
export function clampResolution(
  mode: string,
  resolution: ImagineResolution,
): ImagineResolution {
  if ((mode === 'video' || mode === 'loop' || mode === 'music') && (resolution === '1080p' || resolution === '1440p')) return '720p'
  return resolution
}

/**
 * Pixel size for a still at this aspect and ladder step.
 * @param aspect - composer aspect.
 * @param resolution - 480p / 720p / 1080p.
 * @returns WxH for EmptyLatentImage.
 */
export function sizeFor(aspect: ImagineAspect, resolution: ImagineResolution): string {
  const short = SHORT[resolution]
  const [w, h] = aspect.split(':').map(Number)
  if (w === undefined || h === undefined || w <= 0 || h <= 0) return `${short}x${short}`
  if (w === h) return `${short}x${short}`
  /*
   * The 5:2 "Banner" at 1440p would ask for 3600x1440 (5.2 MP): the long side
   * stops at 2560, the canvas Krea 2 holds on this card (2026-11-03; the size
   * of the other ratios does not change).
   */
  const wanted = Math.floor(short * Math.max(w, h) / Math.min(w, h) / 8) * 8
  const long = Math.min(wanted, 2560)
  if (w < h) return `${short}x${long}`
  return `${long}x${short}`
}

/**
 * The canvas one still edit sends to its graph.
 *
 * The Krea 2 edit graphs measure the photo they are given (`ImageScaleToTotalPixels`
 * into `GetImageSize`, into the latent), so a canvas the page sends anyway is
 * read as a request to change the photo's shape: a 4:5 photo edited from the
 * written lane came back on a studio ratio, and the composition was cropped.
 * An edit therefore sends a canvas only when the line really named a ratio
 * ("falla quadrata", "in 16:9"); otherwise the source's own shape holds.
 * @param named - whether the sentence named a ratio.
 * @param aspect - the ratio the run would use, when one was named.
 * @param resolution - the ladder step of the run.
 * @returns the size for the graph, or undefined to keep the source's shape.
 */
export function editSizeFor(
  named: boolean,
  aspect: ImagineAspect,
  resolution: ImagineResolution,
): string | undefined {
  return named ? sizeFor(aspect, resolution) : undefined
}

/**
 * The pixel grid the H3 graphs take an explicit frame on.
 *
 * `MiniMaxH3ChainPlanModern` (the chain's Production Plan) and the other H3
 * nodes that carry `width`/`height` refuse a side that is not a multiple of
 * 32: the composer's ladder names 720x1280 at 9:16 720p, and 720 is not on
 * that grid, so the plan node failed the whole run before drawing a frame.
 */
export const H3_FRAME_MULTIPLE = 32

/**
 * A frame the H3 graphs accept: both sides positive multiples of 32, the
 * chosen shape kept.
 *
 * The short side moves to the nearest step and the long side follows the
 * shape: the composer's 720p frame at 9:16 (720x1280) becomes 736x1312, on the
 * grid the node accepts. A side already on the grid is left alone, so a size a
 * graph or a caller already got right does not move.
 * @param width - the frame's width in pixels.
 * @param height - the frame's height in pixels.
 * @returns the frame on the grid, or undefined when it is not a positive frame.
 */
export function h3Frame(width: number, height: number): { width: number; height: number } | undefined {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) return undefined
  const step = H3_FRAME_MULTIPLE
  const portrait = width <= height
  const short = Math.min(width, height)
  const long = Math.max(width, height)
  const snappedShort = Math.max(step, Math.round(short / step) * step)
  const snappedLong = Math.max(step, Math.round((snappedShort * long / short) / step) * step)
  return portrait
    ? { width: snappedShort, height: snappedLong }
    : { width: snappedLong, height: snappedShort }
}

/**
 * The frame a `ResolutionSelector` gives for one ratio and one budget.
 *
 * Measured on the node (2026-11-18): the budget is read as MEBIpixels (1024 ×
 * 1024) and EACH side is rounded to the nearest multiple on its own, so 0.9 MP
 * at 9:16 is 736x1280 — not the 736x1312 {@link h3Frame} gives by letting the
 * long side follow the short one's snap. The multiple is the H3 grid, which is
 * also the `multiple` the bundled video graphs pin on the node.
 *
 * The chained graphs plan their own scenes and take `width`/`height` as plain
 * numbers instead of a selector's label and budget, so this is the arithmetic
 * the host has to run itself to give a chain the frame the single clip it
 * follows renders on.
 * @param width - the ratio's width (any unit: a ratio or pixels).
 * @param height - the ratio's height.
 * @param megapixels - the budget, in units of 1024x1024 pixels.
 * @param multiple - the node's own grid, in pixels (32 on the video graphs).
 * @returns the frame in pixels.
 */
export function frameForRatio(
  width: number, height: number, megapixels: number, multiple = H3_FRAME_MULTIPLE,
): { width: number; height: number } {
  const scale = Math.sqrt(megapixels * 1024 * 1024 / (width * height))
  const side = (value: number): number =>
    Math.max(multiple, Math.round((value * scale) / multiple) * multiple)
  return { width: side(width), height: side(height) }
}

/**
 * The `ResolutionSelector` budget for a still canvas, in the node's own units.
 *
 * The node reads `megapixels` as MEBIpixels (1024 x 1024) and rounds each side
 * to its `multiple`, so a decimal area overshoots: a 9:16 1440p still asked as
 * 3.69 came out 1472x2624. The area in mebipixels, to three decimals, makes the
 * stamp land exactly on the frame asked for: 1440x2560 with 3.516 and multiple
 * 8 gives 1440x2560, the arithmetic of the 1472x2624 still from 2026-12-23.
 * @param width - the canvas width in pixels.
 * @param height - the canvas height in pixels.
 * @returns the budget for the node's `megapixels` input.
 */
export function selectorMegapixels(width: number, height: number): number {
  if (!(width > 0) || !(height > 0) || !Number.isFinite(width) || !Number.isFinite(height)) return 0
  return Math.round(width * height / (1024 * 1024) * 1000) / 1000
}

/**
 * The frame a `ResolutionSelector` gives for a label and a budget.
 *
 * The label is the node's own value (`"9:16 (Portrait Widescreen)"`), which is
 * what a video run carries as `aspectRatio`: only its first `a:b` is read.
 * @param label - an aspect such as `16:9`, or a node label that starts with one.
 * @param megapixels - the budget, in units of 1024x1024 pixels.
 * @param multiple - the node's own grid, in pixels (32 on the video graphs).
 * @returns the frame in pixels, or undefined when the label names no ratio.
 */
export function selectorFrame(
  label: string, megapixels: number, multiple = H3_FRAME_MULTIPLE,
): { width: number; height: number } | undefined {
  const match = /^\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\b/.exec(label)
  if (match === null) return undefined
  const width = Number(match[1])
  const height = Number(match[2])
  if (!(width > 0) || !(height > 0) || !Number.isFinite(megapixels) || megapixels <= 0) return undefined
  return frameForRatio(width, height, megapixels, multiple)
}

/**
 * MiniMax ResolutionSelector label for this aspect.
 * @param aspect - composer aspect.
 * @returns the workflow enum string.
 */
export function videoAspectLabel(aspect: ImagineAspect): string {
  /*
   * A ratio picked for the photos may not exist on the video node (`5:2` has
   * no label): the closest one the graph accepts is sent, not `undefined`,
   * which would fail the graph's validation.
   */
  const supported = aspectFor(aspect, 'video', 'standard')
  return VIDEO_ASPECT_LABELS[supported] ?? VIDEO_ASPECT_LABELS['9:16'] ?? '9:16 (Portrait Widescreen)'
}

/**
 * Megapixels for the video ResolutionSelector.
 *
 * A flat budget per ladder step rather than one derived from the nominal
 * WxH: ResolutionSelector reads megapixels as mebipixels and rounds each
 * side to the workflow's multiple of 32, so a derived value overshot the
 * step it named (0.92 for 720p came out 736x1312) and pushed the sampler
 * into VRAM it does not have on this 16 GB card.
 * @param resolution - 480p or 720p.
 * @returns the megapixel budget for that step.
 */
export function megapixelsFor(resolution: ImagineResolution): number {
  return VIDEO_MEGAPIXELS[clampResolution('video', resolution)]
}

/**
 * The durations a clip can ask for at this ladder step.
 * @param resolution - the selected resolution.
 * @returns the duration ladder for that step.
 */
export function videoSecondsFor(resolution: ImagineResolution): readonly number[] {
  return [...clipSecondsFor(resolution), ...STORY_SECONDS]
}

/**
 * The durations one clip can be sampled in at this ladder step.
 * @param resolution - the selected resolution.
 * @returns the single-clip ladder for that step.
 */
export function clipSecondsFor(resolution: ImagineResolution): readonly number[] {
  return clampResolution('video', resolution) === '480p' ? VIDEO_SECONDS_480P : VIDEO_SECONDS
}

/**
 * The canvas area an object swap (and a recreation) renders on, per ladder step.
 *
 * The swap does not take a `ResolutionSelector` label: its canvas is an area in
 * megapixels that the host writes into the graph (`canvasMegapixels`). 0,98 is
 * the model's own canvas — 768 on the short side — and 0,4 halves the pixels,
 * which is the only way a long clip gets cheaper. Above 0,98 the model does not
 * resolve more detail (measured 2026-10-23), so the ladder stops there.
 * @param resolution - the ladder step the composer is showing.
 * @returns the area, in units of 1024x1024 pixels.
 */
export function canvasMegapixelsFor(resolution: ImagineResolution): number {
  return clampResolution('video', resolution) === '480p' ? 0.4 : 0.98
}

/**
 * The shortest length a chain renders: one shot, not one duration rung.
 *
 * The clamp's floor is the shot's, not the duration button's: the chain is
 * also how a video is made from nothing, so it runs at lengths under 20 s.
 */
const CHAIN_FLOOR_SECONDS = MIN_SHOT_SECONDS

/**
 * Shortest duration the chain is named by in the composer and the chat.
 *
 * Kept here rather than in the page so the reading's prompt and the page's
 * clamp quote the same number.
 */
export const STORY_MIN_SECONDS = 20

/**
 * Keep a chained video's duration inside what the chain can render.
 *
 * The ladder clamp cannot do this job: a story asked for in words is any
 * number of seconds, and a value off the four rungs the button offered would
 * come back as the ten-second clip the user did not ask for.
 * @param seconds - the duration asked for.
 * @returns a duration between the shortest and longest chain.
 */
export function clampStorySeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return STORY_MIN_SECONDS
  return Math.max(CHAIN_FLOOR_SECONDS, Math.min(MAX_STORY_SECONDS, Math.round(seconds)))
}

/**
 * Keep a duration this mode and ladder step can send.
 *
 * An off-ladder value used to fall back to ten seconds, which is a different
 * request: "a twelve-second video" came out ten, and a clip picked at 15 s
 * came back ten when the step changed. The rule now:
 * - a length past the longest single clip is a chain, and the chain's own
 *   clamp decides (12 s is twelve seconds of chained scenes, past the ceiling
 *   it is the ceiling);
 * - a length between two single-clip rungs takes the next rung up;
 * - a loop stays on its own longer ladder, which already reaches the minute.
 * @param mode - the composer mode the run will use.
 * @param resolution - the selected resolution.
 * @param seconds - the selected duration.
 * @returns a duration on that ladder.
 */
export function clampSeconds(mode: string, resolution: ImagineResolution, seconds: number): number {
  // A song has no ladder: its length is decided from the words by the writer
  // that structures them, unless the sentence said one (2026-09-09).
  if (mode === 'music') return seconds
  if (!Number.isFinite(seconds)) return 10
  const whole = Math.round(seconds)
  const ladder: readonly number[] = mode === 'loop' ? LOOP_SECONDS : videoSecondsFor(resolution)
  if (ladder.includes(whole)) return whole
  const clips = clipSecondsFor(resolution)
  const longestClip = clips[clips.length - 1] ?? 10
  /*
   * Past the longest single clip the run is a chain of scenes: the length
   * that reaches the GPU is the clamp's, not a rung that was never on the
   * button. A loop joins its own segments and stops at its ladder's top.
   */
  if (whole > longestClip) {
    return mode === 'loop'
      ? Math.min(whole, Math.max(...LOOP_SECONDS))
      : clampStorySeconds(whole)
  }
  // Between rungs: the next one up, never back to ten.
  return ladder.find(rung => rung >= whole) ?? longestClip
}

/**
 * The studio's still shapes, as width:height. An upscale lands on the
 * nearest one: the menu promises that frame (web upscale-choices.ts) and the
 * host crops the file to it (server snap-size.ts `fourKFrame`). Until
 * 2026-11-15 each side kept its own copy of the shapes and of the rule.
 */
export const STUDIO_SHAPES: readonly (readonly [number, number])[] = [[9, 16], [16, 9], [2, 3], [3, 2], [3, 4], [4, 3], [1, 1]]

/** Largest difference of shape (width/height ratio) that still counts as a studio shape. */
export const SHAPE_SLACK = 0.02

/**
 * The studio shape a picture is, within {@link SHAPE_SLACK}.
 * @param width - the picture's width.
 * @param height - the picture's height.
 * @returns the shape as `[w, h]`, or undefined when it matches none.
 */
export function nearestShape(width: number, height: number): readonly [number, number] | undefined {
  const ratio = width / height
  const nearest = STUDIO_SHAPES
    .map(([w, h]) => ({ w, h, off: Math.abs(ratio / (w / h) - 1) }))
    .sort((a, b) => a.off - b.off)[0]
  return nearest === undefined || nearest.off > SHAPE_SLACK ? undefined : [nearest.w, nearest.h]
}

/**
 * The frame of a shape at a given short side: the long side is
 * short × max/min, rounded.
 * @param w - the shape's width (any unit: a ratio or pixels).
 * @param h - the shape's height.
 * @param short - the short side to frame on.
 * @returns the frame in pixels.
 */
export function frameOnShape(w: number, h: number, short: number): { width: number; height: number } {
  return w <= h
    ? { width: short, height: Math.round(short * h / w) }
    : { width: Math.round(short * w / h), height: short }
}
