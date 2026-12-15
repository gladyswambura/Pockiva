import { safeDecrypt, safeEncrypt } from './crypto'

export const SPENDING_MOODS = [
  { value: 'calm', label: 'Calm' },
  { value: 'happy', label: 'Good' },
  { value: 'stressed', label: 'Stressed' },
  { value: 'bored', label: 'Bored' },
  { value: 'rushed', label: 'Rushed' },
] as const

export const SPENDING_TRIGGERS = [
  { value: 'planned', label: 'Planned' },
  { value: 'need', label: 'Need' },
  { value: 'social', label: 'Social' },
  { value: 'convenience', label: 'Convenience' },
  { value: 'impulse', label: 'Impulse' },
  { value: 'unexpected', label: 'Unexpected' },
] as const

export type SpendingMood = typeof SPENDING_MOODS[number]['value']
export type SpendingTrigger = typeof SPENDING_TRIGGERS[number]['value']

const FORMAT = 'pockiva.transaction-note.v1'
const SERVER_MARKER = '504b5631'

interface TransactionNotePayload {
  format: typeof FORMAT
  note: string
  mood?: SpendingMood
  trigger?: SpendingTrigger
}

export interface TransactionNoteDetails {
  note: string
  mood?: SpendingMood
  trigger?: SpendingTrigger
  locked?: boolean
}

export async function encryptTransactionNote(
  details: Omit<TransactionNotePayload, 'format'>,
  dek: CryptoKey | null,
): Promise<string | undefined> {
  const note = details.note.trim()
  if (!note && !details.mood && !details.trigger) return undefined
  if (!dek) throw new Error('Unlock your encrypted profile before saving transaction details.')

  const payload: TransactionNotePayload = {
    format: FORMAT,
    note,
    ...(details.mood ? { mood: details.mood } : {}),
    ...(details.trigger ? { trigger: details.trigger } : {}),
  }
  return safeEncrypt(JSON.stringify(payload), dek)
}

export async function decryptTransactionNote(
  noteHex: string | null,
  dek: CryptoKey | null,
): Promise<TransactionNoteDetails> {
  if (!noteHex) return { note: '' }

  if (noteHex.startsWith(SERVER_MARKER)) {
    if (!dek) return { note: '', locked: true }
    const plaintext = await safeDecrypt(noteHex.slice(SERVER_MARKER.length), dek)
    if (plaintext === '[encrypted]') return { note: '', locked: true }

    try {
      const value: unknown = JSON.parse(plaintext)
      if (!isTransactionNotePayload(value)) return { note: '', locked: true }
      return { note: value.note, mood: value.mood, trigger: value.trigger }
    } catch {
      return { note: '', locked: true }
    }
  }

  if (!/^(?:[0-9a-f]{2})*$/i.test(noteHex)) return { note: '', locked: true }
  try {
    const bytes = new Uint8Array(noteHex.match(/.{2}/g)?.map(byte => parseInt(byte, 16)) ?? [])
    return { note: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  } catch {
    return { note: '', locked: true }
  }
}

function isTransactionNotePayload(value: unknown): value is TransactionNotePayload {
  if (typeof value !== 'object' || value === null) return false
  const payload = value as Record<string, unknown>
  return payload.format === FORMAT
    && typeof payload.note === 'string'
    && (payload.mood === undefined || SPENDING_MOODS.some(item => item.value === payload.mood))
    && (payload.trigger === undefined || SPENDING_TRIGGERS.some(item => item.value === payload.trigger))
}
