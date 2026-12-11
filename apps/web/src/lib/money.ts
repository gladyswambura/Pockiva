import { useStore } from '@/store'

/** Currency values are stored as integer ISO 4217 minor units. */
export function currencyFractionDigits(currency: string): number {
  const preferences = useStore.getState()
  if (currency === preferences.currency) return preferences.currencyMinorUnitDigits
  return new Intl.NumberFormat('en', { style: 'currency', currency })
    .resolvedOptions().maximumFractionDigits ?? 2
}

export function formatMoney(
  minorUnits: number,
  currency = useStore.getState().currency,
  locale = useStore.getState().locale,
): string {
  const fractionDigits = currencyFractionDigits(currency)
  const scale = 10 ** fractionDigits
  const hasFraction = minorUnits % scale !== 0
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
    minimumFractionDigits: hasFraction ? fractionDigits : 0,
    maximumFractionDigits: fractionDigits,
  }).format(minorUnits / scale)
}

/** Parse a user-entered amount into the selected currency's minor units. */
export function parseMinorUnits(raw: string, currency: string): number {
  const amount = Number.parseFloat(raw.replace(/,/g, ''))
  if (!Number.isFinite(amount) || amount < 0) return 0
  return Math.round(amount * 10 ** currencyFractionDigits(currency))
}

/** Backwards-compatible KES parser for older callers. */
export function parseCents(raw: string): number {
  return parseMinorUnits(raw, 'KES')
}

export function minorUnitsToInput(minorUnits: number, currency: string): string {
  if (minorUnits === 0) return ''
  const fractionDigits = currencyFractionDigits(currency)
  const scale = 10 ** fractionDigits
  return (minorUnits / scale).toFixed(minorUnits % scale === 0 ? 0 : fractionDigits)
}

/** Backwards-compatible KES input formatter for older callers. */
export function centsToInput(cents: number): string {
  return minorUnitsToInput(cents, 'KES')
}
