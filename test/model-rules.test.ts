/**
 * The written rules of each model family: which family a graph draws with,
 * the built-in guide, the studio's own notes appended to it, and the guides
 * actually reaching the passes that write prompts and the agent instruction.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const home = await mkdtemp(join(tmpdir(), 'imagine-model-rules-'))
process.env['IMAGINE_HOME'] = home

const { familyOfGraph, localRulesPath, modelRulesOf, modelRulesSection } = await import('../server/vendor/tool-comfy/model-rules/index.ts')
const { agentInstruction } = await import('../server/vendor/tool-comfy/agent-prompt.ts')
const { modelRuleNotes } = await import('../server/vendor/tool-comfy/agent-tools.ts')
const { writeEditPrompt } = await import('../server/vendor/tool-comfy/edit-prompt.ts')
const { writeH3Prompt } = await import('../server/vendor/tool-comfy/video-prompt.ts')
const { writeMusicScore } = await import('../server/vendor/tool-comfy/music-prompt.ts')
const { setImagineModels } = await import('../server/vendor/tool-comfy/imagine-models.ts')

/** An API-format graph whose loader names one model file. */
function loaderGraph(file: string, field = 'unet_name'): never {
  return { '1': { class_type: 'UNETLoader', inputs: { [field]: file } } } as never
}

/** A host whose vision service records the instruction it is given. */
function recordingHost(seen: string[], answer = 'Change the background into a sunny park, keeping the woman, the road and the green trees.'): never {
  return {
    auxiliary: {
      analyzeImage: async (_path: string, instruction: string) => {
        seen.push(instruction)
        return { text: answer }
      },
    },
  } as never
}

/** A host whose text model records the request it is given. */
function writingHost(asked: string[], answer: unknown): never {
  return {
    llm: {
      stream: async function* (request: unknown) {
        asked.push(JSON.stringify(request))
        yield { type: 'text-delta', text: JSON.stringify(answer) }
      },
    },
  } as never
}

test('a graph names its model family by the file its loader holds', () => {
  assert.equal(familyOfGraph(loaderGraph('krea2_turbo_int8_convrot.safetensors')), 'krea-2')
  assert.equal(familyOfGraph(loaderGraph('qwen_image_2.1_int8_convrot.safetensors')), 'qwen-image')
  assert.equal(familyOfGraph(loaderGraph('minimax_h3_fl2va_pruned_int8_convrot.safetensors')), 'minimax-h3')
  assert.equal(familyOfGraph(loaderGraph('fastvideo_fasth3_8step_v2_pruned_int8_convrot.safetensors')), 'minimax-h3')
  assert.equal(familyOfGraph(loaderGraph('minimax_music3_dit_fp16.safetensors')), 'minimax-music-3')
  assert.equal(familyOfGraph(loaderGraph('seedvr2_ema_7b_sharp_fp16.safetensors', 'ckpt_name')), 'seedvr2')
  assert.equal(familyOfGraph(loaderGraph('relayvsr_x4_int8_convrot.safetensors')), 'relayvsr')
  assert.equal(familyOfGraph(loaderGraph('birefnet.safetensors', 'bg_removal_name')), 'birefnet')
  assert.equal(familyOfGraph({ '1': { class_type: 'ImagineTextToSpeech', inputs: {} } } as never), 'piper-tts')
  assert.equal(familyOfGraph({ '1': { class_type: 'SaveImage', inputs: {} } } as never), undefined)
})

test('the built-in guide of a family is there, and the studio notes are appended to it', async () => {
  const krea = await modelRulesOf('krea-2')
  assert.match(krea?.text ?? '', /512 tokens/)
  assert.match(krea?.text ?? '', /One person per image/)
  assert.equal(await modelRulesOf('no-such-family'), undefined)

  const path = localRulesPath('krea-2')
  assert.ok(path !== undefined && path.startsWith(home))
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, 'THE FIXED BLOCK OF THIS STUDIO')
  try {
    const withNotes = await modelRulesOf('krea-2')
    assert.match(withNotes?.text ?? '', /512 tokens/)
    assert.match(withNotes?.text ?? '', /STUDIO NOTES FOR THIS INSTALLATION/)
    assert.match(withNotes?.text ?? '', /THE FIXED BLOCK OF THIS STUDIO/)
    assert.match(await modelRulesSection('krea-2'), /MODEL RULES — Krea 2/)
  } finally {
    await rm(path, { force: true })
  }
})

test('the Krea 2 guide asks for English in positive form, and the H3 guide asks for English too', async () => {
  const krea = (await modelRulesOf('krea-2'))?.text ?? ''
  assert.match(krea, /Write the prompt in English/)
  assert.match(krea, /positive form/)
  assert.match(krea, /Never put "no \.\.\."/, 'the guide states the prompt carries no negation')
  assert.doesNotMatch(krea, /in the language the user wrote/)
  assert.doesNotMatch(krea, /no human figures/)
  const h3 = (await modelRulesOf('minimax-h3'))?.text ?? ''
  assert.match(h3, /Write the prompt in English/)
})

test('the agent reads the guides of the graphs it can run, and the prompt says when it has none', async () => {
  const inventory = {
    cards: [],
    graphOf: (key: string) => key === 'generate'
      ? { graph: loaderGraph('krea2_turbo_int8_convrot.safetensors') }
      : key === 'edit'
        ? { graph: loaderGraph('qwen_image_2.1_int8_convrot.safetensors') }
        : undefined,
  }
  const notes = await modelRuleNotes({ inventory } as never)
  assert.deepEqual(notes.map(note => note.family), ['krea-2', 'qwen-image'])
  assert.match(notes[0]?.text ?? '', /512 tokens/)
  assert.match(notes[1]?.text ?? '', /Qwen-Image/)

  const base = {
    request: { text: 'una foto di un faro', history: [], staged: [], recent: [] },
    known: [],
    eraseTool: false,
    working: [],
    maxSteps: 8,
    maxJobs: 6,
  }
  const without = await agentInstruction(base)
  assert.doesNotMatch(without, /MODEL RULES FOR THE MODELS THIS STUDIO RUNS/)
  const withRules = await agentInstruction({ ...base, modelRules: notes })
  assert.match(withRules, /MODEL RULES FOR THE MODELS THIS STUDIO RUNS/)
  assert.match(withRules, /## Krea 2\nKrea 2 — how to write the prompt/)
})

test('the edit prompt pass reads the guide of the family its graph draws with', async () => {
  setImagineModels({ vision: { provider: 'p', model: 'm' }, text: { provider: 'p', model: 'm' } })
  const seen: string[] = []
  await writeEditPrompt(recordingHost(seen), '/tmp/photo.png', 'cambia lo sfondo in un parco', undefined, {
    graph: loaderGraph('qwen_image_2.1_int8_convrot.safetensors'),
  })
  assert.match(seen[0] ?? '', /MODEL RULES — Qwen-Image 2.1/)
  assert.match(seen[0] ?? '', /Qwen-Image — how to write the edit prompt/)

  const localSeen: string[] = []
  await writeEditPrompt(recordingHost(localSeen), '/tmp/photo.png', 'togli il cappello', undefined, {
    graph: loaderGraph('qwen_image_2.1_int8_convrot.safetensors'),
  })
  assert.match(localSeen[0] ?? '', /touches ONE part of it/)
  assert.doesNotMatch(localSeen[0] ?? '', /MODEL RULES — Qwen-Image 2.1/)
})

test('the clip prompt pass reads the MiniMax H3 guide', async () => {
  setImagineModels({ vision: { provider: 'p', model: 'm' }, text: { provider: 'p', model: 'm' } })
  const seen: string[] = []
  await writeH3Prompt(recordingHost(seen), '/tmp/still.png', 'si gira e sorride', 6, 'loop')
  assert.match(seen[0] ?? '', /MODEL RULES — MiniMax H3/)
  assert.match(seen[0] ?? '', /MiniMax H3 — how to write the video prompt/)
  assert.match(seen[0] ?? '', /samples at cfg 1 and has no negative branch/)
})

test('the song pass reads the MiniMax Music 3 guide', async () => {
  setImagineModels({ vision: { provider: 'p', model: 'm' }, text: { provider: 'p', model: 'm' } })
  const asked: string[] = []
  await writeMusicScore(writingHost(asked, { caption: 'Pop', lyrics: '[Verse]\nla la', seconds: 40 }), 'canzone pop', undefined, 40)
  assert.match(asked[0] ?? '', /MODEL RULES — MiniMax Music 3/)
  assert.match(asked[0] ?? '', /MiniMax Music 3 — how to write the song prompt/)
})
