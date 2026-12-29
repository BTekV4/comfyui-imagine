/**
 * The question before files move to the Trash, with the box that stops asking.
 * The browser's own confirm() cannot hold a checkbox.
 */
import { useState } from 'react'
import { translate } from './locale-store.ts'
import { DialogFooter, Modal, dialogButton } from './Modal.tsx'
import css from './TrashDialog.module.css'

export function TrashDialog({ count, onClose, onConfirm }: {
  readonly count: number
  readonly onClose: () => void
  /** Go ahead; true when the question should not be asked again. */
  readonly onConfirm: (stopAsking: boolean) => void
}) {
  const [stopAsking, setStopAsking] = useState(false)
  return (
    // The page and the viewer listen on the window: their shortcuts must not
    // run under the question.
    <div role="presentation" onKeyDown={(event) => { event.stopPropagation() }}>
      <Modal title={translate('imagine.trashMove')} onClose={onClose} className={css.box}>
        <p className={css.question}>
          {count === 1 ? translate('imagine.confirmDelete') : translate('imagine.confirmDeleteMany', { count: String(count) })}
        </p>
        <DialogFooter
          hint={(
            <label className={css.stop}>
              <input type="checkbox" checked={stopAsking} onChange={(event) => { setStopAsking(event.target.checked) }} />
              {translate('imagine.trashStopAsking')}
            </label>
          )}
        >
          <button type="button" className={dialogButton.secondary} onClick={onClose}>{translate('imagine.cancel')}</button>
          <button type="button" className={dialogButton.primary} autoFocus onClick={() => { onConfirm(stopAsking) }}>{translate('imagine.trashMove')}</button>
        </DialogFooter>
      </Modal>
    </div>
  )
}
