const FALLBACK_CURRENCIES = ['AUD', 'CAD', 'CHF', 'CNY', 'EUR', 'GBP', 'INR', 'JPY', 'KES', 'NGN', 'TZS', 'UGX', 'USD', 'ZAR']
const intlWithValues = Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] }
const intlWithDisplayNames = Intl as typeof Intl & {
  DisplayNames: new (locales: string[], options: { type: 'currency' }) => {
    of: (code: string) => string | undefined
  }
}

export const currencyCodes = [...new Set([
  ...FALLBACK_CURRENCIES,
  ...(intlWithValues.supportedValuesOf?.('currency') ?? []),
])].sort()

const currencyNames = typeof intlWithDisplayNames.DisplayNames === 'function'
  ? new intlWithDisplayNames.DisplayNames(['en'], { type: 'currency' })
  : null

export function currencyDisplayName(code: string): string {
  return currencyNames?.of(code) ?? code
}

export const timeZoneNames = intlWithValues.supportedValuesOf?.('timeZone') ?? [
  'Africa/Nairobi', 'Africa/Kampala', 'Africa/Dar_es_Salaam', 'Europe/London',
  'Europe/Paris', 'America/New_York', 'America/Chicago', 'America/Los_Angeles',
  'Asia/Kolkata', 'Asia/Tokyo', 'Australia/Sydney', 'UTC',
]
