/**
 * Reading the configured workflows at boot: the file behind each entry, the
 * graph check at the file boundary, and the pins each loaded workflow keeps.
 *
 * Split out of `index.ts` on 2026-11-07; the graphs are still read once, at
 * boot, and every later change reaches them through `workflow-inventory.ts`.
 * @module tool-comfy/workflow-load
 */

import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ComfyError, type ComfyGraph } from '../comfyui/index.ts'
import { customGraphFile, customHighGraphFile, isCustomPath } from './custom-workflows.ts'
import { finite, isPlainObject } from './guards.ts'
import { isHighInputValue, migrateRetiredPika, type HighInput } from './high-inputs.ts'
import { detectRefBranch } from './ref-branch.ts'
import type { WorkflowMap } from './imagine-settings.ts'
import type { LoadedWorkflow, WorkflowConfig, WorkflowExtras } from './index.ts'
import { ALL_WORKFLOW_FIELDS, WORKFLOW_ROWS, type FieldSpec, type WorkflowGraphs } from './workflow-fields.ts'
import { writableOverlay, type WorkflowOverlay } from './workflow-overlay.ts'

/**
 * One configured field as the loaded workflow keeps it, or undefined when the
 * deployment left it out.
 *
 * An object field is read off its members in the table, not off its name:
 * every `text` member is needed (both halves of a pin, a check's probe, both
 * nodes of a chain), the others are kept when present. Until 2026-10-25 the
 * objects were matched by name, and a field not in the list was dropped at
 * load without a word.
 * @param spec - how the field is written.
 * @param value - the configured value.
 * @returns the value to keep, or undefined.
 */
function loadedField(spec: FieldSpec, value: unknown): unknown {
  switch (spec.kind) {
    case 'text':
      return typeof value === 'string' && value.length > 0 ? value : undefined
    case 'string':
      return typeof value === 'string' ? value : undefined
    case 'number':
      return finite(value)
    case 'list': {
      /*
       * The entries the settings page would accept (non-empty strings), as
       * that page validates them: until 2026-11-15 the loader copied any
       * array, so a `voices` list with a number in it reached the RVC check.
       */
      const kept = Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0) : []
      return kept.length > 0 ? kept : undefined
    }
    case 'object': {
      if (!isPlainObject(value)) return undefined
      const loaded: Record<string, unknown> = {}
      for (const [name, member] of Object.entries(spec.members)) {
        const got = loadedField(member, value[name])
        if (got !== undefined) loaded[name] = got
        else if (member.kind === 'text') return undefined
      }
      return loaded
    }
    case 'inputs': {
      // The overrides a run can write; one missing a half or with a value no
      // input takes is dropped, as a half-written pin is.
      const kept = Array.isArray(value)
        ? value.filter((entry): entry is HighInput => isPlainObject(entry)
          && typeof entry.nodeId === 'string' && entry.nodeId.length > 0
          && typeof entry.field === 'string' && entry.field.length > 0
          && isHighInputValue(entry.value))
          .map(entry => ({ nodeId: entry.nodeId, field: entry.field, value: entry.value }))
        : []
      return kept.length > 0 ? kept : undefined
    }
  }
}

/**
 * The file behind a workflow path: `custom:<id>` is a graph the user uploaded
 * (`<data>/custom-workflows/<id>/graph.json`), anything else is a file path.
 * Writes go here too: until 2026-11-07 the settings page wrote to a file named
 * literally `custom:<id>` and every «Apply» on a personal graph failed.
 * @param path - the path as the configuration writes it.
 * @returns the file to read and write.
 * @throws {ComfyError} for a `custom:` path whose id is not one the studio
 *   minted: it is a path segment, and `custom:../x` would leave the folder.
 */
export function workflowFile(path: string): string {
  if (!isCustomPath(path)) return path
  const file = customGraphFile(path)
  if (file === undefined) throw new ComfyError(`workflow ${path} is not a valid custom:<id>`, 'COMFY_SUBMIT_FAILED')
  return file
}

/**
 * One graph file, read and checked at the file boundary.
 *
 * Every node is checked here, so the parameterizing code can address
 * `node.inputs` as the type promises. Shared with the restore path
 * (`workflow-inventory.ts`), which reads the program's file again after the
 * user's copy has been removed: a graph that was edited is not the only one
 * this process can meet, and both have to be refused the same way.
 * @param file - the file to read.
 * @param label - how the failure names it (the `path:` of the config entry).
 * @returns the API-format graph.
 * @throws {ComfyError} when the file cannot be read or is not an API graph.
 */
export function readGraphFile(file: string, label: string = file): ComfyGraph {
  let raw: string
  try {
    raw = readFileSync(file, 'utf8')
  } catch (error: unknown) {
    throw new ComfyError(`cannot read workflow ${label}`, 'COMFY_SUBMIT_FAILED', { cause: error })
  }
  let graph: unknown
  try {
    graph = JSON.parse(raw)
  } catch (error: unknown) {
    throw new ComfyError(`workflow ${label} is not valid JSON`, 'COMFY_SUBMIT_FAILED', { cause: error })
  }
  if (!isPlainObject(graph)) {
    throw new ComfyError(`workflow ${label} is not an API-format graph`, 'COMFY_SUBMIT_FAILED')
  }
  for (const [id, node] of Object.entries(graph)) {
    const entry = node as { class_type?: unknown; inputs?: unknown } | null
    if (typeof entry !== 'object' || entry === null
      || typeof entry.class_type !== 'string'
      || !isPlainObject(entry.inputs)) {
      throw new ComfyError(`workflow ${label} node "${id}" is not an API-format node`, 'COMFY_SUBMIT_FAILED')
    }
  }
  return graph as ComfyGraph
}

/**
 * Load and validate one API-format workflow at plugin activation.
 *
 * The file read is the one the overlay names: in a packaged app that is the
 * user's copy once it exists, and the program's file until then
 * (`workflow-overlay.ts`).
 * @param config - the workflow entry.
 * @param overlay - where this installation reads its graphs from.
 * @returns the graph with the pins the entry configured.
 * @throws {ComfyError} when the file cannot be read or is not an API graph.
 */
function loadWorkflow(config: WorkflowConfig & WorkflowExtras, overlay: WorkflowOverlay, fallback?: RefPins): LoadedWorkflow {
  /*
   * A `custom:<id>` path reads the graph from the workflows the user uploaded,
   * not from the repo: so a `config.yaml` action can point at a personal graph
   * — with its LoRA — without that file joining the tracked ones.
   */
  const source = workflowFile(config.path)
  const graph: ComfyGraph = readGraphFile(overlay.active(source), config.path)
  const loaded: Record<string, unknown> = { graph }
  for (const [field, spec] of Object.entries(ALL_WORKFLOW_FIELDS)) {
    if (field === 'path') continue
    const value = loadedField(spec, (config as unknown as Record<string, unknown>)[field])
    if (value !== undefined) loaded[field] = value
  }
  /*
   * The reference branch of an edit, for a config written before its pins
   * existed (2026-11-18): the graph itself says which loader and encoder are
   * the second photo, and `config.example.yaml` names them for the graphs that
   * ship with the app when an older or edited graph does not show the shape.
   * An explicit pin always wins.
   */
  const imageNodeId = typeof loaded['imageNodeId'] === 'string' ? loaded['imageNodeId'] : undefined
  if (loaded['refImageNodeId'] === undefined) {
    const found = detectRefBranch(graph, imageNodeId) ?? fallback
    if (found?.refImageNodeId !== undefined && graph[found.refImageNodeId] !== undefined) {
      loaded['refImageNodeId'] = found.refImageNodeId
      if (found.refEncodeNodeId !== undefined && graph[found.refEncodeNodeId] !== undefined) {
        loaded['refEncodeNodeId'] = found.refEncodeNodeId
      }
    }
  } else if (loaded['refEncodeNodeId'] === undefined) {
    /* Half a pin (the old demo wrote one in 2026-11-15): the encoder still comes from the graph. */
    const found = detectRefBranch(graph, imageNodeId)
    if (found?.refImageNodeId === loaded['refImageNodeId'] && found.refEncodeNodeId !== undefined) {
      loaded['refEncodeNodeId'] = found.refEncodeNodeId
    }
  }
  return loaded as unknown as LoadedWorkflow
}

/** The reference pins an example entry carries, when both are usable. */
export interface RefPins {
  readonly refImageNodeId?: string
  readonly refEncodeNodeId?: string
}

/** The reference pins of one workflow entry, or undefined when it names none. */
function refPinsOf(entry: Record<string, unknown> | undefined): RefPins | undefined {
  if (entry === undefined) return undefined
  const image = entry['refImageNodeId']
  if (typeof image !== 'string' || image.length === 0) return undefined
  const encode = entry['refEncodeNodeId']
  return {
    refImageNodeId: image,
    ...typeof encode === 'string' && encode.length > 0 ? { refEncodeNodeId: encode } : {},
  }
}

/**
 * Whether two entries point at the same graph file.
 *
 * Only then is an example entry a default for this one: a config aimed at the
 * user's own graph is not an old copy of the shipped one, and taking its pins
 * would write node ids that file may not have.
 * @param live - the configured path.
 * @param example - the example's path.
 * @returns true when both name the same non-virtual file.
 */
function sameGraph(live: unknown, example: unknown): boolean {
  return typeof live === 'string' && typeof example === 'string'
    && !isCustomPath(live) && !isCustomPath(example)
    && resolve(live) === resolve(example)
}

/** A configured workflow entry the example has keys for and the config does not. */
export interface WorkflowGap {
  /** The entry in `config.yaml` (`editImage`). */
  readonly configKey: string
  /** The keys the example sets and the live entry lacks. */
  readonly fields: readonly string[]
}

/**
 * The keys a live config has lost against `config.example.yaml`, one entry per
 * workflow.
 *
 * The point is the pins that arrived with a feature: an old `config.yaml`
 * keeps booting (the schema tolerates absent keys), but the action runs with
 * the graph's saved defaults and the user never learns why. Only entries that
 * point at the same graph as the example are compared: a personal graph is
 * not a stale copy of the shipped one.
 * @param workflows - the composed workflow entries.
 * @param exampleWorkflows - the entries of `config.example.yaml`, anchored the
 *   same way, when the file ships beside the app.
 * @returns the entries with missing keys, in config order.
 */
export function workflowGaps(workflows: WorkflowMap, exampleWorkflows?: WorkflowMap): readonly WorkflowGap[] {
  if (exampleWorkflows === undefined) return []
  const gaps: WorkflowGap[] = []
  const examples = exampleWorkflows as unknown as Record<string, unknown>
  for (const [configKey, liveEntry] of Object.entries(workflows)) {
    const exampleEntry = examples[configKey]
    if (!isPlainObject(liveEntry) || !isPlainObject(exampleEntry)) continue
    const live = liveEntry as Record<string, unknown>
    const example = exampleEntry as Record<string, unknown>
    if (!sameGraph(live['path'], example['path'])) continue
    /*
     * `description` is a hint for the chat, not a value a run reads: every
     * config written before the descriptions arrived would otherwise report
     * two dozen entries on every boot, and drown the pins that do matter.
     */
    const fields = Object.entries(example)
      .filter(([key, value]) => key !== 'path' && key !== 'description'
        && value !== undefined && value !== null
        && (live[key] === undefined || live[key] === null))
      .map(([key]) => key)
    if (fields.length > 0) gaps.push({ configKey, fields })
  }
  return gaps
}

/** One configured workflow row, loaded: the job runner's name, the studio's key and label, and its file. */
export interface LoadedRow {
  readonly run: string
  readonly key: string | undefined
  readonly label: string | undefined
  readonly path: string | undefined
  readonly loaded: LoadedWorkflow | undefined
}

/**
 * A loaded graph and the file it was read from.
 *
 * Several loaded workflows can come from one file — a row and a personal card
 * both reading `custom:<id>`, or two rows sharing a graph — and an edit has to
 * reach every one of them (`workflow-inventory.ts`, {@link graphEditor}).
 */
export interface GraphHolder {
  /** The file, with `custom:` resolved. */
  readonly file: string
  /** The loaded workflow whose `graph` is updated in place. */
  readonly loaded: LoadedWorkflow
}

/**
 * Load every configured graph, once, at boot.
 *
 * One row per workflow (`workflow-fields.ts`): the name the job runner knows
 * it by, the config entry it is read from, and — when the studio may talk
 * about it — the key and label the chat and the settings page show. An entry
 * without a path is one the deployment did not configure.
 * @param workflows - the workflow entries, settings page over `config.yaml`.
 * @param overlay - where the graphs are read from (the user's copy, in a
 *   packaged app); every installation without one reads the files as they are.
 * @param exampleWorkflows - the workflow entries of `config.example.yaml`,
 *   anchored the same way: their reference pins are the defaults for the
 *   shipped graphs, and their extra keys are what the log and the settings
 *   page report a live config as missing.
 * @returns the loaded rows, the graphs by the job runner's name, every loaded
 *   graph with its file (the high-recipe ones included), and the keys the live
 *   config lacks.
 */
export function loadWorkflows(
  workflows: WorkflowMap,
  overlay: WorkflowOverlay = writableOverlay,
  exampleWorkflows?: WorkflowMap,
): {
  readonly rows: readonly LoadedRow[]
  readonly byRun: WorkflowGraphs
  readonly holders: readonly GraphHolder[]
  readonly gaps: readonly WorkflowGap[]
} {
  const holders: GraphHolder[] = []
  workflows = retiredPikaMigrated(workflows)
  const gaps = workflowGaps(workflows, exampleWorkflows)
  const rows = WORKFLOW_ROWS.map((row): LoadedRow => {
    const entry = workflows[row.config] as (WorkflowConfig & WorkflowExtras) | undefined
    const example = exampleWorkflows?.[row.config] as Record<string, unknown> | undefined
    const fallback = entry !== undefined && example !== undefined && sameGraph(entry.path, example['path'])
      ? refPinsOf(example)
      : undefined
    const loaded = entry?.path === undefined || entry.path === '' ? undefined : loadWorkflow(entry, overlay, fallback)
    if (loaded !== undefined && entry !== undefined) holders.push({ file: workflowFile(entry.path), loaded })
    return {
      run: row.run,
      key: 'key' in row ? row.key : undefined,
      label: 'label' in row ? row.label : undefined,
      path: entry?.path,
      loaded,
    }
  })
  /*
   * The second graph of every entry that declares one (`pathHigh`): the same
   * action rendered with the high-quality recipe, with the same pins, so
   * «Speed» and «Quality: High» pick the graph instead of raising the
   * steps. An entry without `pathHigh` has none: quality stays the usual graph
   * (raised by `steps.high` or rewritten by `highInputs`). The second graph
   * already is the high recipe, so it never takes `highInputs`.
   */
  const high: Record<string, LoadedWorkflow> = {}
  for (const row of WORKFLOW_ROWS) {
    const entry = workflows[row.config] as (WorkflowConfig & WorkflowExtras) | undefined
    if (entry?.pathHigh === undefined || entry.pathHigh === '') continue
    const { highInputs: _overrides, ...pins } = entry
    const example = exampleWorkflows?.[row.config] as Record<string, unknown> | undefined
    const fallback = example !== undefined
      && (sameGraph(entry.pathHigh, example['pathHigh']) || sameGraph(entry.pathHigh, example['path']))
      ? refPinsOf(example)
      : undefined
    const loaded = loadWorkflow({ ...pins, path: entry.pathHigh }, overlay, fallback)
    high[row.run] = loaded
    holders.push({ file: workflowFile(entry.pathHigh), loaded })
  }
  const byRun: WorkflowGraphs = {
    ...Object.fromEntries(rows
      .filter(row => row.loaded !== undefined)
      .map(row => [row.run, row.loaded])),
    ...Object.keys(high).length === 0 ? {} : { high },
  }
  return { rows, byRun, holders, gaps }
}

/**
 * The quality recipes of the workflow stored in one file: the `pathHigh` of
 * every entry that reads it, and the personal card's own second graph. An edit
 * that has to hold for both recipes finds the others here.
 * @param file - the main graph's file.
 * @param rows - the configured rows.
 * @param holders - every configured graph with its file.
 * @param high - the quality graphs by run name, or by card key.
 * @returns each quality graph once, never the file itself.
 */
export function highRecipesOf(
  file: string,
  rows: readonly LoadedRow[],
  holders: readonly GraphHolder[],
  high: Readonly<Record<string, LoadedWorkflow>>,
): readonly GraphHolder[] {
  const target = resolve(file)
  const out = new Map<string, GraphHolder>()
  const add = (holder: GraphHolder | undefined): void => {
    if (holder !== undefined && resolve(holder.file) !== target) out.set(resolve(holder.file), holder)
  }
  for (const row of rows) {
    const loaded = high[row.run]
    if (loaded === undefined || row.path === undefined || row.path === '') continue
    if (resolve(workflowFile(row.path)) === target) add(holders.find(holder => holder.loaded === loaded))
  }
  for (const [key, loaded] of Object.entries(high)) {
    const main = customGraphFile(key)
    const second = customHighGraphFile(key)
    if (main !== undefined && second !== undefined && resolve(main) === target) add({ file: second, loaded })
  }
  return [...out.values()]
}

/**
 * The entries that still name a retired Pika pair, pointed at the merged
 * graph (see {@link migrateRetiredPika}), with a note in the log: a config
 * copied from an older config.example.yaml keeps starting instead of failing
 * on a file that is gone.
 * @param workflows - the workflow entries.
 * @returns the same map, or a copy with the old entries rewritten.
 */
function retiredPikaMigrated(workflows: WorkflowMap): WorkflowMap {
  let out: WorkflowMap | undefined
  for (const [key, entry] of Object.entries(workflows)) {
    if (!isPlainObject(entry) || typeof entry.path !== 'string' || isCustomPath(entry.path)) continue
    const { entry: migrated, migrated: changed } = migrateRetiredPika(entry as { path?: string; pathHigh?: string; highInputs?: readonly HighInput[] }, existsSync)
    if (!changed) continue
    out ??= { ...workflows }
    ;(out as Record<string, unknown>)[key] = migrated
    console.warn(`[imagine] workflows.${key}: ${entry.path} was merged into ${String(migrated.path)} (quality = highInputs); update config.yaml from config.example.yaml`)
  }
  return out ?? workflows
}
