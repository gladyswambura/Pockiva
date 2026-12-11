export interface ReportEntry {
  id: string
  kind: string
  amount_cents: number
  note_enc: string | null
  created_at: string
}

interface LedgerPage {
  items: ReportEntry[]
  next_cursor: string | null
}

export async function loadReportLedger(
  fetchPage: (path: string) => Promise<LedgerPage>,
): Promise<ReportEntry[]> {
  const items: ReportEntry[] = []
  const ids = new Set<string>()
  const cursors = new Set<string>()
  let cursor: string | null = null
  do {
    const params = new URLSearchParams({ limit: '200' })
    if (cursor) params.set('cursor', cursor)
    const page = await fetchPage(`/ledger?${params}`)
    for (const item of page.items) {
      if (ids.has(item.id)) throw new Error('Ledger pagination returned a duplicate entry.')
      ids.add(item.id)
      items.push(item)
    }
    cursor = page.next_cursor
    if (cursor) {
      if (!cursor.includes('|') || cursors.has(cursor) || page.items.length === 0) {
        throw new Error('Ledger pagination is incomplete. Update the API and try again.')
      }
      cursors.add(cursor)
    }
  } while (cursor)
  return items
}

export function ledgerDate(value: string): Date {
  const utc = /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : `${value}Z`
  const date = new Date(utc)
  if (Number.isNaN(date.getTime())) throw new Error('A transaction has an invalid date.')
  return date
}
