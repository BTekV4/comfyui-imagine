/**
 * The markup a model writes in an answer, read into blocks the chat can draw.
 *
 * Models answer in Markdown whatever they are told, and the column showed it
 * as typed: `**bold**`, `## Title`, rows of pipes. Only what they really use is
 * read — headings, lists, code, tables, quotes, bold, italics, links — and
 * anything else stays the text it is. Nothing here becomes HTML: the blocks are
 * drawn as elements by `ChatProse.tsx`.
 *
 * Underscores are never emphasis: file names and node fields are full of them.
 * @module chat-prose
 */

/** A list item, with the items indented under it. */
export interface ProseItem {
  text: string
  sub: string[]
}

/** One block of a written answer. */
export type ProseBlock =
  | { readonly kind: 'p' | 'h' | 'code'; text: string }
  | { readonly kind: 'ul'; readonly items: ProseItem[] }
  | { readonly kind: 'ol'; readonly start: number; readonly items: ProseItem[] }
  | { readonly kind: 'quote'; readonly lines: string[] }
  | { readonly kind: 'table'; readonly head: readonly string[]; readonly rows: (readonly string[])[] }
  | { readonly kind: 'rule' }

/** A run of text inside a block. */
export type ProseSpan =
  | { readonly kind: 'text' | 'code'; readonly text: string }
  | { readonly kind: 'strong' | 'em'; readonly spans: readonly ProseSpan[] }
  | { readonly kind: 'link'; readonly text: string; readonly href: string }

const TABLE_RULE = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/

/** The cells of one table row; a pipe written `\|` stays in its cell. */
function cellsOf(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').replaceAll('\\|', '\u0000').split('|')
    .map(cell => cell.replaceAll('\u0000', '|').trim())
}

/**
 * Split an answer into blocks. Each plain line is a paragraph of its own: the
 * writers break lines where they mean a break.
 * @param text - what the model wrote.
 * @returns the blocks to draw, in order.
 */
export function proseBlocks(text: string): ProseBlock[] {
  const blocks: ProseBlock[] = []
  const lines = text.split(/\r?\n/)
  for (let at = 0; at < lines.length; at += 1) {
    const raw = lines[at] as string
    const line = raw.trim()
    if (line === '') continue

    const fence = /^(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence !== undefined) {
      const body: string[] = []
      // An answer cut short may never close its fence: the rest is the code.
      for (at += 1; at < lines.length && !(lines[at] as string).trim().startsWith(fence); at += 1) body.push(lines[at] as string)
      blocks.push({ kind: 'code', text: body.join('\n') })
      continue
    }

    const heading = /^#{1,6}\s+(.+?)\s*#*$/.exec(line)
    if (heading !== null) {
      blocks.push({ kind: 'h', text: heading[1] as string })
      continue
    }
    if (/^([-*_])(\s*\1){2,}$/.test(line)) {
      blocks.push({ kind: 'rule' })
      continue
    }

    if (line.includes('|') && TABLE_RULE.test((lines[at + 1] ?? '').trim()) && (lines[at + 1] as string).includes('|')) {
      const head = cellsOf(line)
      const rows: string[][] = []
      for (at += 2; at < lines.length && (lines[at] as string).includes('|'); at += 1) {
        const cells = cellsOf(lines[at] as string)
        rows.push(head.map((_cell, column) => cells[column] ?? ''))
      }
      at -= 1
      blocks.push({ kind: 'table', head, rows })
      continue
    }

    const last = blocks[blocks.length - 1]
    const quote = /^>\s?(.*)$/.exec(line)
    if (quote !== null) {
      const said = (quote[1] as string).trim()
      if (last?.kind === 'quote') last.lines.push(said)
      else blocks.push({ kind: 'quote', lines: [said] })
      continue
    }

    const bullet = /^[-*+\u2022]\s+(.+)$/.exec(line)
    const numbered = /^(\d{1,3})[.)]\s+(.+)$/.exec(line)
    if (bullet !== null || numbered !== null) {
      const said = (bullet?.[1] ?? numbered?.[2]) as string
      const indented = /^(\s{2,}|\t)/.test(raw)
      if (indented && (last?.kind === 'ul' || last?.kind === 'ol')) {
        (last.items[last.items.length - 1] as ProseItem).sub.push(said)
      } else if (bullet !== null) {
        if (last?.kind === 'ul') last.items.push({ text: said, sub: [] })
        else blocks.push({ kind: 'ul', items: [{ text: said, sub: [] }] })
      } else if (last?.kind === 'ol') {
        last.items.push({ text: said, sub: [] })
      } else {
        blocks.push({ kind: 'ol', start: Number(numbered?.[1]), items: [{ text: said, sub: [] }] })
      }
      continue
    }
    blocks.push({ kind: 'p', text: line })
  }
  return blocks
}

const MARK = /`([^`]+)`|\*\*(\S(?:.*?\S)?)\*\*|\*([^\s*](?:[^*]*[^\s*])?)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<>)]*[^\s<>).,;:!?'"]/g

/**
 * The runs of one line: code, bold, italics and links; the rest is text. Only
 * http(s) addresses become links.
 * @param line - the line.
 * @returns its runs, in order.
 */
export function proseSpans(line: string): ProseSpan[] {
  const spans: ProseSpan[] = []
  let from = 0
  const mark = new RegExp(MARK)
  for (let found = mark.exec(line); found !== null; found = mark.exec(line)) {
    const [whole, code, strong, em, label, href] = found
    // `2*3*4` is arithmetic: italics open and close at the edge of a word.
    if (em !== undefined && (/\w/.test(line[found.index - 1] ?? '') || /\w/.test(line[mark.lastIndex] ?? ''))) {
      mark.lastIndex = found.index + 1
      continue
    }
    if (found.index > from) spans.push({ kind: 'text', text: line.slice(from, found.index) })
    if (code !== undefined) spans.push({ kind: 'code', text: code })
    else if (strong !== undefined) spans.push({ kind: 'strong', spans: proseSpans(strong) })
    else if (em !== undefined) spans.push({ kind: 'em', spans: proseSpans(em) })
    else spans.push({ kind: 'link', text: label ?? whole, href: href ?? whole })
    from = mark.lastIndex
  }
  if (from < line.length) spans.push({ kind: 'text', text: line.slice(from) })
  return spans
}
