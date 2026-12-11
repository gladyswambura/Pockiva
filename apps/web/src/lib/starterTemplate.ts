export type Preset = 'balanced' | 'tight' | 'debt'
export type StarterId = 'rent' | 'groceries' | 'transport' | 'utilities' | 'lifestyle' | 'debt' | 'emergency'

export const STARTER_ITEMS: { id: StarterId; name: string; group: string; icon: string }[] = [
  { id: 'rent', name: 'Rent', group: 'essentials', icon: 'home' },
  { id: 'groceries', name: 'Groceries', group: 'essentials', icon: 'groceries' },
  { id: 'transport', name: 'Transport', group: 'essentials', icon: 'bus' },
  { id: 'utilities', name: 'Utilities', group: 'essentials', icon: 'wi-fi' },
  { id: 'lifestyle', name: 'Lifestyle', group: 'personal', icon: 'clothing' },
  { id: 'debt', name: 'Debt repayment', group: 'debt', icon: 'wallet' },
  { id: 'emergency', name: 'Emergency savings', group: 'goals', icon: 'emergency' },
]

export const PRESETS: Record<Preset, { label: string; shares: [number, number, number] }> = {
  balanced: { label: 'Balanced', shares: [50, 30, 20] },
  tight: { label: 'Tight budget', shares: [70, 10, 20] },
  debt: { label: 'Debt focus', shares: [50, 15, 35] },
}

function split(total: number, weights: number[]): number[] {
  const sum = BigInt(weights.reduce((a, b) => a + b, 0))
  const parts = weights.map((weight, index) => {
    const product = BigInt(total) * BigInt(weight)
    return { index, amount: Number(product / sum), remainder: product % sum }
  })
  const remaining = total - parts.reduce((value, part) => value + part.amount, 0)
  const ranked = [...parts].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
  )
  for (let i = 0; i < remaining; i++) ranked[i].amount++
  return parts.map(part => part.amount)
}

function splitClean(total: number, weights: number[], unit: number): number[] {
  const whole = split(Math.floor(total / unit), weights)
  const remainder = split(total % unit, weights)
  return whole.map((value, index) => value * unit + remainder[index])
}

export function starterAmounts(total: number, digits: number, preset: Preset): number[] {
  if (!Number.isSafeInteger(total) || total < 0 || !Number.isInteger(digits) || digits < 0 || digits > 6) {
    throw new Error('Enter a valid amount.')
  }
  const unit = 10 ** digits
  const [needs, wants, future] = splitClean(total, PRESETS[preset].shares, unit)
  return [
    ...splitClean(needs, [35, 30, 20, 15], unit),
    wants,
    ...splitClean(future, [60, 40], unit),
  ]
}

export function normalizedEnvelopeName(name: string): string {
  return name.normalize('NFKC').trim().toLowerCase()
}

export function parseTemplateAmount(value: string, digits: number): number | null {
  const match = /^(\d+)(?:\.(\d*))?$/.exec(value.trim())
  if (!match || !Number.isInteger(digits) || digits < 0 || digits > 6) return null
  const fraction = match[2] ?? ''
  if (fraction.length > digits) return null
  const amount = BigInt(match[1]) * 10n ** BigInt(digits) + BigInt(fraction.padEnd(digits, '0') || '0')
  return amount <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(amount) : null
}
