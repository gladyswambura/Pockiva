import { apiFetch, getToken } from './api'
import { decryptText, encryptText } from './crypto'

export type SyncKind = 'journal' | 'planner'

interface BlobOut { ciphertext: string | null; revision: number }

export interface Codec<T> {
  localKey: string
  empty: T
  parse: (json: string) => T
  merge: (server: T, local: T) => T
}

const revKey = (kind: SyncKind, userId: string) => `pockiva-sync-rev:${kind}:${userId}`
const dirtyKey = (kind: SyncKind, userId: string) => `pockiva-sync-dirty:${kind}:${userId}`
const readRev = (kind: SyncKind, userId: string) => Number(localStorage.getItem(revKey(kind, userId)) ?? 0)

export function clearSyncState(userId: string): void {
  for (const kind of ['journal', 'planner'] as const) {
    localStorage.removeItem(revKey(kind, userId))
    localStorage.removeItem(dirtyKey(kind, userId))
  }
}

async function push(kind: SyncKind, userId: string, ciphertext: string): Promise<'ok' | 'conflict' | 'offline'> {
  if (!getToken()) return 'offline'
  try {
    const out = await apiFetch<BlobOut>(`/sync/${kind}`, {
      method: 'PUT',
      body: { ciphertext, base_revision: readRev(kind, userId) },
    })
    localStorage.setItem(revKey(kind, userId), String(out.revision))
    localStorage.removeItem(dirtyKey(kind, userId))
    return 'ok'
  } catch (e) {
    return (e as { detail?: string })?.detail === 'revision_conflict' ? 'conflict' : 'offline'
  }
}

async function pull(kind: SyncKind): Promise<BlobOut | null> {
  if (!getToken()) return null
  try {
    return await apiFetch<BlobOut>(`/sync/${kind}`)
  } catch {
    return null
  }
}

// Server copies are opaque ciphertext; a copy we cannot decrypt is never merged or overwritten.
async function reconcile<T>(
  kind: SyncKind, userId: string, dek: CryptoKey, codec: Codec<T>, local: T | null,
): Promise<T | null> {
  const server = await pull(kind)
  if (!server) return local
  const dirty = localStorage.getItem(dirtyKey(kind, userId)) !== null
  if (server.ciphertext === null) {
    if (local !== null) await push(kind, userId, await encryptText(JSON.stringify(local), dek))
    return local
  }
  if (server.revision <= readRev(kind, userId) && local !== null) {
    if (dirty) await push(kind, userId, await encryptText(JSON.stringify(local), dek))
    return local
  }
  let remote: T
  try {
    remote = codec.parse(await decryptText(server.ciphertext, dek))
  } catch {
    return local
  }
  const hasLocalChanges = local !== null && dirty
  const merged = hasLocalChanges ? codec.merge(remote, local as T) : remote
  const cipher = await encryptText(JSON.stringify(merged), dek)
  localStorage.setItem(codec.localKey, cipher)
  localStorage.setItem(revKey(kind, userId), String(server.revision))
  localStorage.removeItem(dirtyKey(kind, userId))
  if (hasLocalChanges) {
    localStorage.setItem(dirtyKey(kind, userId), '1')
    await push(kind, userId, cipher)
  }
  return merged
}

export async function syncedLoad<T>(
  kind: SyncKind, userId: string, dek: CryptoKey, codec: Codec<T>,
): Promise<T> {
  const saved = localStorage.getItem(codec.localKey)
  const local = saved === null ? null : codec.parse(await decryptText(saved, dek))
  return (await reconcile(kind, userId, dek, codec, local)) ?? codec.empty
}

export async function syncedSave<T>(
  kind: SyncKind, userId: string, dek: CryptoKey, codec: Codec<T>, value: T,
): Promise<void> {
  const cipher = await encryptText(JSON.stringify(value), dek)
  localStorage.setItem(codec.localKey, cipher)
  localStorage.setItem(dirtyKey(kind, userId), '1')
  const result = await push(kind, userId, cipher)
  if (result === 'conflict') await reconcile(kind, userId, dek, codec, value)
}
