/**
 * "From the gallery" inside a panel: the files one slot takes, a page at a
 * time. A gallery longer than the first page gets a search box and a way to
 * the rest; the two panels that draw it used to stop at the newest 36, and an
 * older file could only be uploaded again.
 * @module GalleryChoice
 */

import { useEffect, useMemo, useState } from 'react'
import type { GalleryItem } from '../../../shared/imagine-types.ts'
import { THUMB_SMALL, thumbUrlOf } from './gallery-api.ts'
import { AudioMark } from './imagine-bits.tsx'
import { translate } from './locale-store.ts'
import { matchesSearch, moreShown, pageSlice } from './media-picker-model.ts'
import { Still } from './Still.tsx'
import { useMediaSearch } from './use-media-search.ts'
import css from './WorkflowPanel.module.css'

/** Files drawn per step. */
const PAGE = 36

/**
 * The grid of files to pick one from.
 * @param props.items - the files the slot takes, newest first.
 * @param props.onPick - told the file clicked.
 * @returns the grid, with its search when there is more than one page.
 */
export function GalleryChoice({ items, onPick }: {
  readonly items: readonly GalleryItem[]
  readonly onPick: (item: GalleryItem) => void
}) {
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE)
  const { hits, searching } = useMediaSearch(query)
  const listed = useMemo(() => items.filter(item => matchesSearch(item.name, query, hits)), [items, query, hits])
  // Other results start from their first page.
  useEffect(() => { setShown(PAGE) }, [hits])
  const drawn = pageSlice(listed, shown, PAGE)
  const more = listed.length - drawn.length
  return (
    <div className={css.choice}>
      {items.length > PAGE && (
        <input
          type="search"
          className={css.select}
          value={query}
          placeholder={translate('imagine.pickerSearch')}
          aria-label={translate('imagine.pickerSearch')}
          aria-busy={searching}
          onChange={(event) => { setQuery(event.target.value) }}
        />
      )}
      <div className={css.gallery}>
        {drawn.map(item => (
          <button
            key={item.name}
            type="button"
            className={css.galleryItem}
            title={item.name}
            aria-label={item.name}
            onClick={() => { onPick(item) }}
          >
            {item.kind === 'audio'
              ? <AudioMark className={css.audioThumb} />
              : <Still className={css.galleryThumb} src={thumbUrlOf(item.name, THUMB_SMALL, item.mtime)} lazy />}
          </button>
        ))}
        {more > 0 && (
          <button type="button" className={css.galleryMore} onClick={() => { setShown(current => moreShown(current, listed.length, PAGE)) }}>
            {translate('imagine.showMore', { count: more })}
          </button>
        )}
        {listed.length === 0 && !searching && <p className={css.galleryNote}>{translate('imagine.libEmptySearch')}</p>}
      </div>
    </div>
  )
}
