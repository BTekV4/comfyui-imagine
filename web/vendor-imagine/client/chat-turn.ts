/**
 * One turn of a project's chat, without the page: what its steps write in the
 * trace, and what its answer leaves in the project. A written line and the
 * answer to an offer go through the same functions, so a run queued by either
 * reaches the project the same way.
 * @module chat-turn
 */

import type { AgentChatAnswer } from '../../../shared/agent-chat.ts'
import type { ImagineChatEvent } from '../../../shared/imagine-chat.ts'
import type { ImagineProject } from '../../../shared/imagine-projects.ts'
import { nextThoughtId, thoughtOf } from './imagine-messages.ts'
import { appendMessage, rememberJob } from './imagine-projects.ts'
import { translate } from './locale-store.ts'
import type { ImagineThought, TraceStore } from './reading-trace.ts'

/**
 * Follow a turn's steps.
 *
 * Thinking arrives one delta at a time and steps arrive whole, so a delta
 * grows the line already open instead of starting a new one: the column shows
 * a paragraph being written, not a stack of syllables.
 * @param trace - the lines the column shows while the turn is read.
 * @param onQueued - told each run the moment the host queues it.
 * @returns what takes each step, and the whole of the thinking so far.
 */
export function watchTurn(trace: Pick<TraceStore, 'set'>, onQueued: (jobId: string) => void): {
  readonly note: (event: ImagineChatEvent) => void
  readonly thinking: () => string
} {
  let thinking = ''
  const note = (event: ImagineChatEvent): void => {
    if (event.kind === 'reasoning') {
      thinking += event.text
      trace.set((thoughts) => {
        const last = thoughts[thoughts.length - 1]
        return last?.kind === 'reasoning'
          ? [...thoughts.slice(0, -1), { id: last.id, kind: 'reasoning', text: last.text + event.text }]
          : [...thoughts, { id: nextThoughtId(), kind: 'reasoning', text: event.text }]
      })
      return
    }
    if (event.step === 'queued' && event.jobId !== undefined) onQueued(event.jobId)
    const thought = thoughtOf(event)
    if (thought !== undefined) trace.set(thoughts => [...thoughts, thought])
  }
  return { note, thinking: () => thinking }
}

/**
 * The trace's last line: what came of the turn, so a reading that has finished
 * does not look like one still running. One that never read the sentence keeps
 * its line — that is the whole reason the trace outlives the answer.
 * @param answer - what the turn came back with.
 * @returns the line.
 */
export function turnEnd(answer: AgentChatAnswer): ImagineThought {
  if (!answer.read) return { id: nextThoughtId(), kind: 'step', text: translate('imagine.thoughtDoneUnread'), keep: true }
  const count = answer.mode === 'agent' ? answer.jobIds.length : answer.intents.length
  return { id: nextThoughtId(), kind: 'step', text: translate('imagine.thoughtDone', { count: String(count) }) }
}

/**
 * Write the reply in the column, with the thinking that led to it folded under
 * it. A turn with no text of its own writes nothing: one that stopped for a
 * confirmation has no reply yet, and writing the thinking alone left an empty
 * assistant bubble in the project (seen in F2, on story and music).
 * @param project - the project as the turn has it.
 * @param reply - the reply.
 * @param thinking - the model's thinking.
 * @param at - when it was answered.
 * @returns the project, and the id of the line written, if any.
 */
export function tellAnswer(project: ImagineProject, reply: string, thinking: string, at: number): {
  readonly project: ImagineProject
  readonly line: string | undefined
} {
  if (reply.trim().length === 0) return { project, line: undefined }
  const line = `a-${String(at)}`
  const thought = thinking.trim()
  return {
    line,
    project: appendMessage(project, {
      id: line, role: 'assistant', text: reply, createdAt: at, ...thought.length === 0 ? {} : { thinking: thought },
    }),
  }
}

/**
 * Write the runs on the line that asked for them: the column draws what each
 * produced under its words.
 * @param project - the project.
 * @param line - the line's id.
 * @param jobIds - the runs.
 * @returns the project with the runs on the line.
 */
export function attachRuns(project: ImagineProject, line: string, jobIds: readonly string[]): ImagineProject {
  if (jobIds.length === 0) return project
  return {
    ...project,
    messages: project.messages.map(message => message.id === line
      ? { ...message, jobIds: [...new Set([...message.jobIds ?? [], ...jobIds])] }
      : message),
  }
}

/**
 * The files a turn made without a job that the project does not list yet.
 * @param project - the project.
 * @param answer - the turn's answer.
 * @returns the names.
 */
export function newFilesOf(project: ImagineProject, answer: AgentChatAnswer): readonly string[] {
  return answer.files.map(file => file.name).filter(name => !project.itemNames.includes(name))
}

/**
 * Take the work an agent turn did into its project: the runs the server queued
 * by itself, on the reply's line when there is one, and the files made without
 * a job. The page's own poll folds the finished runs in.
 * @param project - the project, with the reply already written.
 * @param answer - the turn's answer.
 * @param line - the reply's line.
 * @returns the project as the turn leaves it.
 */
export function adoptAnswer(project: ImagineProject, answer: AgentChatAnswer, line: string | undefined): ImagineProject {
  let next = project
  for (const jobId of answer.jobIds) next = rememberJob(next, jobId)
  if (line !== undefined) next = attachRuns(next, line, answer.jobIds)
  const made = newFilesOf(next, answer)
  return made.length === 0 ? next : { ...next, itemNames: [...next.itemNames, ...made] }
}
