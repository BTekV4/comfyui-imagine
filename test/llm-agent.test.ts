/**
 * The tool-aware model client: the tool calls it reads off a stream, the two
 * message shapes a tool turn needs, and the capabilities it reads from
 * `/v1/models`.
 *
 * The gateway is faked at `fetch`, as the silence tests do; no network, no
 * model.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fakeFetch } from './helpers/fake-fetch.ts'
import type { AgentChatMessage, AgentModelEvent } from '../shared/agent-chat.ts'

const { createLlm } = await import('../server/src/llm.ts')

/** One recorded request: its address and the body it sent. */
interface Call {
  readonly url: string
  readonly body?: string
}

const fake = fakeFetch<Call>((input, init) => ({
  url: String(input),
  body: typeof init?.body === 'string' ? init.body : undefined,
}))

/** A streaming answer made of raw `data:` lines. */
function sse(lines: readonly string[]): Response {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const line of lines) controller.enqueue(encoder.encode(line))
      controller.close()
    },
  })
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

const frame = (delta: unknown, finish?: string): string =>
  `data: ${JSON.stringify({ choices: [{ delta, ...finish === undefined ? {} : { finish_reason: finish } }] })}\n\n`

/** One client over a single fake provider. */
function client() {
  return createLlm(() => ({ fake: { baseURL: 'http://fake' } }), () => undefined)
}

test('a streamed answer carries the text, the reasoning, the tool fragments and the finish reason', async () => {
  fake.answerWith(() => sse([
    frame({ reasoning_content: 'ci penso' }),
    frame({ content: 'Ciao' }),
    frame({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'generate_image', arguments: '' } }] }),
    frame({ tool_calls: [{ index: 0, function: { arguments: '{"prompt":' } }] }),
    frame({ tool_calls: [{ index: 0, function: { arguments: '"x"}' } }] }),
    frame({}, 'tool_calls'),
    'data: [DONE]\n\n',
  ]))
  const events: AgentModelEvent[] = []
  const messages: AgentChatMessage[] = [
    { role: 'system', content: 'sei lo studio' },
    { role: 'user', content: 'una x' },
    { role: 'assistant', content: '', toolCalls: [{ id: 'call_0', name: 'look', arguments: '{}' }] },
    { role: 'tool', content: '{"ok":true}', toolCallId: 'call_0' },
  ]
  for await (const event of client().llm.chat({
    provider: 'fake',
    model: 'm',
    messages,
    tools: [{ type: 'function', function: { name: 'generate_image', description: 'draw', parameters: { type: 'object', properties: {} } } }],
    toolChoice: 'auto',
    parallelToolCalls: false,
  })) events.push(event)

  assert.deepEqual(events.filter(event => event.type === 'reasoning-delta').map(event => event.type === 'reasoning-delta' ? event.text : ''), ['ci penso'])
  assert.deepEqual(events.filter(event => event.type === 'text-delta').map(event => event.type === 'text-delta' ? event.text : ''), ['Ciao'])
  const fragments = events.filter(event => event.type === 'tool-call')
  assert.equal(fragments.length, 3)
  assert.deepEqual(fragments.map(event => event.type === 'tool-call' ? event.arguments ?? '' : ''), ['', '{"prompt":', '"x"}'])
  const finish = events.find(event => event.type === 'finish')
  assert.equal(finish?.type === 'finish' ? finish.reason : undefined, 'tool_calls')

  const body = JSON.parse(fake.calls[0]?.body ?? '{}') as {
    tools?: unknown[]
    tool_choice?: string
    parallel_tool_calls?: boolean
    messages?: Record<string, unknown>[]
  }
  assert.equal(body.tool_choice, 'auto')
  assert.equal(body.parallel_tool_calls, false)
  assert.equal(body.tools?.length, 1)
  assert.equal(body.messages?.[2]?.role, 'assistant')
  assert.deepEqual(body.messages?.[2]?.['tool_calls'], [{ id: 'call_0', type: 'function', function: { name: 'look', arguments: '{}' } }])
  assert.equal(body.messages?.[3]?.role, 'tool')
  assert.equal(body.messages?.[3]?.['tool_call_id'], 'call_0')
})

test('what the gateway declares about tool calling is read from /models', async () => {
  fake.answerWith(call => call.url.endsWith('/models')
    ? new Response(JSON.stringify({
      data: [
        { id: 'with', capabilities: { tool_calling: true, vision: true } },
        { id: 'without', capabilities: { tool_calling: false } },
        { id: 'silent' },
      ],
    }), { status: 200, headers: { 'content-type': 'application/json' } })
    : sse(['data: [DONE]\n\n']))
  const { modelCapabilities } = client()
  assert.deepEqual(await modelCapabilities({ provider: 'fake', model: 'with' }), { toolCalling: true, vision: true })
  assert.deepEqual(await modelCapabilities({ provider: 'fake', model: 'without' }), { toolCalling: false })
  assert.deepEqual(await modelCapabilities({ provider: 'fake', model: 'silent' }), {})
  assert.deepEqual(await modelCapabilities({ provider: 'fake', model: 'unknown' }), {})
})

/** Everything one tool-aware call says over the given raw pieces. */
async function eventsOver(pieces: readonly (string | Uint8Array)[]): Promise<AgentModelEvent[]> {
  const encoder = new TextEncoder()
  fake.answerWith(() => new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      for (const piece of pieces) controller.enqueue(typeof piece === 'string' ? encoder.encode(piece) : piece)
      controller.close()
    },
  }), { status: 200 }))
  const events: AgentModelEvent[] = []
  for await (const event of client().llm.chat({ provider: 'fake', model: 'm', messages: [{ role: 'user', content: 'go' }] })) {
    events.push(event)
  }
  return events
}

/** The words of a list of events, joined. */
const wordsIn = (events: readonly AgentModelEvent[]): string =>
  events.map(event => event.type === 'text-delta' ? event.text : '').join('')

test('a stream that ends without [DONE] and without a newline keeps its last text', async () => {
  const events = await eventsOver([frame({ content: 'uno ' }), frame({ content: 'due' }, 'stop').trimEnd()])
  assert.equal(wordsIn(events), 'uno due')
  assert.deepEqual(events.at(-1), { type: 'finish', reason: 'stop' })
})

test('a stream that ends without a newline keeps the end of a tool call', async () => {
  const events = await eventsOver([
    frame({ tool_calls: [{ index: 0, id: 'call_1', function: { name: 'look', arguments: '{"a":' } }] }),
    frame({ tool_calls: [{ index: 0, function: { arguments: '1}' } }] }).trimEnd(),
  ])
  const written = events.map(event => event.type === 'tool-call' ? event.arguments ?? '' : '').join('')
  assert.deepEqual(JSON.parse(written), { a: 1 })
})

test('a finish reason is read from a frame that carries no delta', async () => {
  const events = await eventsOver([
    frame({ content: 'ciao' }),
    `data: ${JSON.stringify({ choices: [{ finish_reason: 'length' }] })}\n\n`,
    'data: [DONE]\n\n',
  ])
  assert.deepEqual(events.at(-1), { type: 'finish', reason: 'length' })
})

test('a character split between two pieces is read whole, on both surfaces', async () => {
  const bytes = new TextEncoder().encode(frame({ content: 'perché' }).trimEnd())
  // In the middle of the two bytes of the accented letter.
  const cut = bytes.indexOf(0xc3) + 1
  const pieces = [bytes.slice(0, cut), bytes.slice(cut)]
  assert.equal(wordsIn(await eventsOver(pieces)), 'perché')
  let text = ''
  for await (const chunk of client().llm.stream({ provider: 'fake', model: 'm', messages: [{ role: 'user', content: 'go' }] })) text += chunk.text
  assert.equal(text, 'perché')
})
