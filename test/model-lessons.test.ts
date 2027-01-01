/**
 * Lessons from the checks: a fault seen twice becomes a lesson the next
 * prompts read, three clean checks retire it, and the agent instruction shows
 * the active ones.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = await mkdtemp(join(tmpdir(), 'imagine-model-lessons-'))
process.env['IMAGINE_HOME'] = home

const { activeEditLessons, editLessonEntries, recordEditLessons } = await import('../server/vendor/tool-comfy/model-lessons.ts')
const { agentInstruction } = await import('../server/vendor/tool-comfy/agent-prompt.ts')

/** A verdict that lost the lettering and an element, for one edit. */
function lostVerdict(): import('../server/vendor/tool-comfy/edit-verify.ts').EditVerdict {
  return {
    requestedChangeDone: true,
    preservedOk: { framing: true, text: false, subjects: true, style: true, format: true },
    textFound: [],
    unrequestedChanges: [],
    identicalToSource: false,
    missing: ['the lettering'],
  }
}

/** A verdict with nothing wrong. */
function cleanVerdict(): import('../server/vendor/tool-comfy/edit-verify.ts').EditVerdict {
  return {
    requestedChangeDone: true,
    preservedOk: { framing: true, text: true, subjects: true, style: true, format: true },
    textFound: ['CIAO'],
    unrequestedChanges: [],
    identicalToSource: false,
    missing: [],
  }
}

test('a fault seen once is not a lesson yet; seen twice it is, and it reaches the instruction', async () => {
  await recordEditLessons(lostVerdict())
  assert.deepEqual(await activeEditLessons(), [])

  await recordEditLessons(lostVerdict())
  const active = await activeEditLessons()
  assert.ok(active.some(line => /written text/.test(line)), active.join('\n'))
  assert.ok(active.some(line => /lose an element/.test(line)), active.join('\n'))
  const entries = await editLessonEntries()
  assert.equal(entries.find(entry => entry.key === 'text-lost')?.active, true)

  const text = await agentInstruction({
    request: { text: 'x', history: [], staged: [], recent: [] },
    known: [],
    eraseTool: false,
    working: [],
    maxSteps: 8,
    maxJobs: 6,
    lessons: active,
  })
  assert.match(text, /LESSONS FROM EARLIER CHECKS/)
  assert.match(text, /edits here lose written text/)
})

test('three clean checks in a row retire the lesson', async () => {
  await recordEditLessons(cleanVerdict())
  await recordEditLessons(cleanVerdict())
  assert.ok((await activeEditLessons()).length > 0, 'two clean checks are not enough')
  await recordEditLessons(cleanVerdict())
  assert.deepEqual(await activeEditLessons(), [])
})
