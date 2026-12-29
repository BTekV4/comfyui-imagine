/**
 * Whether moving a file to the Trash asks first. Kept per browser; only this
 * reversible step can skip its question: deleting for good always asks.
 * @module client/trash-confirm
 */

const KEY = 'imagine.confirmTrash.v1'

/** Whether to ask; yes unless this viewer turned the question off. */
export function storedTrashConfirm(): boolean {
  try { return localStorage.getItem(KEY) !== '0' } catch { return true }
}

/** Remember the choice for this viewer; a closed storage keeps asking. */
export function storeTrashConfirm(ask: boolean): void {
  try { localStorage.setItem(KEY, ask ? '1' : '0') } catch { /* private mode */ }
}
