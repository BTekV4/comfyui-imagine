/**
 * The host's own settings as the settings page edits them: what is saved, the
 * draft over it, and the one save that sends the draft.
 *
 * Read once for the two tabs that draw them. Each tab used to keep a copy of
 * its own (two reads, two drafts, two saves), and after one of them was saved
 * the other still showed the settings as they were before.
 * @module use-host-settings
 */

import { useCallback, useEffect, useState } from 'react'
import type { HostSettingsPatch as Patch, HostSettingsView as View } from '../../shared/host-settings.ts'
import { getJson, send } from '../vendor-imagine/client/http.ts'
import { translate } from '../vendor-imagine/client/locale-store.ts'
import { messageOf } from '../vendor-imagine/client/message-of.ts'

/** The two tabs the host's settings are drawn on. */
export type HostTab = 'models' | 'access'

/** What the last operation came to. */
export interface HostStatus {
  readonly kind: 'ok' | 'error' | 'muted'
  readonly text: string
  /** The tab the operation belongs to; without it, both say it. */
  readonly tab?: HostTab
}

/**
 * The changes not yet applied: the settings page has a single "Apply" button
 * for every tab (2026-11-07), and counts these with its own.
 */
export interface HostPending {
  readonly count: number
  /** Saves the draft; rejects if the server did not take it. */
  readonly apply: () => Promise<void>
  readonly reset: () => void
}

/** What the host's sections read and write. */
export interface HostSettingsState {
  /** What is saved; undefined until it is read. */
  readonly view: View | undefined
  readonly draft: Patch
  /** One setting in force: the draft's, else the saved one. */
  readonly value: <K extends keyof Patch>(key: K) => Patch[K] | undefined
  /** Write some settings in the draft. */
  readonly set: (patch: Patch) => void
  readonly status: HostStatus | undefined
  readonly setStatus: (status: HostStatus | undefined) => void
  /** Read what is saved again. */
  readonly load: () => Promise<void>
  /** The draft for the page's "Apply"; undefined when there is none. */
  readonly pending: HostPending | undefined
}

/**
 * The host's settings, read when the page opens.
 * @returns the settings, the draft and what writes them.
 */
export function useHostSettings(): HostSettingsState {
  const [view, setView] = useState<View>()
  const [draft, setDraft] = useState<Patch>({})
  const [status, setStatus] = useState<HostStatus>()
  const load = useCallback(async (): Promise<void> => {
    try {
      setView(await getJson<View>('/api/host-settings', 'HTTP'))
    } catch (error: unknown) {
      setStatus({ kind: 'error', text: translate('imagine.settings.unread', { error: messageOf(error) }) })
    }
  }, [])
  useEffect(() => { void load() }, [load])

  const save = async (): Promise<void> => {
    setStatus(undefined)
    try {
      // A row nobody filled in is not a LoRA: it is not sent, so an "Add" the
      // user changed their mind about does not refuse the whole save.
      const body = draft.loraCatalog === undefined
        ? draft
        : {
          ...draft,
          loraCatalog: draft.loraCatalog.filter(entry => entry.file.trim() !== '' || entry.purpose.trim() !== ''),
        }
      setView(await send<View>('/api/host-settings', 'POST', body, 'HTTP'))
      setDraft({})
      // The login switch and the password may have moved: the page's rail and
      // its warning read `/api/access` again.
      window.dispatchEvent(new Event('imagine:access-changed'))
    } catch (error: unknown) {
      setStatus({ kind: 'error', text: translate('imagine.settings.unsaved', { error: messageOf(error) }) })
      throw error
    }
  }

  const count = Object.keys(draft).length
  return {
    view,
    draft,
    value: key => draft[key] ?? (view as Patch | undefined)?.[key],
    set: (patch) => { setDraft(current => ({ ...current, ...patch })) },
    status,
    setStatus,
    load,
    pending: count === 0 ? undefined : { count, apply: save, reset: () => { setDraft({}) } },
  }
}
