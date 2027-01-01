/**
 * Who writes a song's words: the user's stay theirs, missing ones are written,
 * and an instrumental has none.
 *
 * "Genera canzone rap su ..." came back on 2027-01-01 as a 60-second
 * instrumental, because a request without lyrics was read as one.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { writeMusicScore } = await import('../server/vendor/tool-comfy/music-prompt.ts')
const { setImagineModels } = await import('../server/vendor/tool-comfy/imagine-models.ts')
const { extrasFor } = await import('../web/vendor-imagine/client/run-extras.ts')

/** A host whose text model gives this answer, and records what it was asked. */
function writer(answer: unknown, asked: string[] = []): never {
  setImagineModels({ vision: { provider: 'p', model: 'm' }, text: { provider: 'p', model: 'm' } })
  return {
    llm: {
      stream: async function* (request: unknown) {
        asked.push(JSON.stringify(request))
        yield { type: 'text-delta', text: JSON.stringify(answer) }
      },
    },
  } as never
}

const SHEET = '[Verse]\nPago ogni mese e mi risponde male\n[Chorus]\nMalasorte, che intelligenza artificiale'

test('a song without words gets lyrics and a length', async () => {
  const asked: string[] = []
  const score = await writeMusicScore(
    writer({ instrumental: false, caption: 'Italian rap', lyrics: SHEET.replace('[Verse]', '[Verse 1]'), seconds: 112 }, asked), 'canzone rap sulla malasorte', undefined, undefined)
  assert.equal(score?.lyrics, SHEET)
  assert.equal(score?.seconds, 112)
  assert.match(asked[0] ?? '', /YOU write the lyrics/)
  assert.doesNotMatch(asked[0] ?? '', /There are no words to sing/)
})

test('a song answered without its words is not taken for an instrumental', async () => {
  assert.equal(await writeMusicScore(writer({ instrumental: false, caption: 'Italian rap', lyrics: '', seconds: 60 }), 'canzone rap', undefined, undefined), undefined)
  assert.equal(await writeMusicScore(writer({ caption: 'Italian rap', lyrics: '[Verse]\n[Chorus]' }), 'canzone rap', undefined, undefined), undefined)
})

test('an instrumental has no words, whether the line or the caller says so', async () => {
  const decided = await writeMusicScore(writer({ instrumental: true, caption: 'Lo-fi beat', lyrics: 'la la', seconds: 60 }), 'beat lo-fi', undefined, undefined)
  assert.equal(decided?.lyrics, '')
  const asked: string[] = []
  const told = await writeMusicScore(writer({ caption: 'Piano', lyrics: 'invented words here', seconds: 60 }, asked), 'piano', '', undefined)
  assert.equal(told?.lyrics, '')
  assert.match(asked[0] ?? '', /There are no words to sing/)
})

test('the user\'s own words are still kept as they are', async () => {
  const mine = 'uno due tre quattro cinque sei sette otto'
  const tagged = await writeMusicScore(writer({ caption: 'Pop', lyrics: `[Verse]\n${mine}`, seconds: 40 }), 'pop', mine, undefined)
  assert.equal(tagged?.lyrics, `[Verse]\n${mine}`)
  const rewritten = await writeMusicScore(writer({ caption: 'Pop', lyrics: SHEET, seconds: 40 }), 'pop', mine, undefined)
  assert.equal(rewritten?.lyrics, mine)
})

test('the page leaves empty lyrics out instead of asking for an instrumental', () => {
  const choices = { state: {}, over: undefined, aspect: '16:9', resolution: '720p', seconds: 10, song: undefined, reference: undefined } as never as Parameters<typeof extrasFor>[1]
  assert.equal('lyrics' in extrasFor('music', { ...choices, lyrics: ' ' }), false)
  assert.equal(extrasFor('music', { ...choices, lyrics: ' la ' }).lyrics, 'la')
})
