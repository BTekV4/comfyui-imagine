import assert from 'node:assert/strict'
import { test } from 'node:test'
import { proseBlocks, proseSpans } from '../web/vendor-imagine/client/chat-prose.ts'

test('an answer without markup keeps its lines', () => {
  assert.deepEqual(proseBlocks('Done.\n\nIt is queued - wait.'), [
    { kind: 'p', text: 'Done.' }, { kind: 'p', text: 'It is queued - wait.' },
  ])
})

test('headings, lists, quotes and rules', () => {
  assert.deepEqual(proseBlocks('## What now\n- one\n  - under\n\n- two\n3. three\n4) four\n> mind\n> this\n---'), [
    { kind: 'h', text: 'What now' },
    { kind: 'ul', items: [{ text: 'one', sub: ['under'] }, { text: 'two', sub: [] }] },
    { kind: 'ol', start: 3, items: [{ text: 'three', sub: [] }, { text: 'four', sub: [] }] },
    { kind: 'quote', lines: ['mind', 'this'] },
    { kind: 'rule' },
  ])
})

test('a code block keeps its text, closed or not', () => {
  assert.deepEqual(proseBlocks('```json\n  - **a**\n\n# b\n```\nafter'), [
    { kind: 'code', text: '  - **a**\n\n# b' }, { kind: 'p', text: 'after' },
  ])
  assert.deepEqual(proseBlocks('```\ncut'), [{ kind: 'code', text: 'cut' }])
})

test('a table takes its columns from the head; a lone pipe is text', () => {
  assert.deepEqual(proseBlocks('| A | B |\n|---|:-:|\n| 1 | x \\| y |\n| 2 |\nend'), [
    { kind: 'table', head: ['A', 'B'], rows: [['1', 'x | y'], ['2', '']] }, { kind: 'p', text: 'end' },
  ])
  assert.deepEqual(proseBlocks('a | b\nc'), [{ kind: 'p', text: 'a | b' }, { kind: 'p', text: 'c' }])
})

test('runs inside a line', () => {
  assert.deepEqual(proseSpans('Use **the `cfg` field** and *wait*.'), [
    { kind: 'text', text: 'Use ' },
    { kind: 'strong', spans: [{ kind: 'text', text: 'the ' }, { kind: 'code', text: 'cfg' }, { kind: 'text', text: ' field' }] },
    { kind: 'text', text: ' and ' },
    { kind: 'em', spans: [{ kind: 'text', text: 'wait' }] },
    { kind: 'text', text: '.' },
  ])
})

test('file names, arithmetic and unclosed marks stay text', () => {
  for (const line of ['krea2_turbo_3step.safetensors', '2*3*4 = 24', 'a ** b', '**open', '5 * 3 * 2']) {
    assert.deepEqual(proseSpans(line), [{ kind: 'text', text: line }])
  }
})

test('only http addresses are links', () => {
  assert.deepEqual(proseSpans('[docs](https://a.b/c) https://d.e/f.'), [
    { kind: 'link', text: 'docs', href: 'https://a.b/c' }, { kind: 'text', text: ' ' },
    { kind: 'link', text: 'https://d.e/f', href: 'https://d.e/f' }, { kind: 'text', text: '.' },
  ])
  assert.deepEqual(proseSpans('[x](javascript:alert(1))'), [{ kind: 'text', text: '[x](javascript:alert(1))' }])
})
