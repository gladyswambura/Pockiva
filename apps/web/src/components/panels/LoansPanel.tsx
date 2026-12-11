import { useEffect, useState } from 'react'
import { EmptyState } from '@/components/Shared'
import { BottomSheet } from '@/components/BottomSheet'
import { AmountKeypad } from '@/components/AmountKeypad'
import { useStore } from '@/store'
import { showToast } from '@/components/Toast'
import { apiFetch, newKey, getToken } from '@/lib/api'
import { safeDecrypt, safeEncrypt } from '@/lib/crypto'
import { formatMoney } from '@/lib/money'
import { currencyFractionDigits, minorUnitsToInput, parseMinorUnits } from '@/lib/money'
import { mapSummary, type SummaryApi } from '@/lib/summary'
import { claimPendingLoan, clearPendingLoan, loadPendingLoan, type StoredPendingLoan } from '@/lib/loanRetry'
import { CreditCard, Plus } from 'lucide-react'

interface LoanState {
  id: string
  account_id: string
  lender_enc: string | null
  borrowed_cents: number
  total_repay_cents: number
  owed_cents: number
  monthly_cents: number
  annual_interest_rate_bps: number | null
  due_day: number | null
  envelope_balance_cents: number
  created_at: string
}

interface LoanView extends LoanState { lenderPlain: string }

interface PayoffPlan {
  strategy: 'snowball' | 'avalanche'
  months: number
  projected_payoff_date: string
  total_interest_cents: number
  total_payments_cents: number
  payoff_order: string[]
}

interface LoansPanelProps {
  openNewLoan?: boolean
  onNewLoanOpenChange?: (open: boolean) => void
}

const LOAN_KIND_LABELS: Record<string, string> = {
  loan_received: 'Loan received',
  loan_payment: 'Repayment',
  allocate: 'Set aside for loan',
  release: 'Released from loan envelope',
}

function LoanHistory({ accountId }: { accountId: string }) {
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<{ id: string; kind: string; amount_cents: number; created_at: string }[] | null>(null)
  const [failed, setFailed] = useState(false)

  const toggle = () => {
    const next = !open
    setOpen(next)
    if (next && items === null) {
      apiFetch<{ items: { id: string; kind: string; amount_cents: number; created_at: string }[] }>(
        `/ledger?envelope_id=${encodeURIComponent(accountId)}&limit=100`,
      ).then(r => setItems(r.items), () => setFailed(true))
    }
  }

  return (
    <div className="loan-history">
      <button type="button" className="loan-row-card__pay-btn" aria-expanded={open} onClick={toggle}>
        {open ? 'Hide history' : 'History'}
      </button>
      {open && (
        <ul className="loan-history__list">
          {failed && <li>Could not load history.</li>}
          {!failed && items === null && <li>Loading…</li>}
          {items?.length === 0 && <li>No activity yet.</li>}
          {items?.map(e => (
            <li key={e.id}>
              <span>{new Date(e.created_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
              <span>{LOAN_KIND_LABELS[e.kind] ?? e.kind}</span>
              <b>{formatMoney(e.amount_cents)}</b>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function LoansPanel({ openNewLoan, onNewLoanOpenChange }: LoansPanelProps = {}) {
  const { dek, _hasHydrated } = useStore()
  const currency = useStore(s => s.currency)
  const locale = useStore(s => s.locale)
  const [payLoanId, setPayLoanId] = useState<string | null>(null)
  const [showRecord, setShowRecord] = useState(false)
  const [editTermsLoanId, setEditTermsLoanId] = useState<string | null>(null)
  const [loans, setLoans] = useState<LoanView[]>([])
  const [loading, setLoading] = useState(true)
  const [strategy, setStrategy] = useState<'snowball' | 'avalanche'>('avalanche')
  const [extraPayment, setExtraPayment] = useState('')
  const [payoffPlan, setPayoffPlan] = useState<PayoffPlan | null>(null)
  const [planning, setPlanning] = useState(false)
  const [planError, setPlanError] = useState('')
  const token = getToken()
  const recordLoanOpen = openNewLoan ?? showRecord

  const openRecordLoan = () => {
    if (onNewLoanOpenChange) onNewLoanOpenChange(true)
    else setShowRecord(true)
  }

  const closeRecordLoan = () => {
    if (onNewLoanOpenChange) onNewLoanOpenChange(false)
    else setShowRecord(false)
  }

  const refresh = async () => {
    const raw = await apiFetch<LoanState[]>('/loans')
    const decoded: LoanView[] = await Promise.all(raw.map(async l => ({
      ...l,
      lenderPlain: l.lender_enc ? await safeDecrypt(l.lender_enc, dek) : 'Loan',
    })))
    setLoans(decoded)
    setPayoffPlan(null)
    setLoading(false)
  }

  useEffect(() => {
    if (!_hasHydrated || !token) return
    refresh().catch(() => setLoading(false))
  }, [token, _hasHydrated])

  const activeLoans = loans.filter(l => l.owed_cents > 0)
  const paidOffLoans = loans.filter(l => l.owed_cents <= 0)
  const totalOwed = activeLoans.reduce((s, l) => s + l.owed_cents, 0)
  const totalBorrowed = activeLoans.reduce((s, l) => s + l.borrowed_cents, 0)
  const missingPlanTerms = loans.some(
    l => l.owed_cents > 0 && (l.monthly_cents <= 0 || l.annual_interest_rate_bps === null),
  )

  const calculatePayoff = async () => {
    setPlanning(true)
    setPlanError('')
    try {
      const result = await apiFetch<PayoffPlan>('/loans/payoff-plan', {
        method: 'POST',
        body: {
          strategy,
          extra_payment_cents: parseMinorUnits(extraPayment || '0', currency),
        },
      })
      setPayoffPlan(result)
    } catch (e: unknown) {
      const err = e as { detail?: string }
      setPlanError(err?.detail ?? 'Could not calculate a payoff plan.')
      setPayoffPlan(null)
    } finally {
      setPlanning(false)
    }
  }

  return (
    <div className="screen-content">
      {/* Crimson hero card (S13) */}
      {loans.length > 0 && (
        <div className="money-hero-card money-hero-card--loans">
          <span className="money-hero-card__label">TOTAL OWED</span>
          <strong className="money-hero-card__amount">{formatMoney(totalOwed)}</strong>
          <div className="money-hero-card__stats">
            <div className="money-hero-card__stat">
              <span>Borrowed</span>
              <b>{formatMoney(totalBorrowed)}</b>
            </div>
            <div className="money-hero-card__stat">
              <span>Loans</span>
              <b>{activeLoans.length}</b>
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <div className="loading-block">Loading loans…</div>
      ) : loans.length === 0 ? (
        <EmptyState
          icon={<CreditCard size={40} />}
          message="No loans recorded. Nice."
          action={
            <button
              onClick={openRecordLoan}
              className="btn btn--primary"
            >
              Record a loan
            </button>
          }
        />
      ) : (
        <>
          <h2 className="section-title">Your loans</h2>
          {activeLoans.length === 0 && <p className="loans-all-clear">All loans paid off. Well done!</p>}
          <div className="loans-list">
            {activeLoans.map(l => {
              const pct = l.total_repay_cents > 0
                ? Math.max(0, Math.min(100, ((l.total_repay_cents - l.owed_cents) / l.total_repay_cents) * 100))
                : 0
              return (
                <article key={l.id} className="loan-row-card">
                  <div className="loan-row-card__head">
                    <div className="loan-row-card__icon">
                      <CreditCard size={16} strokeWidth={2} />
                    </div>
                    <div className="loan-row-card__info">
                      <span className="loan-row-card__name">{l.lenderPlain}</span>
                      <span className="loan-row-card__meta">
                        {l.monthly_cents > 0 ? `${formatMoney(l.monthly_cents)} min/mo` : 'Minimum not set'}
                        {l.annual_interest_rate_bps === null
                          ? ' · APR not set'
                          : ` · ${(l.annual_interest_rate_bps / 100).toFixed(2)}% APR`}
                        {l.due_day ? ` · day ${l.due_day}` : ''}
                      </span>
                    </div>
                    <span className="loan-row-card__owed">{formatMoney(l.owed_cents)}</span>
                  </div>
                  <div className="loan-row-card__bar">
                    <div className="loan-row-card__fill" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="loan-row-card__foot">
                    <span>{pct.toFixed(0)}% repaid</span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        onClick={() => setEditTermsLoanId(l.id)}
                        className="loan-row-card__pay-btn"
                        type="button"
                      >
                        Edit plan
                      </button>
                      <button
                        onClick={() => setPayLoanId(l.id)}
                        className="loan-row-card__pay-btn"
                        type="button"
                      >
                        Pay
                      </button>
                    </div>
                  </div>
                  <LoanHistory accountId={l.account_id} />
                </article>
              )
            })}
          </div>

          {paidOffLoans.length > 0 && (
            <details className="loans-paid-off">
              <summary>Paid off ({paidOffLoans.length})</summary>
              {paidOffLoans.map(l => (
                <article key={l.id} className="loan-row-card">
                  <div className="loan-row-card__head">
                    <div className="loan-row-card__info">
                      <span className="loan-row-card__name">{l.lenderPlain}</span>
                      <span className="loan-row-card__meta">
                        Borrowed {formatMoney(l.borrowed_cents)} · repaid in full
                      </span>
                    </div>
                    <span className="loan-row-card__owed">Paid off</span>
                  </div>
                  <LoanHistory accountId={l.account_id} />
                </article>
              ))}
            </details>
          )}

          {/* Gold "+ Record a loan" button (S13) */}
          <button className="money-add-btn" onClick={openRecordLoan}>
            <Plus size={18} strokeWidth={2.5} /> Record a loan
          </button>

          <section className="loan-row-card" aria-labelledby="payoff-planner-title">
            <h2 id="payoff-planner-title" className="section-title">Debt payoff planner</h2>
            <p style={{ color: 'var(--color-text-muted)', fontSize: 13, margin: '0 0 14px' }}>
              Compare a balance-first snowball with an interest-first avalanche.
              This is a projection only; it does not make payments.
              Interest is estimated monthly from APR, rounded up to the smallest currency unit; fees
              and lender-specific rate changes are not included.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
              {(['avalanche', 'snowball'] as const).map(value => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={strategy === value}
                  className={`filter-pill${strategy === value ? ' filter-pill--active' : ''}`}
                  onClick={() => { setStrategy(value); setPayoffPlan(null) }}
                >
                  {value === 'avalanche' ? 'Highest interest first' : 'Smallest balance first'}
                </button>
              ))}
            </div>
            <div className="field" style={{ maxWidth: 320 }}>
              <label className="field__label">Extra payment each month ({currency})</label>
              <input
                value={extraPayment}
                onChange={event => { setExtraPayment(event.target.value); setPayoffPlan(null) }}
                type="number"
                min="0"
                step={10 ** -currencyFractionDigits(currency)}
                inputMode="decimal"
                placeholder="0"
                className="field__input"
              />
            </div>
            {missingPlanTerms && (
              <p style={{ color: 'var(--color-text-muted)', fontSize: 12 }}>
                Set a minimum payment and APR for every outstanding loan using <strong>Edit plan</strong>.
                Enter 0% when a loan is interest-free.
              </p>
            )}
            {planError && <p role="alert" style={{ color: 'var(--color-danger)', fontSize: 13 }}>{planError}</p>}
            <button
              type="button"
              className="btn btn--primary"
              disabled={planning || missingPlanTerms}
              onClick={() => void calculatePayoff()}
            >
              {planning ? 'Calculating…' : 'Compare payoff plan'}
            </button>
            {payoffPlan && (
              <div role="status" style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--color-border)' }}>
                <strong>
                  Estimated payoff: {new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' })
                    .format(new Date(`${payoffPlan.projected_payoff_date}T12:00:00`))}
                </strong>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginTop: 8, fontSize: 13 }}>
                  <span>{payoffPlan.months} months</span>
                  <span>{formatMoney(payoffPlan.total_interest_cents)} estimated interest</span>
                  <span>{formatMoney(payoffPlan.total_payments_cents)} total payments</span>
                </div>
                <p style={{ color: 'var(--color-text-muted)', fontSize: 12, marginBottom: 0 }}>
                  Payoff order: {payoffPlan.payoff_order
                    .map(id => loans.find(loan => loan.id === id)?.lenderPlain ?? 'Loan')
                    .join(' → ')}
                </p>
              </div>
            )}
          </section>
        </>
      )}

      <PayLoanSheet
        open={!!payLoanId}
        loanId={payLoanId}
        onClose={() => setPayLoanId(null)}
        onDone={refresh}
        maxCents={loans.find(l => l.id === payLoanId)?.envelope_balance_cents ?? 0}
      />
      <EditLoanTermsSheet
        open={!!editTermsLoanId}
        loan={loans.find(l => l.id === editTermsLoanId) ?? null}
        onClose={() => setEditTermsLoanId(null)}
        onDone={refresh}
      />
      <RecordLoanSheet open={recordLoanOpen} onClose={closeRecordLoan} onDone={refresh} />
    </div>
  )
}

// ── Pay sheet ─────────────────────────────────────────────────

function PayLoanSheet({ open, loanId, onClose, onDone, maxCents }: {
  open: boolean; loanId: string | null; onClose: () => void; onDone: () => void; maxCents: number
}) {
  const handleConfirm = async (cents: number) => {
    if (!loanId) return
    try {
      await apiFetch(`/loans/${loanId}/pay`, { method: 'POST', body: { amount_cents: cents }, idempotencyKey: newKey(), offlineFallback: true })
      await onDone()
      showToast('Payment logged.')
      onClose()
    } catch { showToast('Could not log payment.') }
  }
  return (
    <BottomSheet open={open} onClose={onClose} title="Pay towards loan">
      <p style={{ fontSize: 13, color: 'var(--color-text-muted)', marginBottom: 12 }}>
        {formatMoney(maxCents)} set aside and available.
      </p>
      <AmountKeypad onConfirm={handleConfirm} maxCents={maxCents} />
    </BottomSheet>
  )
}

// ── Record loan sheet (S15) ───────────────────────────────────

function RecordLoanSheet({ open, onClose, onDone }: {
  open: boolean; onClose: () => void; onDone: () => Promise<void>
}) {
  const { dek, userId } = useStore()
  const currency = useStore(s => s.currency)
  const [lender, setLender] = useState('')
  const [amount, setAmount] = useState('')
  const [totalRepay, setTotalRepay] = useState('')
  const [owed, setOwed] = useState('')
  const [monthly, setMonthly] = useState('')
  const [annualRate, setAnnualRate] = useState('')
  const [dueDay, setDueDay] = useState('')
  const [addToMoney, setAddToMoney] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<StoredPendingLoan | null>(null)
  const [pendingReady, setPendingReady] = useState(false)

  const reset = () => { setLender(''); setAmount(''); setTotalRepay(''); setOwed(''); setMonthly(''); setAnnualRate(''); setDueDay(''); setAddToMoney(true); setError('') }

  useEffect(() => {
    if (!open) return
    let active = true
    setPending(null)
    setPendingReady(false)
    setError('')
    if (!userId || !dek) {
      setError('Unlock your account before recording a loan.')
      return
    }
    loadPendingLoan(userId, dek).then(saved => {
      if (active) { setPending(saved); setPendingReady(true) }
    }).catch(() => {
      if (active) setError('Could not read the saved loan request. Unlock the correct account and try again.')
    })
    return () => { active = false }
  }, [open, userId, dek])

  const sendPending = async (saved: StoredPendingLoan, accountId: string, accountDek: CryptoKey) => {
    if (useStore.getState().userId !== accountId || useStore.getState().dek !== accountDek) {
      throw new Error('Your account changed. Unlock the original account to retry this loan.')
    }
    try {
      await apiFetch('/loans', {
        method: 'POST',
        body: saved.request.body,
        idempotencyKey: saved.request.key,
        headers: { 'Loan-Creation-Epoch': String(saved.request.epoch) },
      })
    } catch (failure) {
      const detail = failure && typeof failure === 'object' && 'detail' in failure ? failure.detail : null
      if (detail && typeof detail === 'object' && 'code' in detail && detail.code === 'loan_request_invalidated') {
        await clearPendingLoan(accountId, saved.ciphertext)
        setPending(null)
        throw new Error('This pending loan was cancelled or financial data was cleared.')
      }
      throw failure
    }
    await clearPendingLoan(accountId, saved.ciphertext)
    setPending(null)
    try {
      await onDone()
      useStore.getState().setSummary(mapSummary(await apiFetch<SummaryApi>('/summary')))
      showToast('Loan recorded.')
    } catch {
      showToast('Loan saved, but balances could not refresh. Reopen Home to check them.')
    }
    reset()
    onClose()
  }

  const retryPending = async () => {
    if (!pending || !userId || !dek || busy) return
    setBusy(true)
    setError('')
    try {
      await sendPending(pending, userId, dek)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not confirm the save. Your original request is kept for a safe retry.')
    } finally { setBusy(false) }
  }

  const cancelPending = async () => {
    if (!pending || !userId || !dek || busy) return
    setBusy(true)
    setError('')
    try {
      if (useStore.getState().userId !== userId || useStore.getState().dek !== dek) throw new Error('Your account changed. Unlock the original account to resolve this loan.')
      const result = await apiFetch<{ saved: boolean }>('/loans/cancel-pending', {
        method: 'POST', body: { idempotency_key: pending.request.key },
      })
      if (result.saved) {
        await sendPending(pending, userId, dek)
      } else {
        await clearPendingLoan(userId, pending.ciphertext)
        setPending(null)
        setError('The pending request was cancelled. You can enter a loan again.')
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not confirm cancellation. Your original request is still kept.')
    } finally { setBusy(false) }
  }

  const handleSave = async () => {
    if (!dek || !userId || !pendingReady || pending || busy) return
    if (!lender.trim()) { setError('Enter the lender name.'); return }
    const amountCents = parseMinorUnits(amount || '0', currency)
    if (amountCents <= 0) { setError('Enter the loan amount.'); return }
    if (!totalRepay.trim()) { setError('Enter the total repayment amount.'); return }
    const totalRepayCents = parseMinorUnits(totalRepay, currency)
    if (totalRepayCents < amountCents) {
      setError('Total repayment cannot be less than the amount borrowed.')
      return
    }
    if (!owed.trim() || !Number.isFinite(Number(owed)) || Number(owed) < 0) { setError('Enter a non-negative amount currently owed.'); return }
    const owedCents = parseMinorUnits(owed, currency)
    if (owedCents < 0 || owedCents > totalRepayCents) {
      setError('The amount currently owed must be between zero and total repayment.')
      return
    }
    const annualRatePercent = annualRate.trim() ? Number.parseFloat(annualRate) : null
    if (annualRatePercent !== null && (!Number.isFinite(annualRatePercent) || annualRatePercent < 0 || annualRatePercent > 1000)) {
      setError('Enter an annual interest rate between 0% and 1000%.')
      return
    }
    if (monthly && (!Number.isFinite(Number(monthly)) || Number(monthly) < 0)) { setError('Enter a non-negative monthly payment.'); return }
    if (dueDay && (!Number.isInteger(Number(dueDay)) || Number(dueDay) < 1 || Number(dueDay) > 31)) { setError('Enter a due day between 1 and 31.'); return }
    setBusy(true)
    setError('')
    try {
      const lenderEnc = await safeEncrypt(lender.trim(), dek)
      const { epoch } = await apiFetch<{ epoch: number }>('/loans/creation-epoch')
      if (useStore.getState().userId !== userId || useStore.getState().dek !== dek) throw new Error('Your account changed. Unlock the original account before saving.')
      const saved = await claimPendingLoan(userId, dek, {
        key: newKey(),
        epoch,
        body: {
          lender_enc: lenderEnc,
          name_enc: lenderEnc,
          borrowed_cents: amountCents,
          total_repay_cents: totalRepayCents,
          owed_cents: owedCents,
          monthly_cents: parseMinorUnits(monthly || '0', currency),
          annual_interest_rate_bps: annualRatePercent === null ? null : Math.round(annualRatePercent * 100),
          due_day: dueDay ? parseInt(dueDay) : null,
          record_received: addToMoney,
          ring_fence: false,
        },
      })
      if (!saved) {
        setPending(await loadPendingLoan(userId, dek))
        throw new Error('Another loan save is pending. Retry that request first.')
      }
      setPending(saved)
      await sendPending(saved, userId, dek)
    } catch (e: unknown) {
      const detail = e && typeof e === 'object' && 'detail' in e ? e.detail : null
      setError(e instanceof Error ? e.message : typeof detail === 'string' ? detail : 'Could not confirm the save. If a request is pending, retry it safely.')
    } finally { setBusy(false) }
  }

  return (
    <BottomSheet open={open} onClose={() => { if (!busy) { reset(); onClose() } }} title="Record a loan">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {!pendingReady ? (
          <p>Checking for a previous loan request…</p>
        ) : pending ? (
          <>
            <p>A previous loan save could not be confirmed. Retry it safely, or cancel the pending request before recording another loan. If it was already saved, cancellation will confirm it instead. You can close this sheet and return later.</p>
            <button onClick={retryPending} disabled={busy} className="btn btn--primary btn--block">
              {busy ? 'Retrying…' : 'Retry previous loan'}
            </button>
            <button onClick={cancelPending} disabled={busy} className="btn btn--block">Cancel pending request</button>
          </>
        ) : (
          <>
        <div className="field">
          <label className="field__label" htmlFor="loan-lender">Lender (who you borrowed from)</label>
          <input id="loan-lender" value={lender} onChange={e => setLender(e.target.value)} placeholder="e.g. SACCO, Equity, Mum" className="field__input" />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className="field">
            <label className="field__label" htmlFor="loan-borrowed">Amount borrowed ({currency})</label>
            <input id="loan-borrowed" value={amount} onChange={e => setAmount(e.target.value)} type="number" step={10 ** -currencyFractionDigits(currency)} inputMode="decimal" placeholder="0" className="field__input" />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="loan-total-repayment">Total repayment ({currency})</label>
            <input id="loan-total-repayment" value={totalRepay} onChange={e => setTotalRepay(e.target.value)} type="number" step={10 ** -currencyFractionDigits(currency)} inputMode="decimal" placeholder="0" className="field__input" />
          </div>
        </div>
        <div className="field">
          <label className="field__label" htmlFor="loan-owed">Currently owed ({currency})</label>
          <input id="loan-owed" value={owed} onChange={e => setOwed(e.target.value)} type="number" step={10 ** -currencyFractionDigits(currency)} inputMode="decimal" placeholder="0" className="field__input" />
          <span className="record-loan__toggle-sub">Enter the remaining amount after any payments already made. Total repayment includes the full planned repayment.</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className="field">
            <label className="field__label" htmlFor="loan-monthly">Minimum monthly payment ({currency})</label>
          <input id="loan-monthly" value={monthly} onChange={e => setMonthly(e.target.value)} type="number" step={10 ** -currencyFractionDigits(currency)} inputMode="numeric" placeholder="0" className="field__input" />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="loan-rate">Annual interest rate (%)</label>
            <input id="loan-rate" value={annualRate} onChange={e => setAnnualRate(e.target.value)} type="number" min="0" max="1000" step="0.01" inputMode="decimal" placeholder="Unknown" className="field__input" />
          </div>
        </div>
        <div className="field">
          <label className="field__label" htmlFor="loan-due-day">Due day of month (optional)</label>
          <input id="loan-due-day" value={dueDay} onChange={e => setDueDay(e.target.value)} type="number" inputMode="numeric" placeholder="e.g. 25" min="1" max="31" className="field__input" />
        </div>

        {/* Toggle: add loan amount to wallet */}
        <div className="record-loan__toggle-row">
          <div>
            <span className="record-loan__toggle-label">Add loan amount to my money</span>
            <span className="record-loan__toggle-sub">{addToMoney ? 'Record the borrowed amount as money received in your wallet.' : 'Tracking only: no money will be added to your wallet or envelopes.'}</span>
          </div>
          <button
            role="switch"
            aria-label="Add loan amount to my money"
            aria-checked={addToMoney}
            onClick={() => setAddToMoney(v => !v)}
            className={`toggle-switch${addToMoney ? ' toggle-switch--on' : ''}`}
          />
        </div>

        {error && <p style={{ color: 'var(--color-danger)', fontSize: 13 }}>{error}</p>}

        <button onClick={handleSave} disabled={busy} className="btn btn--primary btn--block">
          {busy ? 'Saving…' : 'Save loan'}
        </button>
          </>
        )}
        {error && (pending || !pendingReady) && <p role="alert" style={{ color: 'var(--color-danger)', fontSize: 13 }}>{error}</p>}
      </div>
    </BottomSheet>
  )
}

function EditLoanTermsSheet({ open, loan, onClose, onDone }: {
  open: boolean
  loan: LoanView | null
  onClose: () => void
  onDone: () => Promise<void>
}) {
  const currency = useStore(s => s.currency)
  const [monthly, setMonthly] = useState('')
  const [annualRate, setAnnualRate] = useState('0')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open || !loan) return
    setMonthly(minorUnitsToInput(loan.monthly_cents, currency))
    setAnnualRate(loan.annual_interest_rate_bps === null
      ? ''
      : (loan.annual_interest_rate_bps / 100).toFixed(2))
    setError('')
  }, [open, loan, currency])

  const save = async () => {
    if (!loan) return
    const rate = Number.parseFloat(annualRate)
    if (!annualRate.trim() || !Number.isFinite(rate) || rate < 0 || rate > 1000) {
      setError('Enter an annual interest rate between 0% and 1000%.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await apiFetch(`/loans/${loan.id}/terms`, {
        method: 'PATCH',
        body: {
          monthly_cents: parseMinorUnits(monthly || '0', currency),
          annual_interest_rate_bps: Math.round(rate * 100),
        },
      })
      await onDone()
      showToast('Loan plan updated.')
      onClose()
    } catch (e: unknown) {
      const err = e as { detail?: string }
      setError(err?.detail ?? 'Could not update the loan plan.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="Edit loan plan">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="field">
          <label className="field__label">Minimum monthly payment ({currency})</label>
          <input
            value={monthly}
            onChange={event => setMonthly(event.target.value)}
            type="number"
            min="0"
            step={10 ** -currencyFractionDigits(currency)}
            inputMode="decimal"
            className="field__input"
          />
        </div>
        <div className="field">
          <label className="field__label">Annual interest rate (%)</label>
          <input
            value={annualRate}
            onChange={event => setAnnualRate(event.target.value)}
            type="number"
            min="0"
            max="1000"
            step="0.01"
            inputMode="decimal"
            className="field__input"
          />
        </div>
        {error && <p role="alert" style={{ color: 'var(--color-danger)', fontSize: 13 }}>{error}</p>}
        <button type="button" onClick={() => void save()} disabled={busy || !loan} className="btn btn--primary btn--block">
          {busy ? 'Saving…' : 'Save loan plan'}
        </button>
      </div>
    </BottomSheet>
  )
}
