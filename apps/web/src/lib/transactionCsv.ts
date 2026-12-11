export interface CsvTransaction {
  createdAt: string
  kind: string
  from: string
  to: string
  amountMinor: number
}

export function csvTextCell(value: string): string {
  const safe = /^[\t\r\n]|^[\x00-\x20]*[=+\-@]/.test(value) ? `'${value}` : value
  return `"${safe.replace(/"/g, '""')}"`
}

function amountText(amount: number, digits: number): string {
  if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isInteger(digits) || digits < 0 || digits > 6) {
    throw new Error('The transaction amount cannot be exported accurately.')
  }
  const value = String(amount).padStart(digits + 1, '0')
  return digits === 0 ? value : `${value.slice(0, -digits)}.${value.slice(-digits)}`
}

export function transactionCsv(
  entries: CsvTransaction[], currency: string, minorUnitDigits: number,
): string {
  const header = ['Date (UTC)', 'Type', 'From', 'To', 'Amount', 'Currency']
  const rows = entries.map(entry => [
    csvTextCell(entry.createdAt),
    csvTextCell(entry.kind),
    csvTextCell(entry.from),
    csvTextCell(entry.to),
    amountText(entry.amountMinor, minorUnitDigits),
    csvTextCell(currency),
  ].join(','))
  return '\uFEFF' + [header.map(csvTextCell).join(','), ...rows].join('\r\n') + '\r\n'
}
