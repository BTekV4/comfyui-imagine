/**
 * The extra views of an object a 3D model can be made from.
 *
 * The front is the run's `source`, like any other action's photo; the other
 * three are optional and travel under these names. They are the object's own
 * sides: its left is on the viewer's right in a front view.
 * @module model-views
 */

/** The sides beside the front, in the order the graph and the panel list them. */
export const MODEL_VIEW_SIDES = ['left', 'back', 'right'] as const

/** One side beside the front. */
export type ModelViewSide = (typeof MODEL_VIEW_SIDES)[number]

/** The gallery file of each side given. */
export type ModelViews = { readonly [S in ModelViewSide]?: string }

/**
 * The views an untrusted value names.
 * @param value - the request's `views`.
 * @returns the sides with a name, or undefined when there is none.
 */
export function modelViewsOf(value: unknown): ModelViews | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const given = MODEL_VIEW_SIDES.flatMap((side) => {
    const name = (value as Record<string, unknown>)[side]
    return typeof name === 'string' && name.length > 0 ? [[side, name] as const] : []
  })
  return given.length === 0 ? undefined : Object.fromEntries(given)
}
