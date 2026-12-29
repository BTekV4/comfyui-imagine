/** A chat line draws only the files the gallery still has. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ImagineMessage } from '../shared/imagine-projects.ts'
import { withoutGoneFiles } from '../web/vendor-imagine/client/imagine-projects.ts'

const line = (id: string, ...names: string[]): ImagineMessage => ({
  id, role: 'status', text: 'I generated an image.', createdAt: 1,
  files: names.map(name => ({ name, kind: 'image' as const })),
})
const gallery = (...names: string[]) => new Map(names.map(name => [name, true]))

test('a deleted file leaves its line, and a restored one returns to it', () => {
  const lines = [line('a', 'one.png', 'two.png'), line('b', 'three.png')]
  const drawn = withoutGoneFiles(lines, gallery('one.png', 'three.png'))
  assert.deepEqual(drawn[0]?.files?.map(file => file.name), ['one.png'])
  assert.equal(drawn[1], lines[1])
  assert.equal(lines[0]?.files?.length, 2)
  assert.deepEqual(withoutGoneFiles(lines, gallery('one.png', 'two.png', 'three.png')), lines)
})

test('nothing is hidden before the gallery has arrived', () => {
  const lines = [line('a', 'one.png')]
  assert.equal(withoutGoneFiles(lines, new Map()), lines)
})
