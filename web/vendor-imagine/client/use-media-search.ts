/**
 * The search over the files' words, for every grid that offers one: the Media
 * page, the composer's picker and the panels' gallery choices.
 *
 * The names are opaque, so they cannot be searched: the server keeps an index
 * of the prompt a file was made with and of what a vision pass saw in it, and
 * the grid filters by the names it answers.
 * @module use-media-search
 */

import { useEffect, useState } from 'react'
import { searchMedia } from './gallery-api.ts'

/** How long the box waits before asking the host: a word is not sent once per key. */
const SEARCH_PAUSE_MS = 220

/** What the index found for the words in the box. */
export interface MediaSearch {
  /** The files found; undefined when nothing is searched. */
  readonly hits: ReadonlySet<string> | undefined
  /** How many the index found, even beyond the names the answer carries. */
  readonly found: number
  /** Whether an answer is still awaited. */
  readonly searching: boolean
}

const NO_SEARCH: MediaSearch = { hits: undefined, found: 0, searching: false }

/**
 * Search the files as the box is typed in.
 * @param query - what is in the box.
 * @returns the files found; the last ones stay until the next answer.
 */
export function useMediaSearch(query: string): MediaSearch {
  const [search, setSearch] = useState(NO_SEARCH)
  const asked = query.trim()
  useEffect(() => {
    if (asked === '') {
      setSearch(NO_SEARCH)
      return
    }
    setSearch(current => ({ ...current, searching: true }))
    let live = true
    const settle = (names: readonly string[], found: number): void => {
      if (live) setSearch({ hits: new Set(names), found, searching: false })
    }
    const timer = setTimeout(() => {
      searchMedia(asked).then(
        (answer) => { settle(answer?.names ?? [], answer?.total ?? 0) },
        () => { settle([], 0) },
      )
    }, SEARCH_PAUSE_MS)
    return () => { live = false; clearTimeout(timer) }
  }, [asked])
  return search
}
