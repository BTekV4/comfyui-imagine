/**
 * The 30-day trash: every file deleted from the gallery is listed here with
 * its thumbnail, the days left before the automatic deletion, and the ways to
 * restore it (one or several), delete it permanently or empty the trash.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { TrashEntryView } from '../../../shared/imagine-trash.ts'
import { translate } from './locale-store.ts'
import { deleteTrashEntry, emptyTrash, fetchTrash, restoreTrash, trashThumbUrl } from './gallery-api.ts'
import { dateStamp } from './dates.ts'
import { sizeLabel } from './labels.ts'
import { IconBack, IconTrashOutlineRegular } from '../../shims/primitives/index.ts'
import { AudioMark } from './imagine-bits.tsx'
import { storedTrashConfirm, storeTrashConfirm } from './trash-confirm.ts'
import css from './TrashPage.module.css'

export interface TrashPageProps {
  readonly onBack: () => void
  /** A restore put files back in the gallery: refresh the inventory and studio. */
  readonly onRestored: () => void
}

export function TrashPage({ onBack, onRestored }: TrashPageProps) {
  const [entries, setEntries] = useState<readonly TrashEntryView[]>([])
  const [corrupt, setCorrupt] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | undefined>(undefined)
  const [note, setNote] = useState<string | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const [asks, setAsks] = useState(storedTrashConfirm)
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())

  const load = useCallback(async (): Promise<void> => {
    try {
      const list = await fetchTrash()
      setEntries(list.entries)
      setCorrupt(list.corrupt === true)
      setChosen(current => new Set([...current].filter(id => list.entries.some(entry => entry.id === id))))
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const allChosen = entries.length > 0 && entries.every(entry => chosen.has(entry.id))

  const toggle = (id: string): void => {
    setChosen((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const toggleAll = (): void => {
    setChosen(allChosen ? new Set() : new Set(entries.map(entry => entry.id)))
  }

  const restore = async (ids: readonly string[]): Promise<void> => {
    if (ids.length === 0 || busy !== undefined) return
    setBusy(ids.length === 1 ? `restore:${ids[0] ?? ''}` : 'restore')
    setNote(undefined)
    setError(undefined)
    try {
      const result = await restoreTrash(ids)
      const renamed = result.restored.find(item => item.restoredName !== undefined)
      if (result.restored.length > 0) {
        if (renamed?.restoredName !== undefined) {
          setNote(translate('imagine.trashRestoredAs', { name: renamed.restoredName }))
        } else if (result.restored.length === 1) {
          setNote(translate('imagine.trashRestoredOne', { name: result.restored[0]?.name ?? '' }))
        } else {
          setNote(translate('imagine.trashRestoredMany', { count: result.restored.length }))
        }
        setChosen(new Set())
        onRestored()
      }
      if (result.errors.length > 0) {
        setError(translate('imagine.trashRestoreFailed', { reason: result.errors[0]?.error ?? '' }))
      }
      await load()
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(undefined)
    }
  }

  const removeOne = async (entry: TrashEntryView): Promise<void> => {
    if (busy !== undefined) return
    if (!globalThis.confirm(translate('imagine.trashConfirmDelete'))) return
    setBusy(`delete:${entry.id}`)
    setNote(undefined)
    setError(undefined)
    try {
      await deleteTrashEntry(entry.id)
      setNote(translate('imagine.trashDeletedNote', { name: entry.name }))
      setChosen((current) => {
        if (!current.has(entry.id)) return current
        const next = new Set(current)
        next.delete(entry.id)
        return next
      })
      await load()
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(undefined)
    }
  }

  const emptyAll = async (): Promise<void> => {
    if (busy !== undefined || entries.length === 0) return
    if (!globalThis.confirm(translate('imagine.trashConfirmEmpty', { count: entries.length }))) return
    setBusy('empty')
    setNote(undefined)
    setError(undefined)
    try {
      const result = await emptyTrash()
      setNote(translate('imagine.trashEmptied', { count: result.deleted }))
      setChosen(new Set())
      await load()
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(undefined)
    }
  }

  const countLabel = useMemo(() => translate('imagine.trashCount', { count: entries.length }), [entries.length])
  const busyNow = busy !== undefined

  return (
    <div className={css.page}>
      <div className={css.bar}>
        <button type="button" className={css.round} aria-label={translate('imagine.mediaBack')} onClick={onBack}>
          <IconBack />
        </button>
        <span className={css.heading}>
          <IconTrashOutlineRegular size={18} />
          <strong className={css.title}>{translate('imagine.trashTitle')}</strong>
          <span className={css.count}>{countLabel}</span>
        </span>
        <span className={css.spacer} />
        <label className={css.selectAll}>
          <input type="checkbox" checked={asks} onChange={(event) => { setAsks(event.target.checked); storeTrashConfirm(event.target.checked) }} />
          {translate('imagine.trashAsk')}
        </label>
        {entries.length > 0 && (
          <>
            <label className={css.selectAll}>
              <input type="checkbox" checked={allChosen} onChange={toggleAll} />
              <span>{translate('imagine.trashSelectAll')}</span>
            </label>
            <button
              type="button"
              className={css.chip}
              disabled={chosen.size === 0 || busyNow}
              onClick={() => { void restore([...chosen]) }}
            >
              {translate('imagine.trashRestoreSelected', { count: chosen.size })}
            </button>
            <button type="button" className={css.chip} data-danger onClick={() => { void emptyAll() }} disabled={busyNow}>
              {translate('imagine.trashEmptyAction')}
            </button>
          </>
        )}
      </div>
      {note !== undefined && <div className={css.banner} role="status">{note}</div>}
      {error !== undefined && <div className={`${css.banner} ${css.bannerError}`} role="alert">{error}</div>}
      {corrupt && <div className={`${css.banner} ${css.bannerError}`} role="alert">{translate('imagine.trashCorrupt')}</div>}
      {loading
        ? <p className={css.empty}>{translate('imagine.loading')}</p>
        : entries.length === 0
          ? (
            <div className={css.emptyBox}>
              <p className={css.emptyTitle}>{translate('imagine.trashEmpty')}</p>
              <p className={css.emptyHint}>{translate('imagine.trashEmptyHint')}</p>
            </div>
          )
          : (
            <div className={css.grid}>
              {entries.map((entry) => {
                const selected = chosen.has(entry.id)
                return (
                  <article key={entry.id} className={css.card} data-chosen={selected || undefined}>
                    <div className={css.thumbWrap}>
                      <input
                        type="checkbox"
                        className={css.check}
                        aria-label={translate('imagine.trashSelect', { name: entry.name })}
                        checked={selected}
                        onChange={() => { toggle(entry.id) }}
                      />
                      {entry.kind === 'audio'
                        ? <div className={css.audio}><AudioMark className={css.audioMark} /></div>
                        : <img className={css.thumb} src={trashThumbUrl(entry.id, 256)} alt="" loading="lazy" />}
                    </div>
                    <div className={css.info}>
                      <span className={css.name} title={entry.name}>{entry.name}</span>
                      <span className={css.meta}>
                        <span>{sizeLabel(entry.size)}</span>
                        {entry.deletedAt !== null && <span>{translate('imagine.trashDate', { date: dateStamp(entry.deletedAt) })}</span>}
                      </span>
                      <span className={css.meta}>
                        {entry.projectTitle !== undefined
                          ? translate('imagine.trashProject', { title: entry.projectTitle })
                          : translate('imagine.trashNoProject')}
                      </span>
                      <span className={css.days} data-urgent={entry.daysLeft !== null && entry.daysLeft <= 1 ? true : undefined}>
                        {entry.daysLeft === null
                          ? translate('imagine.trashDateUnknown')
                          : entry.daysLeft === 0
                            ? translate('imagine.trashDueToday')
                            : entry.daysLeft === 1
                              ? translate('imagine.trashDaysLeftOne')
                              : translate('imagine.trashDaysLeft', { d: String(entry.daysLeft) })}
                      </span>
                      <div className={css.actions}>
                        <button
                          type="button"
                          className={css.action}
                          disabled={busyNow}
                          onClick={() => { void restore([entry.id]) }}
                        >
                          {translate('imagine.trashRestore')}
                        </button>
                        <button
                          type="button"
                          className={`${css.action} ${css.danger}`}
                          disabled={busyNow}
                          onClick={() => { void removeOne(entry) }}
                        >
                          {translate('imagine.trashDeleteForever')}
                        </button>
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
    </div>
  )
}
