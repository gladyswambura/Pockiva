import { type Codec, syncedLoad, syncedSave } from './blobSync'

export type Pages = Record<string, unknown>

export interface VisionCard { title: string; items: string[] }
export interface VisionBoard { quote: string; cards: VisionCard[] }
export interface Reflection {
  mood: string
  intention: string
  grateful: string[]
  wins: string[]
  lessons: string
  habits: Record<string, boolean>
}
export interface BudgetBill { due: string; paid: boolean; bill: string; budget: string; spent: string }
export interface BudgetGoal { byWhen: string; what: string; monthly: string; total: string; saved: string }
export interface MonthlyBudget {
  mainSource: string
  otherSource: string
  bills: BudgetBill[]
  savingsStart: string
  savingsEnd: string
  debtStart: string
  debtEnd: string
  goals: BudgetGoal[]
}

export const VISION_COLORS = ['#f6df6b', '#bcd6ea', '#efe26a', '#dcd6e3', '#f0a84a', '#ecc0d0']
export const VISION_DEFAULT_TITLES = ['Financial', 'Physical', 'Spiritual', 'Giving', 'Projects & Family', 'Relationships']
export const HABITS = ['Prayer / meditation', 'Water', 'Movement', 'Tracked spending', 'Saved something']
export const MOODS = ['😄', '🙂', '😐', '😟', '😢']
export const QUOTES = [
  'You have the power to live a life full of nobility, honor, audacity and integrity.',
  'Small steps, taken daily, build the life you are dreaming of.',
  'Gratitude turns what we have into enough.',
  'Plan the money. Protect the peace.',
]

const pad = (n: number) => String(n).padStart(2, '0')
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const monthKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`

export function weekKey(d: Date): string {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const dow = t.getUTCDay() || 7
  t.setUTCDate(t.getUTCDate() + 4 - dow)
  const yearStart = Date.UTC(t.getUTCFullYear(), 0, 1)
  const week = Math.ceil(((t.getTime() - yearStart) / 86400000 + 1) / 7)
  return `${t.getUTCFullYear()}-W${pad(week)}`
}

export function shiftKey(kind: 'day' | 'week' | 'month' | 'year', date: Date, delta: number): Date {
  const d = new Date(date)
  if (kind === 'day') d.setDate(d.getDate() + delta)
  else if (kind === 'week') d.setDate(d.getDate() + delta * 7)
  else if (kind === 'month') { d.setDate(1); d.setMonth(d.getMonth() + delta) }
  else { d.setDate(1); d.setFullYear(d.getFullYear() + delta) }
  return d
}

export const emptyVision = (quote = QUOTES[0]): VisionBoard => ({
  quote,
  cards: VISION_DEFAULT_TITLES.map(title => ({ title, items: ['', '', '', ''] })),
})
export const emptyReflection = (): Reflection => ({
  mood: '', intention: '', grateful: ['', '', ''], wins: ['', '', ''], lessons: '', habits: {},
})
export const emptyBudget = (): MonthlyBudget => ({
  mainSource: '', otherSource: '',
  bills: Array.from({ length: 8 }, () => ({ due: '', paid: false, bill: '', budget: '', spent: '' })),
  savingsStart: '', savingsEnd: '', debtStart: '', debtEnd: '',
  goals: Array.from({ length: 3 }, () => ({ byWhen: '', what: '', monthly: '', total: '', saved: '' })),
})

export const num = (v: string) => {
  const n = parseFloat(v.replace(/,/g, ''))
  return Number.isFinite(n) ? n : 0
}

function accountKey(userId: string): string {
  if (!userId) throw new Error('Sign in before using your planners.')
  return `pockiva-planner:${userId}`
}

function parse(json: string): Pages {
  const data: unknown = JSON.parse(json)
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Planner data could not be read. It has not been changed.')
  }
  return data as Pages
}

export async function loadPlanner(userId: string, dek: CryptoKey): Promise<Pages> {
  return syncedLoad('planner', userId, dek, plannerCodec(userId))
}

export async function savePlanner(userId: string, dek: CryptoKey, pages: Pages): Promise<void> {
  await syncedSave('planner', userId, dek, plannerCodec(userId), pages)
}

// Pages are merged per key; this device's copy of a page wins when both changed.
function plannerCodec(userId: string): Codec<Pages> {
  return { localKey: accountKey(userId), empty: {}, parse, merge: (server, local) => ({ ...server, ...local }) }
}

export function deletePlanner(userId: string): void {
  localStorage.removeItem(accountKey(userId))
}
