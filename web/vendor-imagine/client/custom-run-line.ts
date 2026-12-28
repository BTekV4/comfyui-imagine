/**
 * What the chat column says when a personal card is run from its panel.
 *
 * A Lookbook batch used to write the bare card title once per pose: a column
 * of 26 identical "Lookbook" bubbles that told the user nothing about the look
 * or the poses it was making. The line carries the card title, the controls
 * the run took and, for a batch, how many values it covers.
 * @module client/custom-run-line
 */

import type { CustomWorkflowMeta } from '../../../shared/custom-workflows.ts'
import { translate } from './locale-store.ts'

/**
 * The sentence one panel run leaves in the chat.
 * @param card - the card's title and exposed inputs.
 * @param fields - the controls the run was sent with.
 * @param batch - the batch control and how many values, when all values run.
 * @returns the line for the column.
 */
export function customRunSummary(
  card: Pick<CustomWorkflowMeta, 'title' | 'inputs' | 'batchControl'>,
  fields: Readonly<Record<string, unknown>>,
  batch?: { readonly node: string; readonly field: string; readonly count: number },
): string {
  const batchKey = batch === undefined ? undefined : `${batch.node}.${batch.field}`
  const parts: string[] = [card.title]
  for (const input of card.inputs) {
    const key = `${input.node}.${input.field}`
    if (key === batchKey) continue
    const value = fields[key]
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') continue
    const text = String(value).trim()
    if (text.length === 0) continue
    parts.push(`${input.label}: «${text.length > 80 ? `${text.slice(0, 79)}…` : text}»`)
  }
  if (batch !== undefined) {
    const label = translate(batch.field === 'pose' ? 'imagine.allPoses' : 'imagine.batchAll')
    parts.push(`${label} (${String(batch.count)})`)
  }
  return parts.join(' · ')
}
