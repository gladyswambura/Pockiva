import { type Codec, clearSyncState, syncedLoad, syncedSave } from './blobSync'

export interface JournalEntry {
  id: string
  content: string
  createdAt: number
  updatedAt: number
}

const LEGACY_KEY = 'pockiva-journal'

function accountKey(userId: string): string {
  if (!userId) throw new Error('Sign in before using your journal.')
  return `pockiva-journal:${userId}`
}

function parseEntries(json: string): JournalEntry[] {
  const entries: unknown = JSON.parse(json)
  if (!Array.isArray(entries) || !entries.every(entry =>
    entry && typeof entry === 'object' &&
    typeof entry.id === 'string' && typeof entry.content === 'string' &&
    typeof entry.createdAt === 'number' && typeof entry.updatedAt === 'number'
  )) throw new Error('Journal data could not be read. It has not been changed.')
  return entries
}

export function hasLegacyJournal(): boolean {
  return localStorage.getItem(LEGACY_KEY) !== null
}

export async function loadJournal(userId: string, dek: CryptoKey): Promise<JournalEntry[]> {
  return syncedLoad('journal', userId, dek, journalCodec(userId))
}

export async function saveJournal(userId: string, dek: CryptoKey, entries: JournalEntry[]): Promise<void> {
  await syncedSave('journal', userId, dek, journalCodec(userId), entries)
}

// Entries are merged by id; the most recently edited copy wins.
function journalCodec(userId: string): Codec<JournalEntry[]> {
  return {
    localKey: accountKey(userId),
    empty: [],
    parse: parseEntries,
    merge: (server, local) => {
      const byId = new Map(server.map(entry => [entry.id, entry]))
      for (const entry of local) {
        const other = byId.get(entry.id)
        if (!other || entry.updatedAt >= other.updatedAt) byId.set(entry.id, entry)
      }
      return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt)
    },
  }
}

export async function recoverLegacyJournal(userId: string, dek: CryptoKey): Promise<JournalEntry[]> {
  const saved = localStorage.getItem(LEGACY_KEY)
  if (saved === null) throw new Error('The older journal is no longer available on this device.')
  const legacy = parseEntries(saved)
  const current = await loadJournal(userId, dek)
  const byId = new Map(current.map(entry => [entry.id, entry]))
  for (const entry of legacy) {
    const existing = byId.get(entry.id)
    if (existing && JSON.stringify(existing) !== JSON.stringify(entry)) {
      throw new Error('An older entry conflicts with an existing entry. Neither journal was changed.')
    }
    if (!existing) byId.set(entry.id, entry)
  }
  const merged = [...byId.values()].sort((a, b) => b.createdAt - a.createdAt)
  await saveJournal(userId, dek, merged)
  localStorage.removeItem(LEGACY_KEY)
  return merged
}

export function deleteLegacyJournal(): void {
  localStorage.removeItem(LEGACY_KEY)
}

export function deleteJournal(userId: string): void {
  localStorage.removeItem(accountKey(userId))
  clearSyncState(userId)
}
