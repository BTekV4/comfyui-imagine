/**
 * The rules a personal card runs by, shared by the classic reading and the
 * agent: the controls the project already used, the closed lists, the batch.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cardBatch, cardFieldProblem, inheritedCardFields } from '../server/vendor/tool-comfy/card-run.ts'
import { MAX_CARD_BATCH } from '../shared/imagine-chat.ts'
import type { WorkflowCard } from '../server/vendor/tool-comfy/imagine-chat.ts'
import type { ImagineFileOrigin } from '../server/vendor/tool-comfy/imagine-notes.ts'

const CARD: WorkflowCard = {
  id: 'card-look',
  title: 'Lookbook',
  description: '',
  inputs: [
    { node: '1', field: 'title', label: 'Title', kind: 'combo' },
    { node: '1', field: 'pose', label: 'Pose', kind: 'combo' },
    { node: '2', field: 'steps', label: 'Steps', kind: 'number' },
  ],
  batchControl: { node: '1', field: 'pose' },
  options: { '1.title': ['Red', 'Blue'], '1.pose': ['(none)', 'A', 'B'] },
}

/** A file this card made with the given controls. */
const made = (customFields: Record<string, string | number | boolean>, id = CARD.id): ImagineFileOrigin =>
  ({ action: 'custom', prompt: '', customWorkflowId: id, customFields })

test('the value most files used is inherited, and a tie goes to the first file listed', () => {
  assert.deepEqual(inheritedCardFields(CARD, [made({ '1.title': 'Red' }), made({ '1.title': 'Blue' }), made({ '1.title': 'Blue' })]), { '1.title': 'Blue' })
  assert.deepEqual(inheritedCardFields(CARD, [made({ '1.title': 'Red' }), made({ '1.title': 'Blue' })]), { '1.title': 'Red' })
})

test('a placeholder loses to any real value, and other cards do not count', () => {
  const files = [made({ '1.pose': '(none)' }), made({ '1.pose': '(none)' }), undefined, made({ '1.pose': 'A' }), made({ '1.title': 'Red' }, 'other')]
  assert.deepEqual(inheritedCardFields(CARD, files), { '1.pose': 'A' })
})

test('a closed control is refused when missing or off its list, and the batch fills its own', () => {
  assert.equal(cardFieldProblem(CARD, {}, true)?.kind, 'missing')
  assert.equal(cardFieldProblem(CARD, { '1.title': 'Green' }, true)?.value, 'Green')
  assert.equal(cardFieldProblem(CARD, { '1.title': 'Red' }, true), undefined)
  assert.equal(cardFieldProblem(CARD, { '1.title': 'Red' }, false)?.key, '1.pose')
  // A control without a list is free, and one the sentence left out is the graph's.
  assert.equal(cardFieldProblem(CARD, { '1.title': 'Red', '1.pose': 'A' }, false), undefined)
})

test('a batch is one run per real value, up to the ceiling', () => {
  assert.deepEqual(cardBatch(CARD), { key: '1.pose', values: ['A', 'B'] })
  assert.deepEqual(cardBatch({ ...CARD, batchControl: undefined }), { problem: 'unavailable' })
  assert.deepEqual(cardBatch({ ...CARD, options: { '1.pose': ['(none)', 'A'] } }), { problem: 'unavailable' })
  const many = Array.from({ length: MAX_CARD_BATCH + 1 }, (_, index) => `P${String(index)}`)
  assert.deepEqual(cardBatch({ ...CARD, options: { '1.pose': many } }), { problem: 'too-many', count: many.length })
})
