import { useEffect, useState } from 'react'
import { useStore } from '@/store'
import { apiFetch, getToken } from '@/lib/api'
import { safeDecrypt } from '@/lib/crypto'
import { formatMoney, minorUnitsToInput } from '@/lib/money'
import { ledgerDate, loadReportLedger, type ReportEntry } from '@/lib/reportLedger'
import { csvTextCell } from '@/lib/transactionCsv'
import { ArrowDownLeft, ArrowUpRight, Repeat, Download } from 'lucide-react'

interface LedgerItem extends ReportEntry {
  notePlain: string
  direction: 'in' | 'out' | 'transfer'
}

const KIND_LABELS: Record<string, string> = {
  deposit: 'Income', allocate: 'Allocated to envelope', release: 'Released to wallet',
  spend: 'Spend', save: 'Moved to savings', unsave: 'From savings',
  transfer: 'Transfer', loan_received: 'Loan received', loan_payment: 'Loan payment',
}
const KIND_DIR: Record<string, 'in' | 'out' | 'transfer'> = {
  deposit: 'in', allocate: 'transfer', release: 'transfer', spend: 'out',
  save: 'transfer', unsave: 'transfer', transfer: 'transfer',
  loan_received: 'in', loan_payment: 'out',
}

function localYearMonth(value: Date, locale: string, timezone: string): string {
  const parts = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    timeZone: timezone,
  }).formatToParts(value)
  const year = parts.find(part => part.type === 'year')?.value
  const month = parts.find(part => part.type === 'month')?.value
  return `${year}-${month}`
}

function monthLabel(y: number, m: number, locale: string, timezone: string) {
  return new Date(Date.UTC(y, m - 1, 15, 12)).toLocaleDateString(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: timezone,
  })
}

export function ReportScreen() {
  const { dek, _hasHydrated, currency, locale, timezone } = useStore()
  const token = getToken()
  const now = new Date()
  const currentMonth = localYearMonth(now, locale, timezone)
  const [year, setYear] = useState(Number(currentMonth.slice(0, 4)))
  const [month, setMonth] = useState(Number(currentMonth.slice(5, 7)))
  const [items, setItems] = useState<LedgerItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [loadedFor, setLoadedFor] = useState<{ token: string; dek: CryptoKey | null } | null>(null)
  const reportReady = !loading && !error && loadedFor?.token === token && loadedFor.dek === dek

  useEffect(() => {
    if (!_hasHydrated || !token) return
    let active = true
    setLoading(true)
    setError('')
    loadReportLedger(path => apiFetch(path))
      .then(async entries => {
        const decoded: LedgerItem[] = await Promise.all(entries.map(async e => {
          const direction = KIND_DIR[e.kind]
          if (!direction) throw new Error('A transaction type is not supported by this report.')
          ledgerDate(e.created_at)
          return {
            ...e,
            notePlain: e.note_enc ? await safeDecrypt(e.note_enc, dek) : '',
            direction,
          }
        }))
        if (active) {
          setItems(decoded)
          setLoadedFor({ token, dek })
        }
      })
      .catch(() => { if (active) setError('Could not load a complete report. Check your connection and try again.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [token, _hasHydrated, dek, attempt])

  const monthItems = items.filter(i => {
    return localYearMonth(ledgerDate(i.created_at), locale, timezone) ===
      `${year}-${String(month).padStart(2, '0')}`
  })

  const totalIn    = monthItems.filter(i => i.direction === 'in').reduce((s, i) => s + i.amount_cents, 0)
  const totalOut   = monthItems.filter(i => i.direction === 'out').reduce((s, i) => s + i.amount_cents, 0)
  const totalMoved = monthItems.filter(i => i.direction === 'transfer').reduce((s, i) => s + i.amount_cents, 0)
  const net = totalIn - totalOut

  // Available months from data
  const availableMonths = [...new Set([
    `${year}-${String(month).padStart(2, '0')}`,
    ...items.map(i => localYearMonth(ledgerDate(i.created_at), locale, timezone)),
  ])].sort().reverse()

  const handleExport = () => {
    const rows = [
      ['Date', 'Type', 'Note', 'Direction', `Amount (${currency})`],
      ...monthItems.map(i => [
        ledgerDate(i.created_at).toLocaleDateString(locale, { timeZone: timezone }),
        KIND_LABELS[i.kind] ?? i.kind,
        i.notePlain,
        i.direction,
        minorUnitsToInput(i.amount_cents, currency),
      ]),
    ]
    const csv = rows.map(r => r.map(c => csvTextCell(String(c))).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const a = document.createElement('a')
    const url = URL.createObjectURL(blob)
    a.href = url
    a.download = `pockiva-report-${year}-${String(month).padStart(2, '0')}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  return (
    <div className="screen-page">
      <div className="screen-heading">
        <h1>Monthly report</h1>
        <button className="btn btn--ghost" onClick={handleExport} disabled={!reportReady} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Download size={16} /> Export CSV
        </button>
      </div>

      {reportReady && (
      <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap', alignItems: 'center' }}>
        <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text-muted)' }}>Month</label>
        <select
          value={`${year}-${String(month).padStart(2, '0')}`}
          onChange={e => { const [y, m] = e.target.value.split('-'); setYear(+y); setMonth(+m) }}
          className="field__input"
          style={{ width: 'auto', minWidth: 180 }}
        >
          {availableMonths.length > 0
            ? availableMonths.map(ym => {
                const [y, m] = ym.split('-')
                return <option key={ym} value={ym}>{monthLabel(+y, +m, locale, timezone)}</option>
              })
            : <option value={`${year}-${String(month).padStart(2, '0')}`}>{monthLabel(year, month, locale, timezone)}</option>
          }
        </select>
      </div>
      )}

      {error ? (
        <div role="alert">
          <p>{error}</p>
          <button className="btn btn--ghost" onClick={() => setAttempt(value => value + 1)}>Try again</button>
        </div>
      ) : !reportReady ? (
        <div className="loading-block" role="status">Loading report…</div>
      ) : (
      <>
      <div className="report-summary">
        <div className="report-stat report-stat--in">
          <div className="report-stat__label">Money in</div>
          <div className="report-stat__value">{formatMoney(totalIn)}</div>
        </div>
        <div className="report-stat report-stat--out">
          <div className="report-stat__label">Money out</div>
          <div className="report-stat__value">{formatMoney(totalOut)}</div>
        </div>
        <div className="report-stat report-stat--move">
          <div className="report-stat__label">Moved / allocated</div>
          <div className="report-stat__value">{formatMoney(totalMoved)}</div>
        </div>
        <div className={`report-stat ${net >= 0 ? 'report-stat--net-pos' : 'report-stat--net-neg'}`}>
          <div className="report-stat__label">Net cash flow</div>
          <div className="report-stat__value">{net >= 0 ? '+' : '−'}{formatMoney(Math.abs(net))}</div>
        </div>
      </div>

      {/* Transaction list */}
      {monthItems.length === 0 ? (
        <div style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: '40px 0', fontSize: 14 }}>
          No transactions for {monthLabel(year, month, locale, timezone)}.
        </div>
      ) : (
        <div className="transaction-list" style={{ marginTop: 8 }}>
          {monthItems.map(item => {
            const dir = item.direction
            const sign = dir === 'in' ? '+' : dir === 'out' ? '−' : ''
            const iconBg = dir === 'in' ? 'var(--color-success)' : dir === 'out' ? 'var(--color-danger)' : 'var(--color-info)'
            return (
              <article key={item.id} className="transaction-row">
                <div className="tx-icon" style={{ background: iconBg }}>
                  {dir === 'in' ? <ArrowDownLeft size={16} /> : dir === 'out' ? <ArrowUpRight size={16} /> : <Repeat size={16} />}
                </div>
                <div className="tx-details">
                  <div className="tx-description">{item.notePlain || KIND_LABELS[item.kind] || item.kind}</div>
                  <div className="tx-meta">
                    <span className="tx-category">{KIND_LABELS[item.kind] ?? item.kind}</span>
                    <time>{ledgerDate(item.created_at).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: timezone })}</time>
                  </div>
                </div>
                <div className={`tx-amount ${dir === 'in' ? 'positive' : dir === 'out' ? 'negative' : ''}`}>
                  {sign}{formatMoney(item.amount_cents)}
                </div>
              </article>
            )
          })}
        </div>
      )}
      </>
      )}
    </div>
  )
}
