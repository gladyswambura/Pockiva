import { decryptText, encryptText } from './crypto'
import { getDb, getMeta } from './db'

export interface PendingLoan {
  key: string
  epoch: number
  body: Record<string, string | number | boolean | null>
}

export interface StoredPendingLoan {
  request: PendingLoan
  ciphertext: string
}

const storageKey = (userId: string) => `loan_creation_pending:${userId}`

export async function loadPendingLoan(userId: string, dek: CryptoKey): Promise<StoredPendingLoan | null> {
  const ciphertext = await getMeta<unknown>(storageKey(userId))
  if (ciphertext === undefined) return null
  if (typeof ciphertext !== 'string') throw new Error('Invalid saved loan request.')
  const value: unknown = JSON.parse(await decryptText(ciphertext, dek))
  if (
    !value || typeof value !== 'object' ||
    !('key' in value) || typeof value.key !== 'string' ||
    !('epoch' in value) || typeof value.epoch !== 'number' ||
    !('body' in value) || !value.body || typeof value.body !== 'object' || Array.isArray(value.body) ||
    !Object.values(value.body).every(item =>
      item === null || ['string', 'number', 'boolean'].includes(typeof item))
  ) throw new Error('Invalid saved loan request.')
  return { request: value as PendingLoan, ciphertext }
}

export async function claimPendingLoan(
  userId: string, dek: CryptoKey, request: PendingLoan,
): Promise<StoredPendingLoan | null> {
  const ciphertext = await encryptText(JSON.stringify(request), dek)
  const db = await getDb()
  const tx = db.transaction('meta', 'readwrite')
  const store = tx.objectStore('meta')
  if (await store.get(storageKey(userId))) {
    await tx.done
    return null
  }
  await store.add({ key: storageKey(userId), value: ciphertext })
  await tx.done
  return { request, ciphertext }
}

export async function clearPendingLoan(userId: string, ciphertext: string): Promise<void> {
  const db = await getDb()
  const tx = db.transaction('meta', 'readwrite')
  const store = tx.objectStore('meta')
  const saved = await store.get(storageKey(userId))
  if (saved?.value === ciphertext) await store.delete(storageKey(userId))
  await tx.done
}
