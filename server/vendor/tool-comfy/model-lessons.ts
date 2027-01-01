/**
 * Lessons the studio learns from its own checks, and the guide a prompt
 * writer reads before trying again.
 *
 * The source is a verdict, never the model's own words: an edit that failed
 * on a checked item (written text lost, the change did not land, an unrequested
 * change) counts a fault for that item. A lesson is shown to the model only
 * after the same fault was seen twice; three clean checks in a row retire it.
 * The state is filed beside the studio's other per-file records and survives
 * restarts. Nothing here throws: a lesson that cannot be stored costs the next
 * prompt one hint, never a run.
 * @module tool-comfy/model-lessons
 */

import { readFile } from 'node:fs/promises'
import { serialized, writeFileAtomic } from '../atomic-write/index.ts'
import { dataPath } from '../home-paths/index.ts'
import { explicitLabels } from './explicitness.ts'
import type { EditVerdict } from './edit-verify.ts'
import type { PreserveItem } from './edit-spec.ts'

/** One kind of fault a verdict can show. */
export type EditDefect =
  | 'identical'
  | 'change-not-landed'
  | 'text-lost'
  | 'subjects-changed'
  | 'framing-changed'
  | 'style-changed'
  | 'format-changed'
  | 'element-missing'
  | 'unrequested-added'
  | 'unrequested-explicit'

/** Every kind the verdict can show, in the order lessons are listed. */
export const EDIT_DEFECTS: readonly EditDefect[] = [
  'identical',
  'change-not-landed',
  'text-lost',
  'subjects-changed',
  'framing-changed',
  'style-changed',
  'format-changed',
  'element-missing',
  'unrequested-added',
  'unrequested-explicit',
]

/** How many times a fault has to be seen before it becomes a lesson. */
export const LESSON_PROMOTE_AT = 2

/** How many clean checks in a row retire an active lesson. */
export const LESSON_RETIRE_AT = 3

/** A fault unseen for this long restarts its count. */
const LESSON_WINDOW_MS = 30 * 24 * 60 * 60 * 1000

/** How many lessons are kept; the most recently seen survive. */
const MAX_LESSONS = 40

/** What one lesson says to the model, written from the checked fault. */
const LESSON_TEXT: Readonly<Record<EditDefect, string>> = {
  'identical': 'an edit came back identical to its source: never repeat the same wording; change the wording, the target or the zone',
  'change-not-landed': 'the requested change did not appear: name the one thing to change and where it is; never run the same prompt twice',
  'text-lost': 'edits here lose written text: name the lettering that has to stay, or work on a zone, instead of redrawing the whole photo',
  'subjects-changed': 'edits here alter a subject that had to stay: change only the requested element and name the subject to preserve',
  'framing-changed': 'edits here change the framing: keep the photo\'s own crop and do not ask for a new frame shape the user did not ask for',
  'style-changed': 'edits here change the style: keep the source\'s style and change only what was asked',
  'format-changed': 'edits here change the frame shape: never add an aspect or a resolution the user did not ask for',
  'element-missing': 'edits here lose an element of the source (text, a logo, an object): name what must stay, or work on a zone',
  'unrequested-added': 'edits here add what the user did not ask for: describe only the requested change',
  'unrequested-explicit': 'an edit carried nudity or explicit content nobody asked for: keep the change modest, say what stays, and never widen the content',
}

/** One lesson on disk. */
export interface LessonEntry {
  /** The fault's kind. */
  readonly key: EditDefect
  /** How many checks showed the fault. */
  readonly fails: number
  /** Clean checks in a row since the last time the fault showed. */
  readonly clean: number
  /** Whether the lesson is shown to the model. */
  readonly active: boolean
  /** When the fault or the clean run was last seen, in epoch milliseconds. */
  readonly updatedAt: number
}

interface LessonFile {
  readonly lessons: readonly LessonEntry[]
}

/** Where the lessons are filed. */
export function editLessonsPath(): string {
  return dataPath('comfy', 'edit-lessons.json')
}

/** The preserved item each fault belongs to, for the per-item check. */
const PRESERVE_DEFECTS: readonly (readonly [PreserveItem, EditDefect])[] = [
  ['text', 'text-lost'],
  ['subjects', 'subjects-changed'],
  ['framing', 'framing-changed'],
  ['style', 'style-changed'],
  ['format', 'format-changed'],
]

/**
 * The faults one verdict shows, read from the check's own fields.
 * @param verdict - what the vision check answered.
 * @returns the fault kinds present in this verdict.
 */
export function defectsOf(verdict: EditVerdict): readonly EditDefect[] {
  const found: EditDefect[] = []
  if (verdict.identicalToSource) found.push('identical')
  else if (verdict.requestedChangeDone === false) found.push('change-not-landed')
  for (const [item, defect] of PRESERVE_DEFECTS) {
    if (verdict.preservedOk[item] === false) found.push(defect)
  }
  if (verdict.missing.length > 0) found.push('element-missing')
  if (verdict.unrequestedChanges.length > 0) {
    const explicit = explicitLabels(verdict.unrequestedChanges.join('. ')).length > 0
    found.push(explicit ? 'unrequested-explicit' : 'unrequested-added')
  }
  return found
}

/** Read the entries from disk, dropping anything that is not a lesson. */
async function readEntries(): Promise<LessonEntry[]> {
  try {
    const parsed: unknown = JSON.parse(await readFile(editLessonsPath(), 'utf8'))
    if (typeof parsed !== 'object' || parsed === null) return []
    const entries = (parsed as { lessons?: unknown }).lessons
    if (!Array.isArray(entries)) return []
    const kept: LessonEntry[] = []
    for (const entry of entries) {
      if (typeof entry !== 'object' || entry === null) continue
      const record = entry as Record<string, unknown>
      const key = record['key']
      if (typeof key !== 'string' || !(EDIT_DEFECTS as readonly string[]).includes(key)) continue
      kept.push({
        key: key as EditDefect,
        fails: typeof record['fails'] === 'number' && Number.isFinite(record['fails']) ? Math.max(0, Math.floor(record['fails'])) : 0,
        clean: typeof record['clean'] === 'number' && Number.isFinite(record['clean']) ? Math.max(0, Math.floor(record['clean'])) : 0,
        active: record['active'] === true,
        updatedAt: typeof record['updatedAt'] === 'number' && Number.isFinite(record['updatedAt']) ? record['updatedAt'] : 0,
      })
    }
    return kept
  } catch {
    return []
  }
}

/**
 * Record one verdict: every fault it shows counts, every clean item counts
 * towards retiring an active lesson. Never throws.
 * @param verdict - the vision check's answer on one edit.
 */
export async function recordEditLessons(verdict: EditVerdict): Promise<void> {
  const present = new Set(defectsOf(verdict))
  const now = Date.now()
  try {
    await serialized(editLessonsPath(), async () => {
      const entries = new Map<EditDefect, LessonEntry>()
      for (const entry of await readEntries()) entries.set(entry.key, entry)
      for (const key of EDIT_DEFECTS) {
        const entry = entries.get(key)
        if (present.has(key)) {
          const stale = entry !== undefined && now - entry.updatedAt > LESSON_WINDOW_MS && !entry.active
          const fails = (entry === undefined || stale ? 0 : entry.fails) + 1
          entries.set(key, {
            key,
            fails,
            clean: 0,
            active: entry?.active === true || fails >= LESSON_PROMOTE_AT,
            updatedAt: now,
          })
          continue
        }
        if (entry === undefined) continue
        if (entry.active) {
          // Clean checks retire an active lesson; its fault count stays for
          // the list while the clean streak grows.
          const clean = entry.clean + 1
          if (clean >= LESSON_RETIRE_AT) entries.delete(key)
          else entries.set(key, { key, fails: entry.fails, clean, active: true, updatedAt: now })
          continue
        }
        // A fault seen once and never confirmed expires unread after the window.
        if (now - entry.updatedAt > LESSON_WINDOW_MS) entries.delete(key)
      }
      const lessons = [...entries.values()]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, MAX_LESSONS)
      const body: LessonFile = { lessons }
      await writeFileAtomic(editLessonsPath(), JSON.stringify(body), { mode: 0o600 })
    })
  } catch {
    // Filed on a best-effort basis; see the module note.
  }
}

/**
 * The active lessons as lines a prompt writer could be given, most frequent
 * fault first. Never throws.
 * @returns the lines; empty when no lesson is active.
 */
export async function activeEditLessons(): Promise<readonly string[]> {
  const entries = (await readEntries()).filter(entry => entry.active)
  return entries
    .sort((a, b) => b.fails - a.fails || b.updatedAt - a.updatedAt)
    .map(entry => LESSON_TEXT[entry.key])
}

/**
 * Everything filed, for the settings page and the tests.
 * @returns the entries as they stand on disk.
 */
export async function editLessonEntries(): Promise<readonly LessonEntry[]> {
  return await readEntries()
}
