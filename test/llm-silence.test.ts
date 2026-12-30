/**
 * The one clock on a model call: silence, not a deadline.
 *
 * The passes (story plan, sightings, song caption, project title, swap
 * reading, photo parts, the chat) no longer carry a timeout of their own; the
 * model client gives a call up only when the provider stops sending bytes, and
 * pushes that deadline back on every delta. These tests pin both halves: a
 * provider that keeps streaming is never cut, a provider that goes quiet is.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fakeFetch } from './helpers/fake-fetch.ts'

const { createLlm, MODEL_SILENCE_MS, silenceWindowMs } = await import('../server/src/llm.ts')

/** The signal the client handed to `fetch`, recorded per call. */
interface Call {
  readonly url: string
  readonly signal?: AbortSignal
}

const fake = fakeFetch<Call>((input, init) => ({
  url: String(input),
  signal: (init as { signal?: AbortSignal } | undefined)?.signal,
}))

/** One server-sent frame carrying a text delta. */
function frame(text: string): string {
  return `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`
}

/** An answer the test writes piece by piece, cut by the abort the way the runtime cuts it. */
function heldAnswer(): { readonly response: Response; send(text: string): void } {
  const encoder = new TextEncoder()
  let out: ReadableStreamDefaultController<Uint8Array> | undefined
  const signal = fake.calls[fake.calls.length - 1]?.signal
  const body = new ReadableStream<Uint8Array>({ start(controller) { out = controller } })
  signal?.addEventListener('abort', () => { out?.error(new Error('aborted')) }, { once: true })
  return {
    response: new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
    send: (text) => { out?.enqueue(encoder.encode(text)) },
  }
}

/** The silence window of the provider under test. */
const WINDOW = 60

/** One client stream over a provider with that window, and the answer it reads. */
function open(): { readonly chunks: AsyncIterator<{ readonly text: string }>; send(text: string): void } {
  let answer: ReturnType<typeof heldAnswer> | undefined
  fake.answerWith(() => {
    answer = heldAnswer()
    return answer.response
  })
  const { llm } = createLlm(() => ({ fake: { baseURL: 'http://fake', timeoutMs: WINDOW } }), () => undefined)
  const chunks = llm.stream({ provider: 'fake', model: 'm', messages: [{ role: 'user', content: 'go' }] })[Symbol.asyncIterator]()
  return { chunks, send: (text) => { answer?.send(text) } }
}

/*
 * The clock is the test's own: with real timers a 60 ms window against a 25 ms
 * gap was a race a loaded machine lost. A piece has pushed the deadline back
 * by the time its delta comes out, so time moves only between two deltas.
 */
test('a provider that keeps streaming is not cut at its silence window', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { chunks, send } = open()
  let next = chunks.next()
  let text = ''
  for (const letter of 'abcdefghijkl') {
    // The request has to be out before the first piece can be written.
    while (fake.calls.length === 0) await Promise.resolve()
    await Promise.resolve()
    send(frame(letter))
    const chunk = await next
    text += chunk.done === true ? '' : chunk.value.text
    // One tick short of the window, twelve times over: a deadline on the whole
    // call would have ended this at the second delta.
    t.mock.timers.tick(WINDOW - 1)
    assert.equal(fake.calls[0]?.signal?.aborted, false)
    next = chunks.next()
  }
  send('data: [DONE]\n\n')
  assert.equal((await next).done, true)
  assert.equal(text, 'abcdefghijkl')
})

test('a provider that goes quiet is given up at its silence window', async (t) => {
  // One delta, then nothing at all: the connection is dead, not slow.
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { chunks, send } = open()
  const first = chunks.next()
  while (fake.calls.length === 0) await Promise.resolve()
  await Promise.resolve()
  send(frame('first'))
  await first
  const second = chunks.next()
  t.mock.timers.tick(WINDOW - 1)
  assert.equal(fake.calls[0]?.signal?.aborted, false, 'not before the window')
  t.mock.timers.tick(1)
  assert.equal(fake.calls[0]?.signal?.aborted, true)
  await assert.rejects(second)
})

test('the configured silence window wins, the built-in one is the fallback', () => {
  assert.equal(silenceWindowMs({ baseURL: 'http://x' }), MODEL_SILENCE_MS)
  assert.equal(silenceWindowMs({ baseURL: 'http://x', timeoutMs: 0 }), MODEL_SILENCE_MS)
  assert.equal(silenceWindowMs({ baseURL: 'http://x', timeoutMs: 1_234 }), 1_234)
})
