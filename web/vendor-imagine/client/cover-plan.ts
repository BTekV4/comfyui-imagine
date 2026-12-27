/**
 * Which cover an action draws: the choice, in one place only.
 *
 * The home and the action panel each resolved it in their own way, and on
 * 2026-11-04 the same action showed two different covers: the "Make video"
 * card played the repo's clip (woman in a green coat on a neon background)
 * while the panel showed the image the user had chosen (green hair, purple
 * latex). The cause was the duplicated precedence.
 *
 * The fixed cards draw the repository's covers only; a personal cover belongs
 * to a custom workflow alone (drawn as is through `direct` in `CoverMedia`,
 * never through this decision). The table for a fixed action:
 *
 * 1. the repo has a **clip** for that action → the repo's clip (muted,
 *    looping), with the repo's image as the poster;
 * 2. **no** clip → the repo's image;
 * 3. reduced motion in the system → always an image, never a clip.
 *
 * Whether the repo has a clip is told by the caller with `motion`: the list
 * of the repo's clips is the `CARD_MOTION` constant (`job-cards.ts`), and both
 * surfaces pass the same value — so no surface can play it while another
 * ignores it. No `<video>` is probed to find out: a missing clip would leave
 * the poster, which is already the right image.
 *
 * The module is pure (no React, no requests) so the tests use it without a
 * browser.
 * @module cover-plan
 */

/** One source file of a repo `<video>` (webm first, then mp4). */
interface CoverSource {
  readonly src: string
  readonly type: string
}

/** What to draw for an action's cover. */
type CoverChoice =
  | { readonly kind: 'image'; readonly src: string }
  | {
    readonly kind: 'video'
    readonly src: string
    readonly poster: string
    readonly sources: readonly CoverSource[]
  }

/**
 * What to draw for an action's cover.
 *
 * @param cover - the URL of the repo's cover (`/imagine/<key>.webp`).
 * @param motion - the repo's clip, when the card has one (`/imagine/<key>`).
 * @param still - true when the user asked for reduced motion.
 * @returns the element to draw: an image, or a video with its poster.
 */
export function coverChoiceOf(cover: string, motion: string | undefined, still: boolean): CoverChoice {
  // Reduced motion: no clip, in any case.
  if (still) return { kind: 'image', src: cover }

  // No clip for this action: its repo image stands still.
  if (motion === undefined) return { kind: 'image', src: cover }

  // The repo's clip plays, with the repo's image as its poster.
  return {
    kind: 'video',
    src: `${motion}.webm`,
    poster: cover,
    sources: [
      { src: `${motion}.webm`, type: 'video/webm' },
      { src: `${motion}.mp4`, type: 'video/mp4' },
    ],
  }
}
