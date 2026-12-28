/**
 * How a personal card and the values it ran with reach the written lanes.
 *
 * Both the classic reading and the agent see cards through the lines built
 * here, and the files a card produced carry its controls in their origin:
 * "rigenera tutte le pose" needs the look title those poses were made with,
 * and the graph's own default is a different look. One formatter keeps the
 * two lanes saying the same thing.
 * @module tool-comfy/card-prompt
 */

import type { WorkflowCard } from './imagine-chat.ts'
import type { ImagineFileOrigin } from './imagine-notes.ts'

/** The key a card's exposed input travels under. */
export function cardInputKey(input: { readonly node: string; readonly field: string }): string {
  return `${input.node}.${input.field}`
}

/** A value quoted so spaces, commas and brackets cannot blur its edges. */
function quote(value: unknown): string {
  return JSON.stringify(value)
}

/**
 * A card's line for the reading model: title, description, every exposed
 * control with its current graph value and closed list, and the batch control.
 * @param cards - the personal cards, already enriched with their graph facts.
 * @returns one line per card, or empty when there are none.
 */
export function cardPromptLines(cards: readonly WorkflowCard[]): string {
  return cards.map((card) => {
    const parts: string[] = [`- ${card.id}: ${card.title}`]
    if (card.description.trim().length > 0) parts.push(` — ${card.description.trim()}`)
    if (card.inputs.length > 0) {
      const inputs = card.inputs.map((input) => {
        const key = cardInputKey(input)
        const facts: string[] = [input.kind]
        const current = card.values?.[key]
        if (current !== undefined) facts.push(`in the graph now: ${quote(current)}`)
        const options = card.options?.[key]
        if (options !== undefined) facts.push(`values: ${options.map(quote).join(', ')}`)
        return `${input.label} = ${key} (${facts.join('; ')})`
      }).join(' | ')
      parts.push(`; inputs: ${inputs}`)
    }
    if (card.batchControl !== undefined) {
      const key = cardInputKey(card.batchControl)
      const label = card.inputs.find(input => cardInputKey(input) === key)?.label ?? key
      parts.push(`; batch control: ${label} = ${key} ("batchAll": true runs one picture per value)`)
    }
    return parts.join('')
  }).join('\n')
}

/**
 * How a file made by a personal card reads in the project list: the card's
 * name and the controls the run took, quoted.
 * @param origin - what the host filed about the file.
 * @param cards - the personal cards, to turn `<node>.<field>` into its label.
 * @returns the phrase, or undefined for a file not made by a card.
 */
export function originCardText(origin: ImagineFileOrigin, cards?: readonly WorkflowCard[]): string | undefined {
  if (origin.action !== 'custom' && origin.customWorkflowId === undefined
    && origin.card === undefined && origin.customFields === undefined) return undefined
  const card = origin.customWorkflowId === undefined
    ? undefined
    : cards?.find(entry => entry.id === origin.customWorkflowId)
  const title = origin.card ?? card?.title ?? origin.customWorkflowId
  const entries = Object.entries(origin.customFields ?? {}).map(([key, value]) => {
    const input = card?.inputs.find(entry => cardInputKey(entry) === key)
    return `${input?.label ?? key} ${quote(value)}`
  })
  const head = title === undefined ? 'custom card' : `custom card «${title}»`
  return entries.length === 0 ? head : `${head} (${entries.join(', ')})`
}

/**
 * Whether the sentence asks for every value of a list ("rigenera tutte le
 * pose", "all the poses", "tutte le varianti").
 *
 * The reading is told to answer this with one `batchAll` intent, but models
 * still enumerate one intent per value and stop at the four-intent ceiling —
 * measured on the production model 2026-12-28: "rigenera tutte le pose" came
 * back as four intents against a 26-pose card. The studio applies the
 * sentence's own permission here so all the values are queued whatever the
 * model wrote.
 * @param text - the user's line.
 * @returns whether every value of a list was asked for.
 */
export function asksAllCardValues(text: string): boolean {
  const line = text.toLowerCase()
  // An exclusion is not "all of them".
  if (/\b(tranne|eccetto|esclus[aoie]|meno|except|excluding|minus)\b/.test(line)) return false
  if (/\b(tutte|tutti|ogni)\b[^.!?\n]{0,32}\b(pose|varianti|valori|look)\b/.test(line)) return true
  if (/\b(all|every|each)\b[^.!?\n]{0,32}\b(poses?|variants?|values?|looks?)\b/.test(line)) return true
  return false
}

/**
 * The graph field a card's prompt is written into, as `<node>.<field>`.
 *
 * When that field is one of the card's exposed controls (the Lookbook's look
 * title), the value travels in `customFields` and must not be overwritten by
 * the sentence's prompt: the run writes the fields over the prompt.
 * @param card - the card, with its prompt pin.
 * @returns the field key, or undefined when the card has no pinned prompt node.
 */
export function cardPromptFieldKey(card: Pick<WorkflowCard, 'promptNodeId' | 'promptField' | 'inputs'>): string | undefined {
  if (card.promptNodeId === undefined) return undefined
  const field = card.promptField ?? card.inputs.find(input => input.node === card.promptNodeId
    && ['value', 'text', 'prompt', 'caption', 'title'].includes(input.field))?.field
  return field === undefined ? undefined : `${card.promptNodeId}.${field}`
}

/**
 * Whether the card's prompt lives in one of its exposed controls.
 * @param card - the card.
 * @returns true when `customFields` carries the prompt and must win over it.
 */
export function cardPromptInFields(card: Pick<WorkflowCard, 'promptNodeId' | 'promptField' | 'inputs'>): boolean {
  const key = cardPromptFieldKey(card)
  return key !== undefined && card.inputs.some(input => cardInputKey(input) === key)
}
