/**
 * The rules a personal card runs by, for both written lanes.
 *
 * The classic reading and the agent take the same card from a sentence: the
 * controls the project already used, the closed lists, one run per value of
 * the batch control. The rules live here and answer with facts; each lane
 * writes its own sentence about them, because one is read by the user and the
 * other by the model.
 * @module tool-comfy/card-run
 */

import { MAX_CARD_BATCH } from '../../../shared/imagine-chat.ts'
import { cardInputKey } from './card-prompt.ts'
import type { WorkflowCard } from './imagine-chat.ts'
import type { ImagineFileOrigin } from './imagine-notes.ts'

/** The values of a card's controls, keyed `<node>.<field>`. */
export type CardFields = Readonly<Record<string, string | number | boolean>>

/** One exposed input of a card. */
type CardInput = WorkflowCard['inputs'][number]

/** Whether a value is a placeholder of its list, as `(nessuna posa)`. */
const isPlaceholder = (value: unknown): boolean => typeof value === 'string' && value.trim().startsWith('(')

/**
 * The controls a project already ran a card with. A control the sentence left
 * out takes the value the project's files used, never the graph's own default
 * (which is another look).
 *
 * The mode, not the newest file alone: a single wrong run (a look that came
 * out with the graph's default) must not turn the next "all the poses" into
 * that look. A placeholder in parentheses loses to any real value; counts win,
 * then the earliest origin in the list breaks the tie. Both lanes therefore
 * list the files the same way: the staged ones, which the user is pointing
 * at, then the board's, newest first.
 * @param card - the card being run.
 * @param made - how each known file was made, in that order.
 * @returns the known controls by `<node>.<field>`.
 */
export function inheritedCardFields(card: WorkflowCard, made: readonly (ImagineFileOrigin | undefined)[]): CardFields {
  const origins = made.flatMap(origin => origin?.action === 'custom' && origin.customWorkflowId === card.id
    && origin.customFields !== undefined
    ? [origin.customFields]
    : [])
  const out: Record<string, string | number | boolean> = {}
  for (const input of card.inputs) {
    const key = cardInputKey(input)
    // A Map keeps the order of first sight, which is what breaks a tie.
    const counts = new Map<string | number | boolean, number>()
    for (const fields of origins) {
      const value = fields[key]
      if (value !== undefined) counts.set(value, (counts.get(value) ?? 0) + 1)
    }
    let best: { readonly value: string | number | boolean; readonly count: number } | undefined
    for (const [value, count] of counts) {
      const better = best === undefined
        || (isPlaceholder(best.value) && !isPlaceholder(value))
        || (isPlaceholder(best.value) === isPlaceholder(value) && count > best.count)
      if (better) best = { value, count }
    }
    if (best !== undefined) out[key] = best.value
  }
  return out
}

/** A control of a card that cannot run as it is. */
export interface CardFieldProblem {
  /** `missing`: a closed list with no value; `invalid`: a value off its list. */
  readonly kind: 'missing' | 'invalid'
  readonly input: CardInput
  readonly key: string
  /** The value that is not on the list; absent when it is missing. */
  readonly value?: string | number | boolean
  /** The values the control accepts. */
  readonly options: readonly string[]
}

/**
 * The first control whose value would be refused, or silently replaced.
 *
 * A combo control is a closed list: a value off it is refused by ComfyUI only
 * after the run was queued, and a missing one becomes the graph's default,
 * which is another look.
 * @param card - the card, with the options ComfyUI reported.
 * @param fields - the values about to run.
 * @param batchAll - whether the batch control is filled by the batch itself.
 * @returns the problem, or undefined when the card may run.
 */
export function cardFieldProblem(card: WorkflowCard, fields: CardFields, batchAll: boolean): CardFieldProblem | undefined {
  const batchKey = batchAll && card.batchControl !== undefined ? cardInputKey(card.batchControl) : undefined
  for (const input of card.inputs) {
    const key = cardInputKey(input)
    const options = card.options?.[key]
    if (key === batchKey || options === undefined) continue
    const value = fields[key]
    if (value === undefined) {
      if (input.kind === 'combo') return { kind: 'missing', input, key, options }
    } else if (typeof value !== 'string' || !options.includes(value)) {
      return { kind: 'invalid', input, key, value, options }
    }
  }
  return undefined
}

/** The runs of a card's batch, or why there are none. */
export type CardBatch =
  | { readonly key: string; readonly values: readonly string[] }
  | { readonly problem: 'unavailable' }
  | { readonly problem: 'too-many'; readonly count: number }

/**
 * One value per run of a card's batch control, placeholders left out.
 * @param card - the card, with the options ComfyUI reported.
 * @returns the control and its values, or why the batch cannot run.
 */
export function cardBatch(card: WorkflowCard): CardBatch {
  if (card.batchControl === undefined) return { problem: 'unavailable' }
  const key = cardInputKey(card.batchControl)
  const values = card.options?.[key]?.filter(value => !isPlaceholder(value)) ?? []
  if (values.length < 2) return { problem: 'unavailable' }
  if (values.length > MAX_CARD_BATCH) return { problem: 'too-many', count: values.length }
  return { key, values }
}
