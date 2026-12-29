/** The "ask before moving to the Trash" choice: on by default, kept per browser. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { storedTrashConfirm, storeTrashConfirm } from '../web/vendor-imagine/client/trash-confirm.ts'

function withStorage(storage: unknown, work: () => void): void {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })
  try { work() } finally {
    if (before === undefined) Reflect.deleteProperty(globalThis, 'localStorage')
    else Object.defineProperty(globalThis, 'localStorage', before)
  }
}

test('it asks until the viewer turns the question off, and can be turned back on', () => {
  const kept = new Map<string, string>()
  withStorage({ getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value) } }, () => {
    assert.equal(storedTrashConfirm(), true)
    storeTrashConfirm(false)
    assert.equal(storedTrashConfirm(), false)
    storeTrashConfirm(true)
    assert.equal(storedTrashConfirm(), true)
  })
})

test('a closed storage keeps asking', () => {
  const closed = (): never => { throw new Error('closed') }
  withStorage({ getItem: closed, setItem: closed }, () => {
    storeTrashConfirm(false)
    assert.equal(storedTrashConfirm(), true)
  })
})
