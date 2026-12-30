/**
 * The brush's size in the viewer's column, between a small dot and a large
 * one: «Precise edit» and «Draw» differ only in the range.
 * @module BrushSlider
 */

import { translate } from './locale-store.ts'
import css from './PostPanel.module.css'

/**
 * The titled slider.
 * @param props.min - the thinnest brush, in screen pixels.
 * @param props.max - the thickest one.
 * @param props.brush - the size in force.
 * @param props.onBrush - told the size picked.
 * @returns the title and the slider, for a section of the column.
 */
export function BrushSlider({ min, max, brush, onBrush }: {
  readonly min: number
  readonly max: number
  readonly brush: number
  readonly onBrush: (size: number) => void
}) {
  return (
    <>
      <span className={css.sectionTitle}>{translate('imagine.brushSize')}</span>
      <div className={css.slider}>
        <span className={css.dotSmall} aria-hidden="true" />
        <input type="range" min={min} max={max} step={1} value={brush} aria-label={translate('imagine.brushSize')} onChange={(event) => { onBrush(Number(event.currentTarget.value)) }} />
        <span className={css.dotLarge} aria-hidden="true" />
      </div>
    </>
  )
}
