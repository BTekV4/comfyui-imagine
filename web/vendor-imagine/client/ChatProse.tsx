/**
 * An answer of the model, drawn: the blocks `chat-prose.ts` read from it.
 * @module ChatProse
 */
import type { ReactNode } from 'react'
import { proseSpans, type ProseBlock, type ProseItem, type ProseSpan } from './chat-prose.ts'
import css from './ChatProse.module.css'

function drawSpans(spans: readonly ProseSpan[]): ReactNode[] {
  return spans.map((span, at) => {
    const key = `s-${String(at)}`
    switch (span.kind) {
      case 'text': return span.text
      case 'code': return <code key={key}>{span.text}</code>
      case 'strong': return <strong key={key}>{drawSpans(span.spans)}</strong>
      case 'em': return <em key={key}>{drawSpans(span.spans)}</em>
      case 'link': return <a key={key} href={span.href} target="_blank" rel="noreferrer noopener">{span.text}</a>
    }
  })
}

const Line = ({ text }: { readonly text: string }) => <>{drawSpans(proseSpans(text))}</>

const Items = ({ items }: { readonly items: readonly ProseItem[] }) => (
  <>
    {items.map((item, at) => (
      <li key={`i-${String(at)}`}>
        <Line text={item.text} />
        {item.sub.length > 0 && <ul>{item.sub.map((line, under) => <li key={`u-${String(under)}`}><Line text={line} /></li>)}</ul>}
      </li>
    ))}
  </>
)

function Block({ block }: { readonly block: ProseBlock }) {
  switch (block.kind) {
    case 'p': return <p><Line text={block.text} /></p>
    // One size for every level: the column is a conversation, not a document.
    case 'h': return <p className={css.heading} role="heading" aria-level={4}><Line text={block.text} /></p>
    case 'code': return <pre><code>{block.text}</code></pre>
    case 'ul': return <ul><Items items={block.items} /></ul>
    case 'ol': return <ol start={block.start}><Items items={block.items} /></ol>
    case 'quote': return <blockquote>{block.lines.map((line, at) => <p key={`q-${String(at)}`}><Line text={line} /></p>)}</blockquote>
    case 'rule': return <hr />
    case 'table': return (
      <div className={css.tableBox}>
        <table>
          <thead><tr>{block.head.map((cell, at) => <th key={`h-${String(at)}`}><Line text={cell} /></th>)}</tr></thead>
          <tbody>
            {block.rows.map((row, at) => (
              <tr key={`r-${String(at)}`}>{row.map((cell, column) => <td key={`c-${String(column)}`}><Line text={cell} /></td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }
}

/** The blocks of one answer. */
export function ChatProse({ blocks }: { readonly blocks: readonly ProseBlock[] }) {
  return <div className={css.prose}>{blocks.map((block, at) => <Block key={`b-${String(at)}`} block={block} />)}</div>
}
