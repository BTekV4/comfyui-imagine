/**
 * The clip prompt instructions carry the user's own words to the vision pass.
 *
 * Measured on 2026-12-26: a "molto più erotico e sensuale" loop reached the
 * vision pass, and the pass turned it into slow breathing and a head tilt.
 * The binding line and the loop guidance have to keep the intensity.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { writeH3Prompt, writeH3ChainPrompts } = await import('../server/vendor/tool-comfy/video-prompt.ts')
const { setImagineModels } = await import('../server/vendor/tool-comfy/imagine-models.ts')

/** A host whose vision service records the instruction it is given. */
function recordingHost(seen: string[]): never {
  return {
    auxiliary: {
      analyzeImage: async (_path: string, instruction: string) => {
        seen.push(instruction)
        return { text: '' }
      },
    },
  } as never
}

test('the clip prompt instructions say the user\'s adjectives are binding and keep the motion intensity', async () => {
  setImagineModels({ vision: { provider: 'p', model: 'm' }, text: { provider: 'p', model: 'm' } })
  const intent = 'molto più erotico e sensuale'

  const loopSeen: string[] = []
  await writeH3Prompt(recordingHost(loopSeen), '/tmp/still.png', intent, 6, 'loop')
  const loopInstruction = loopSeen[0] ?? ''
  assert.match(loopInstruction, /Keep the user's own adjectives/)
  assert.match(loopInstruction, /never water them down into neutral motion/)
  assert.match(loopInstruction, /when the request is sensual or erotic, the actions are sensual or erotic, not just breathing/)
  assert.doesNotMatch(loopInstruction, /\(breathing, swaying, turning, pulsing, floating, drifting\)/)

  const chainSeen: string[] = []
  await writeH3ChainPrompts(recordingHost(chainSeen), '/tmp/still.png', intent, [6, 6, 6, 6, 6], undefined, undefined, true)
  const chainInstruction = chainSeen[0] ?? ''
  assert.match(chainInstruction, /Keep the user's own adjectives/)
  assert.match(chainInstruction, /with the intensity and body motion the request asks for/)
  assert.doesNotMatch(chainInstruction, /Plan a gentle motion/)
})
