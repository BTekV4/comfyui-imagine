/**
 * The written lane, read with a fake model: which run a sentence becomes, when
 * the workflow gateway opens, how long a clip really is, and what the lane
 * refuses instead of queueing.
 *
 * The reading is one text call (two when a graph is being changed), so a fake
 * host that answers with fixed JSON exercises everything between the sentence
 * and the intents: the action table, the ladders, the closed lists the
 * workflows accept and the graphs this deployment actually has. No model, no
 * GPU, no network.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  fitHistory, readImagineChat, type ImagineChatRequest, type WorkflowCard, type WorkflowInventory, type WorkflowSummary,
} from '../server/vendor/tool-comfy/imagine-chat.ts'
import { planWorkflowPatch } from '../server/vendor/tool-comfy/workflow-edit.ts'
import { MUSIC_MAX_SECONDS, MUSIC_MIN_SECONDS } from '../server/vendor/tool-comfy/music-prompt.ts'
import { MAX_STORY_SECONDS } from '../shared/imagine-media.ts'
import { CHAT_ACTIONS } from '../shared/imagine-chat.ts'
import type { ImagineHost } from '../server/src/host.ts'
import type { ComfyGraph } from '../server/vendor/comfyui/index.ts'
import type { WorkflowFieldFact } from '../shared/imagine-chat.ts'

/** The model the reading is asked to use, so a route exists without config. */
const MODEL = { provider: 'fake', model: 'fake' } as const

/** A host whose text model answers with the given replies, in order. */
function hostSaying(...replies: readonly string[]): ImagineHost & { readonly prompts: string[] } {
  const prompts: string[] = []
  let index = 0
  const host = {
    llm: {
      async *stream(options: { messages: readonly { content: readonly { text?: string }[] }[] }) {
        const text = options.messages[0]?.content[0]?.text ?? ''
        prompts.push(text)
        const reply = replies[Math.min(index, replies.length - 1)] ?? ''
        index += 1
        yield { type: 'text-delta', text: reply }
      },
    },
  }
  return Object.assign(host as unknown as ImagineHost, { prompts })
}

/**
 * A host whose text model answers as told AND whose vision service looks at
 * the photo: the sight pass first, then the grounding question. Replies are
 * chosen by the question, so the order the two passes run in does not matter.
 */
function hostWithVision(
  sight: string,
  ground: string,
  ...replies: readonly string[]
): ImagineHost & { readonly prompts: string[]; readonly visionPrompts: string[] } {
  const base = hostSaying(...replies) as ImagineHost & { readonly prompts: string[] }
  const visionPrompts: string[] = []
  const host = {
    ...base,
    llm: base.llm,
    auxiliary: {
      async analyzeImage(_path: string, prompt: string) {
        visionPrompts.push(prompt)
        return { text: prompt.includes('Find ONE thing') ? ground : sight }
      },
    },
  }
  return Object.assign(host as unknown as ImagineHost, { prompts: base.prompts, visionPrompts })
}

/** A graph with one numeric input and one combo, enough to be refused on. */
const GRAPH = {
  '53': { class_type: 'KSampler', inputs: { steps: 8, seed: 1 } },
  '276': { class_type: 'LoadLora', inputs: { lora_name: 'a.safetensors', strength_model: 1 } },
} as unknown as ComfyGraph

/** What ComfyUI says those two inputs accept. */
const FACTS: readonly WorkflowFieldFact[] = [
  { node: '53', field: 'steps', kind: 'number', min: 1, max: 100, step: 1 },
  { node: '276', field: 'lora_name', kind: 'combo', options: ['a.safetensors', 'b.safetensors'] },
]

/** The workflows a reading may be told about, unless a test says otherwise. */
const LIST: readonly WorkflowSummary[] = [
  { key: 'generate', label: 'image generation', file: 'generate.json', run: 'generate', description: 'Draw a new photo from a sentence.' },
  { key: 'edit', label: 'image editing', file: 'edit.json', run: 'edit' },
  { key: 'video', label: 'image → video', file: 'video.json', run: 'video' },
  { key: 'music', label: 'music generation', file: 'music.json', run: 'generateMusic' },
  { key: 'video-song', label: 'clip on a song', file: 'song.json', run: 'videoOnSong' },
  { key: 'extend', label: 'video continuation', file: 'extend.json', run: 'extendVideo' },
]

/** The personal card a sentence may run, with one exposed input. */
const CARD: WorkflowCard = {
  id: '11111111-2222-3333-4444-555555555555',
  title: 'Lookbook',
  description: 'A catalogue of outfits: pick one and it draws it.',
  inputs: [{ node: '276', field: 'title', label: 'Outfit', kind: 'combo', value: 'Red' }],
}

/** What every test uses when it does not care about the inventory. */
function inventoryOf(over: Partial<WorkflowInventory> = {}): WorkflowInventory {
  return {
    list: LIST,
    cards: [],
    summarise: () => '53 KSampler: steps=8, seed=1',
    fields: () => [
      { node: '53', classType: 'KSampler', field: 'steps', value: 8, kind: 'number' },
      { node: '276', classType: 'LoadLora', field: 'lora_name', value: 'a.safetensors', kind: 'text' },
    ],
    facts: () => Promise.resolve(FACTS),
    warnings: () => [],
    overridden: () => false,
    options: () => Promise.resolve(undefined),
    plan: (key, changes, facts) => ({
      file: `${key}.json`,
      ...planWorkflowPatch(GRAPH, changes, new Map((facts ?? []).map(fact => [`${fact.node}.${fact.field}`, fact]))),
      warnings: [],
    }),
    ...over,
  }
}

/** One request with the model a test fake answers on. */
function ask(text: string, extra: Partial<ImagineChatRequest> = {}): ImagineChatRequest {
  return { text, model: MODEL, ...extra }
}

test('a sentence becomes the run the action table knows', async () => {
  const host = hostSaying(JSON.stringify({
    reply: 'A twelve-second clip of the photo.',
    intents: [{ action: 'video', prompt: 'a cat walks across the table', source: 'cat.png', seconds: 12 }],
  }))
  const answer = await readImagineChat(host, ask('anima questa foto per dodici secondi', {
    staged: [{ name: 'cat.png', kind: 'image' }],
  }), inventoryOf())
  assert.equal(answer.read, true)
  assert.equal(answer.intents.length, 1)
  assert.equal(answer.intents[0]?.action, 'video')
  assert.equal(answer.intents[0]?.source, 'cat.png')
  // Twelve seconds is off the single-clip rungs and becomes a chain at the
  // same length, not the ten-second clip it used to fall back to.
  assert.equal(answer.intents[0]?.seconds, 12)
  assert.match(answer.reply, /twelve-second/)
})

test('every action the chat may queue has its own bullet, compose and custom included', async () => {
  const host = hostSaying(JSON.stringify({ reply: 'ok', intents: [] }))
  await readImagineChat(host, ask('ciao'), inventoryOf())
  const instruction = host.prompts[0] ?? ''
  for (const action of CHAT_ACTIONS) {
    // scanFrame is the half of «Recreate video» that stops for a click; the
    // written lane deliberately queues the whole recipe instead.
    if (action === 'scanFrame') continue
    assert.ok(instruction.includes(`- ${action}:`), `the instruction has no line for ${action}`)
  }
  // The durations in the prompt are the studio's own ceilings, not older copies.
  assert.ok(instruction.includes(`20-${String(MAX_STORY_SECONDS)} seconds`), 'the story length is not the chain ceiling')
  assert.ok(instruction.includes(`${String(MUSIC_MIN_SECONDS)}-${String(MUSIC_MAX_SECONDS)}`), 'the music length is not the graph’s range')
})

test('the workflow gateway stays shut when the sentence is not about a graph', async () => {
  const host = hostSaying(JSON.stringify({
    reply: 'Here is the photo.',
    workflow: 'generate',
    intents: [{ action: 'generate', prompt: 'a red bicycle' }],
  }))
  const answer = await readImagineChat(host, ask('fammi una foto di una bici rossa'), inventoryOf())
  assert.equal(host.prompts.length, 1, 'a second pass ran for an ordinary request')
  assert.equal(answer.proposal, undefined)
  assert.equal(answer.intents.length, 1)
})

test('an explicit request about a graph runs the second pass and keeps the intents', async () => {
  const host = hostSaying(
    JSON.stringify({
      reply: 'I will change it.',
      workflow: 'generate',
      // The prompt is left to the sentence on purpose: the runs of the first
      // pass keep the same fixes they get without a proposal.
      intents: [{ action: 'generate', prompt: '' }],
    }),
    JSON.stringify({ reply: 'Done.', changes: [{ node: '53', field: 'steps', value: 20 }] }),
  )
  const answer = await readImagineChat(host, ask('cambia a 20 gli step del workflow di generazione, e intanto fammi un faro'), inventoryOf())
  assert.equal(host.prompts.length, 2)
  assert.equal(answer.proposal?.key, 'generate')
  assert.deepEqual(answer.proposal?.diff.map(row => [row.node, row.field, row.to]), [['53', 'steps', 20]])
  // The run the same sentence asked for is not thrown away for the graph, and
  // an empty prompt takes the line the user wrote.
  assert.deepEqual(answer.intents.map(intent => intent.action), ['generate'])
  assert.match(answer.intents[0]?.prompt ?? '', /cambia a 20 gli step/)
  const second = host.prompts[1] ?? ''
  assert.ok(second.includes('range 1..100'), 'the second pass was not told the number’s bounds')
  assert.ok(second.includes('a.safetensors'), 'the second pass was not told the combo’s values')
})

test('a value outside the closed list or the bounds is refused, not proposed', async () => {
  const host = hostSaying(
    JSON.stringify({ reply: 'Sure.', workflow: 'generate' }),
    JSON.stringify({
      reply: 'Here it is.',
      changes: [
        { node: '276', field: 'lora_name', value: 'invented.safetensors' },
        { node: '53', field: 'steps', value: 1000 },
      ],
    }),
  )
  const answer = await readImagineChat(host, ask('metti la lora invented e porta gli step a 1000 nel workflow'), inventoryOf())
  assert.equal(answer.proposal, undefined)
  assert.equal(answer.intents.length, 0)
  assert.match(answer.reply, /invented\.safetensors/)
  assert.match(answer.reply, /1000/)
})

test('a measure off the grid is moved onto a valid multiple', async () => {
  const offGrid: readonly WorkflowFieldFact[] = [
    { node: '53', field: 'steps', kind: 'number', min: 1, max: 4096, step: 8 },
  ]
  const host = hostSaying(
    JSON.stringify({ reply: 'Ok.', workflow: 'generate' }),
    JSON.stringify({ reply: 'Set.', changes: [{ node: '53', field: 'steps', value: 1003 }] }),
  )
  const answer = await readImagineChat(host, ask('porta gli step del workflow a 1003'), inventoryOf({ facts: () => Promise.resolve(offGrid) }))
  assert.equal(answer.proposal?.diff[0]?.to, 1000)
})

test('a personal card runs as custom, with its own inputs, and an unknown one is refused', async () => {
  const inventory = inventoryOf({ cards: [CARD] })
  const host = hostSaying(JSON.stringify({
    reply: 'Running the lookbook.',
    intents: [{
      action: 'custom',
      prompt: 'a red coat',
      customWorkflowId: CARD.id,
      customFields: { '276.title': 'Red coat' },
    }],
  }))
  const answer = await readImagineChat(host, ask('usa la card Lookbook e disegna il cappotto rosso'), inventory)
  assert.equal(answer.intents.length, 1)
  assert.equal(answer.intents[0]?.customWorkflowId, CARD.id)
  assert.deepEqual(answer.intents[0]?.customFields, { '276.title': 'Red coat' })

  const missing = hostSaying(JSON.stringify({
    reply: 'Running it.',
    intents: [{ action: 'custom', prompt: 'x', customWorkflowId: 'not-a-card' }],
  }))
  const refused = await readImagineChat(missing, ask('usa la card che non esiste'), inventoryOf({ cards: [CARD] }))
  assert.equal(refused.intents.length, 0)
  assert.match(refused.reply, /not-a-card/)
})

test('a run whose graph is not configured is said, not queued', async () => {
  const host = hostSaying(JSON.stringify({
    reply: 'Composing the two photos.',
    intents: [{ action: 'compose', prompt: 'the red dress', source: 'a.png', reference: 'b.png' }],
  }))
  const answer = await readImagineChat(host, ask('metti questo vestito su questa persona', {
    staged: [{ name: 'a.png', kind: 'image' }, { name: 'b.png', kind: 'image' }],
  }), inventoryOf({ list: LIST.filter(entry => entry.run === 'generate') }))
  assert.equal(answer.intents.length, 0)
  assert.match(answer.reply, /compose/)
})

test('a duration past the chain’s ceiling is the ceiling, and the reply says so', async () => {
  const host = hostSaying(JSON.stringify({
    reply: 'A five-minute story.',
    intents: [{ action: 'story', prompt: 'a long walk', seconds: 400 }],
  }))
  const answer = await readImagineChat(host, ask('fammi un video di quattrocento secondi'), inventoryOf())
  assert.equal(answer.intents[0]?.seconds, MAX_STORY_SECONDS)
  assert.match(answer.reply, new RegExp(String(MAX_STORY_SECONDS)))
})

test('a song below the writer’s floor is raised to it', async () => {
  const host = hostSaying(JSON.stringify({
    reply: 'A short song.',
    intents: [{ action: 'music', prompt: 'a folk song', lyrics: 'la la', seconds: 10 }],
  }))
  const answer = await readImagineChat(host, ask('fammi una canzone di dieci secondi'), inventoryOf())
  assert.equal(answer.intents[0]?.seconds, MUSIC_MIN_SECONDS)
})

test('the quality pill, the upscale target and a precise edit travel as intents', async () => {
  const host = hostSaying(JSON.stringify({
    reply: 'Three runs.',
    intents: [
      { action: 'generate', prompt: 'a portrait', quality: 'high' },
      { action: 'upscale', prompt: '', source: 'photo.png', upscaleTo: 1440 },
      { action: 'remix', prompt: 'make the jacket leather', source: 'photo.png', region: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } },
    ],
  }))
  const answer = await readImagineChat(host, ask('alta qualità, poi upscale a 1440, e cambia solo la giacca'), inventoryOf({
    list: [...LIST, { key: 'upscale-image', label: 'image upscale', file: 'up.json', run: 'upscaleImage' }, { key: 'edit-region', label: 'precise edit', file: 'r.json', run: 'editRegion' }],
  }), undefined)
  assert.equal(answer.intents[0]?.quality, 'high')
  assert.equal(answer.intents[1]?.upscaleTo, 1440)
  assert.deepEqual(answer.intents[2]?.region, { x: 0.1, y: 0.2, w: 0.3, h: 0.4 })
})

test('a precise edit zone outside the photo is dropped, not sent', async () => {
  const host = hostSaying(JSON.stringify({
    reply: 'Editing the zone.',
    intents: [{ action: 'remix', prompt: 'sharpen it', source: 'photo.png', region: { x: 0.8, y: 0.2, w: 0.5, h: 0.4 } }],
  }))
  const answer = await readImagineChat(host, ask('cambia la zona in alto a destra'), inventoryOf())
  assert.equal(answer.intents[0]?.region, undefined)
})

test('the reading is told when a workflow applies, and which cards it may run', async () => {
  const host = hostSaying(JSON.stringify({ reply: 'ok', intents: [] }))
  await readImagineChat(host, ask('ciao'), inventoryOf({ cards: [CARD] }))
  const instruction = host.prompts[0] ?? ''
  assert.ok(
    instruction.includes('when to use it: Draw a new photo from a sentence.'),
    'the workflow description never reached the reading',
  )
  assert.ok(instruction.includes(CARD.id), 'the card id never reached the reading')
  assert.ok(instruction.includes('Lookbook'), 'the card title never reached the reading')
  assert.ok(instruction.includes('276.title'), 'the card inputs never reached the reading')
})

test('a line that removes writing goes to the eraser, with the box the grounding found', async () => {
  const host = hostWithVision(
    'A woman holding a red handbag, a small white caption in the lower left.',
    '{"found": true, "box": [60, 820, 420, 920]}',
    JSON.stringify({
      reply: 'Taking the writing out.',
      // The reading called it an edit: the user's words are the fact.
      intents: [{ action: 'remix', prompt: 'remove the writing at the bottom', source: 'photo.png' }],
    }),
  )
  const answer = await readImagineChat(host, ask('togli la scritta in basso', {
    staged: [{ name: 'photo.png', kind: 'image' }],
    eraseTool: true,
  }), inventoryOf({ list: [...LIST, { key: 'edit-region', label: 'precise edit', file: 'r.json', run: 'editRegion' }] }), '/tmp/gallery')
  assert.equal(answer.intents.length, 1)
  assert.equal(answer.intents[0]?.action, 'erase')
  // The box is the model's, grown on every side before the mask is painted.
  const region = answer.intents[0]?.region
  assert.ok(region !== undefined)
  assert.ok(region.x < 0.06 && region.y < 0.82, 'the box was not grown')
  assert.ok(region.x + region.w > 0.42 && region.y + region.h > 0.92, 'the box was not grown on the far side')
  // The grounding question carried the sight of the photo, so "the writing"
  // could be matched to the caption the picture really contains.
  assert.ok(host.visionPrompts.some(prompt => prompt.includes('A woman holding a red handbag')), 'the description never reached the grounding')
  assert.ok(host.visionPrompts.some(prompt => prompt.includes('remove the writing at the bottom')), 'the target never reached the grounding')
})

test('an eraser with the plugin off is said, not queued', async () => {
  const host = hostSaying(JSON.stringify({
    reply: 'Erasing it.',
    intents: [{ action: 'erase', prompt: '', source: 'photo.png', target: 'the watermark' }],
  }))
  const answer = await readImagineChat(host, ask('togli il watermark', {
    staged: [{ name: 'photo.png', kind: 'image' }],
    eraseTool: false,
  }), inventoryOf(), '/tmp/gallery')
  assert.equal(answer.intents.length, 0)
  assert.match(answer.reply, /non è attivo/)
})

test('a named thing the grounding cannot find is said, and the edit falls back to the whole photo', async () => {
  const host = hostWithVision(
    'A woman in a grey coat, no bag in the picture.',
    '{"found": false}',
    JSON.stringify({
      reply: 'Making the coat leather.',
      intents: [{ action: 'remix', prompt: 'make the bag leather', source: 'photo.png', target: 'the leather bag' }],
    }),
  )
  const answer = await readImagineChat(host, ask('rendi di pelle la borsa', {
    staged: [{ name: 'photo.png', kind: 'image' }],
  }), inventoryOf({
    list: [...LIST, { key: 'edit-region', label: 'precise edit', file: 'r.json', run: 'editRegion' }],
  }), '/tmp/gallery')
  assert.equal(answer.intents[0]?.action, 'remix')
  assert.equal(answer.intents[0]?.region, undefined, 'a zone was invented')
  assert.match(answer.reply, /Non sono riuscito a trovare/)
  assert.match(answer.reply, /intera foto|whole photo/)
})

test('a track laid over a clip is an intent of its own, and the chat can add it when the reading is silent', async () => {
  const host = hostSaying(JSON.stringify({
    reply: 'Laying the track over it.',
    intents: [{ action: 'addAudio', prompt: '', source: 'clip.mp4', song: 'song.mp3' }],
  }))
  const answer = await readImagineChat(host, ask('unisci questa canzone a questo video', {
    staged: [{ name: 'clip.mp4', kind: 'video' }, { name: 'song.mp3', kind: 'audio' }],
  }), inventoryOf())
  assert.equal(answer.intents[0]?.action, 'addAudio')
  assert.equal(answer.intents[0]?.song, 'song.mp3')

  // The reading answered in prose only: the files in the chat are the request.
  const silent = hostSaying(JSON.stringify({ reply: 'Sure.', intents: [] }))
  const fallback = await readImagineChat(silent, ask('metti la traccia audio sul video', {
    staged: [{ name: 'clip.mp4', kind: 'video' }, { name: 'song.mp3', kind: 'audio' }],
  }), inventoryOf())
  assert.equal(fallback.intents.length, 1)
  assert.equal(fallback.intents[0]?.action, 'addAudio')
  assert.equal(fallback.intents[0]?.source, 'clip.mp4')
})

test('a precise edit no longer forces a studio format on the photo', async () => {
  const host = hostSaying(JSON.stringify({
    reply: 'Editing the jacket.',
    // The reading proposes a ratio; without the user naming one it is dropped.
    intents: [{ action: 'remix', prompt: 'make the jacket leather', source: 'photo.png', aspect: '9:16', resolution: '1080p' }],
  }))
  const answer = await readImagineChat(host, ask('rendi di pelle la giacca', {
    staged: [{ name: 'photo.png', kind: 'image' }],
  }), inventoryOf({
    list: [...LIST, { key: 'edit-region', label: 'precise edit', file: 'r.json', run: 'editRegion' }],
  }))
  assert.equal(answer.intents[0]?.action, 'remix')
  assert.equal(answer.intents[0]?.aspect, undefined, 'the photo was given a studio shape it did not ask for')
  assert.equal(answer.intents[0]?.resolution, undefined)
})

test('a ratio the user really names still travels with the edit', async () => {
  const host = hostSaying(JSON.stringify({
    reply: 'Squaring it.',
    intents: [{ action: 'remix', prompt: 'make it square', source: 'photo.png' }],
  }))
  const answer = await readImagineChat(host, ask('falla quadrata', {
    staged: [{ name: 'photo.png', kind: 'image' }],
  }), inventoryOf({
    list: [...LIST, { key: 'edit-region', label: 'precise edit', file: 'r.json', run: 'editRegion' }],
  }))
  assert.equal(answer.intents[0]?.aspect, '1:1')
})

test('the closed list is filtered by the sentence, and the current value is always shown', async () => {
  const options = Array.from({ length: 60 }, (_value, index) => `lora_${String(index).padStart(2, '0')}.safetensors`)
  const facts: readonly WorkflowFieldFact[] = [
    { node: '276', field: 'lora_name', kind: 'combo', options },
  ]
  const fields = [
    { node: '276', classType: 'LoadLora', field: 'lora_name', value: 'lora_00.safetensors', kind: 'text' as const },
  ]
  const host = hostSaying(
    JSON.stringify({ reply: 'Sure.', workflow: 'generate' }),
    JSON.stringify({ reply: 'Set.', changes: [{ node: '276', field: 'lora_name', value: 'lora_52.safetensors' }] }),
  )
  const answer = await readImagineChat(host, ask('metti la lora_52 nel workflow di generazione'), inventoryOf({
    fields: () => fields,
    facts: () => Promise.resolve(facts),
  }))
  assert.equal(answer.proposal?.diff[0]?.to, 'lora_52.safetensors')
  const second = host.prompts[1] ?? ''
  assert.ok(second.includes('lora_52.safetensors'), 'the value the sentence named was not shown')
  assert.ok(second.includes('lora_00.safetensors'), 'the value the input holds now was not shown')
  // The list is not the first forty any more: a value past them is there.
  assert.ok(!second.includes('lora_39.safetensors'), 'unrelated values crowded the list')
})

test('a removal of writing is still the eraser when the reading answers in prose only', async () => {
  const host = hostWithVision(
    'A poster with the word OPEN printed across the middle.',
    '{"found": true, "box": [200, 400, 800, 520]}',
    JSON.stringify({ reply: 'Sure.', intents: [] }),
  )
  const answer = await readImagineChat(host, ask('togli la scritta OPEN dal poster', {
    staged: [{ name: 'poster.png', kind: 'image' }],
    eraseTool: true,
  }), inventoryOf({ list: [...LIST, { key: 'edit-region', label: 'precise edit', file: 'r.json', run: 'editRegion' }] }), '/tmp/gallery')
  assert.equal(answer.intents.length, 1)
  assert.equal(answer.intents[0]?.action, 'erase')
  assert.equal(answer.intents[0]?.source, 'poster.png')
  assert.ok(answer.intents[0]?.region !== undefined, 'the eraser ran without a zone')
})

test('a zone the user marked is still erased when the thing cannot be grounded by name', async () => {
  const host = hostWithVision(
    'A plain wall with a small tag in the corner.',
    '{"found": false}',
    JSON.stringify({
      reply: 'Erasing the painted zone.',
      intents: [{ action: 'erase', prompt: '', source: 'wall.png', target: 'the tag', region: { x: 0.7, y: 0.1, w: 0.2, h: 0.15 } }],
    }),
  )
  const answer = await readImagineChat(host, ask('togli quello che ho segnato', {
    staged: [{ name: 'wall.png', kind: 'image' }],
    eraseTool: true,
  }), inventoryOf(), '/tmp/gallery')
  assert.equal(answer.intents.length, 1)
  assert.equal(answer.intents[0]?.action, 'erase')
  assert.deepEqual(answer.intents[0]?.region, { x: 0.7, y: 0.1, w: 0.2, h: 0.15 })
  assert.doesNotMatch(answer.reply, /Non ho trovato/)
})

test('the whole conversation reaches the reading, not only its last eight messages', async () => {
  const history = Array.from({ length: 14 }, (_value, index) => ({
    role: index % 2 === 0 ? 'user' as const : 'assistant' as const,
    text: `turno numero ${String(index)}`,
  }))
  const host = hostSaying(JSON.stringify({ reply: 'ok', intents: [] }))
  await readImagineChat(host, ask('e adesso?', { history }), inventoryOf())
  const instruction = host.prompts[0] ?? ''
  assert.ok(instruction.includes('turno numero 0'), 'the oldest message was dropped')
  assert.ok(instruction.includes('turno numero 13'), 'the newest message was dropped')
  assert.doesNotMatch(instruction, /left out/)
  const fitted = fitHistory(Array.from({ length: 20 }, () => ({
    role: 'user' as const, text: 'x'.repeat(20_000),
  })))
  assert.ok(fitted.dropped > 0, 'a conversation over the budget kept everything')
})

/** A card with a look title and a pose batch, as the Lookbook is built. */
const LOOKBOOK: WorkflowCard = {
  id: 'lookbook-card',
  title: 'Lookbook',
  description: 'Le foto del lookbook: titolo e posa dal catalogo.',
  promptNodeId: '276',
  promptField: 'title',
  inputs: [
    { node: '276', field: 'title', label: 'Titolo look', kind: 'combo', value: 'CARABINIERA' },
    { node: '276', field: 'pose', label: 'Posa', kind: 'combo' },
  ],
  batchControl: { node: '276', field: 'pose' },
  values: { '276.title': 'CARABINIERA', '276.pose': '(nessuna posa)' },
  options: {
    '276.title': ['2B NIER CON VISOR MASCHERA', 'CARABINIERA'],
    '276.pose': ['(nessuna posa)', 'A - IN PIEDI', 'B - SDRAIATA'],
  },
}

test('all the poses of a card reuse the look title the project already made', async () => {
  const host = hostSaying(JSON.stringify({
    reply: 'Rigenero tutte le pose.',
    intents: [{ action: 'custom', prompt: '', customWorkflowId: LOOKBOOK.id, batchAll: true }],
  }))
  const answer = await readImagineChat(host, ask('rigenera tutte le pose', {
    recent: [{
      name: 'pose-a.png',
      kind: 'image',
      made: {
        action: 'custom',
        prompt: '',
        customWorkflowId: LOOKBOOK.id,
        card: 'Lookbook',
        customFields: { '276.title': '2B NIER CON VISOR MASCHERA', '276.pose': 'A - IN PIEDI' },
      },
    }],
  }), inventoryOf({ cards: [LOOKBOOK] }))
  assert.equal(answer.intents.length, 2)
  assert.deepEqual(answer.intents.map(intent => intent.customFields), [
    { '276.title': '2B NIER CON VISOR MASCHERA', '276.pose': 'A - IN PIEDI' },
    { '276.title': '2B NIER CON VISOR MASCHERA', '276.pose': 'B - SDRAIATA' },
  ])
  assert.ok(answer.intents.every(intent => intent.batchAll === undefined))
})

test('a model that lists only a few poses for "all the poses" still gets every pose once', async () => {
  const host = hostSaying(JSON.stringify({
    reply: 'Tutte le pose.',
    intents: [
      { action: 'custom', prompt: '', customWorkflowId: LOOKBOOK.id, customFields: { '276.title': '2B NIER CON VISOR MASCHERA', '276.pose': 'A - IN PIEDI' } },
      { action: 'custom', prompt: '', customWorkflowId: LOOKBOOK.id, customFields: { '276.title': '2B NIER CON VISOR MASCHERA', '276.pose': 'B - SDRAIATA' } },
    ],
  }))
  const answer = await readImagineChat(host, ask('rigenera tutte le pose'), inventoryOf({ cards: [LOOKBOOK] }))
  assert.deepEqual(answer.intents.map(intent => intent.customFields?.['276.pose']), ['A - IN PIEDI', 'B - SDRAIATA'])
  assert.ok(answer.intents.every(intent => intent.customFields?.['276.title'] === '2B NIER CON VISOR MASCHERA'))
})

test('one wrong newest file does not change the look inherited for all the poses', async () => {
  const host = hostSaying(JSON.stringify({
    reply: 'Rigenero tutte le pose.',
    intents: [{ action: 'custom', prompt: '', customWorkflowId: LOOKBOOK.id, batchAll: true }],
  }))
  const made = (name: string, title: string, pose: string) => ({
    name,
    kind: 'image' as const,
    made: {
      action: 'custom' as const,
      prompt: '',
      customWorkflowId: LOOKBOOK.id,
      card: 'Lookbook',
      customFields: { '276.title': title, '276.pose': pose },
    },
  })
  const answer = await readImagineChat(host, ask('rigenera tutte le pose', {
    recent: [
      made('wrong-newest.png', 'CARABINIERA', '(nessuna posa)'),
      made('pose-a.png', '2B NIER CON VISOR MASCHERA', 'A - IN PIEDI'),
      made('pose-b.png', '2B NIER CON VISOR MASCHERA', 'B - SDRAIATA'),
    ],
  }), inventoryOf({ cards: [LOOKBOOK] }))
  assert.equal(answer.intents.length, 2)
  assert.ok(answer.intents.every(intent => intent.customFields?.['276.title'] === '2B NIER CON VISOR MASCHERA'))
  assert.ok(answer.intents.every(intent => intent.prompt === ''), 'the sentence prompt must not overwrite the look title')
})

test('on a tie the photo the user staged gives the look, not the board\'s newest', async () => {
  const host = hostSaying(JSON.stringify({
    reply: 'Rigenero tutte le pose.',
    intents: [{ action: 'custom', prompt: '', customWorkflowId: LOOKBOOK.id, batchAll: true }],
  }))
  const made = (name: string, title: string) => ({
    name,
    kind: 'image' as const,
    made: { action: 'custom' as const, prompt: '', customWorkflowId: LOOKBOOK.id, customFields: { '276.title': title } },
  })
  const answer = await readImagineChat(host, ask('rigenera tutte le pose', {
    staged: [made('staged.png', '2B NIER CON VISOR MASCHERA')],
    recent: [made('newest.png', 'CARABINIERA')],
  }), inventoryOf({ cards: [LOOKBOOK] }))
  assert.equal(answer.intents.length, 2)
  assert.ok(answer.intents.every(intent => intent.customFields?.['276.title'] === '2B NIER CON VISOR MASCHERA'))
})

test('a card value is copied from its list: missing or invented ones are refused, never defaulted', async () => {
  const missing = hostSaying(JSON.stringify({
    reply: 'Fatto.',
    intents: [{ action: 'custom', prompt: '', customWorkflowId: LOOKBOOK.id, batchAll: true }],
  }))
  const refused = await readImagineChat(missing, ask('rigenera tutte le pose'), inventoryOf({ cards: [LOOKBOOK] }))
  assert.equal(refused.intents.length, 0)
  assert.match(refused.reply, /Titolo look/)
  const invented = hostSaying(JSON.stringify({
    reply: 'Fatto.',
    intents: [{
      action: 'custom', prompt: '', customWorkflowId: LOOKBOOK.id,
      customFields: { '276.title': 'INVENTATO', '276.pose': 'A - IN PIEDI' },
    }],
  }))
  const answer = await readImagineChat(invented, ask('genera una posa inventata'), inventoryOf({ cards: [LOOKBOOK] }))
  assert.equal(answer.intents.length, 0)
  assert.match(answer.reply, /INVENTATO/)
})

test('the reading sees a card\'s closed values, its graph default and its batch control', async () => {
  const host = hostSaying(JSON.stringify({ reply: 'ok', intents: [] }))
  await readImagineChat(host, ask('ciao'), inventoryOf({ cards: [LOOKBOOK] }))
  const instruction = host.prompts[0] ?? ''
  assert.ok(instruction.includes('2B NIER CON VISOR MASCHERA'))
  assert.ok(instruction.includes('in the graph now: "CARABINIERA"'))
  assert.ok(instruction.includes('batch control'))
  assert.ok(instruction.includes('"batchAll": true'))
})

test('a reading that queues runs without prose still leaves a sentence in the chat', async () => {
  const host = hostSaying(JSON.stringify({
    reply: '',
    intents: [{ action: 'generate', prompt: 'un faro al tramonto' }],
  }))
  const answer = await readImagineChat(host, ask('un faro al tramonto'), inventoryOf())
  assert.ok(answer.reply.trim().length > 0)
})
