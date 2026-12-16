import { useEffect, useState, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AlertTriangle, Calendar, TrendingDown, Target, TrendingUp, Zap, Link2, Plus } from 'lucide-react'
import { useStore } from '@/store'
import { apiFetch, newKey } from '@/lib/api'
import { safeDecrypt, safeEncrypt } from '@/lib/crypto'
import { formatMoney } from '@/lib/money'
import { currencyFractionDigits, minorUnitsToInput, parseMinorUnits } from '@/lib/money'
import { mapSummary, type SummaryApi } from '@/lib/summary'
import { showToast } from '@/components/Toast'
import { BottomSheet } from '@/components/BottomSheet'
import { AmountKeypad } from '@/components/AmountKeypad'
import { claimPendingLoan, clearPendingLoan, loadPendingLoan, type StoredPendingLoan } from '@/lib/loanRetry'
import './loans/loans.css'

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

const EXTRA_OPTIONS = [0, 500, 1000, 2000, 3000, 5000, 10000]

const LOAN_CATEGORIES = [
  'Bank Loan', 'SACCO Loan', 'Credit Card', 'Personal Loan',
  'Fuliza', 'M-Shwari', 'KCB M-Pesa', 'Tala', 'Branch', 'Hustler Fund', 'Other',
]

function dueDateLabel(dueDay: number | null): { label: string; daysLeft: number } {
  if (!dueDay) return { label: '', daysLeft: 0 }
  const now = new Date()
  const due = new Date(now.getFullYear(), now.getMonth(), dueDay)
  if (due < now) due.setMonth(due.getMonth() + 1)
  const daysLeft = Math.ceil((due.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
  const label = due.toLocaleDateString('en-KE', { day: 'numeric', month: 'short' })
  return { label, daysLeft }
}

function priorityLabel(
  loan: LoanView,
  order: string[],
  strategy: 'snowball' | 'avalanche',
): { text: string; target: boolean } {
  const idx = order.indexOf(loan.id)
  if (idx < 0) return { text: '', target: false }
  const pos = idx + 1
  const isFirst = pos === 1
  return {
    text: isFirst
      ? `Priority: #${pos} — Payoff Target!`
      : `Priority: #${pos} (${strategy === 'snowball' ? 'Snowball' : 'Avalanche'} Order)`,
    target: isFirst,
  }
}

export function LoansScreen() {
  const { _hasHydrated, currency, locale } = useStore()
  const [searchParams, setSearchParams] = useSearchParams()
  const [loans, setLoans] = useState<LoanView[]>([])
  const [loading, setLoading] = useState(true)
  const [strategy, setStrategy] = useState<'snowball' | 'avalanche'>('snowball')
  const [extraCents, setExtraCents] = useState(2000)
  const [plan, setPlan] = useState<PayoffPlan | null>(null)
  const [basePlan, setBasePlan] = useState<PayoffPlan | null>(null)
  const [planning, setPlanning] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const [showCalc, setShowCalc] = useState(false)
  const [payLoanId, setPayLoanId] = useState<string | null>(null)
  const [editLoanId, setEditLoanId] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'active' | 'paid'>('active')

  const refresh = useCallback(async () => {
    const raw = await apiFetch<LoanState[]>('/loans')
    const currentDek = useStore.getState().dek
    const decoded: LoanView[] = await Promise.all(raw.map(async l => ({
      ...l,
      lenderPlain: l.lender_enc ? await safeDecrypt(l.lender_enc, currentDek) : 'Loan',
    })))
    setLoans(decoded)
    setPlan(null)
    setLoading(false)
  }, [])

  useEffect(() => {
    if (!_hasHydrated) return
    refresh().catch(() => setLoading(false))
  }, [_hasHydrated, refresh])

  useEffect(() => {
    if (searchParams.get('action') === 'new') {
      setShowNew(true)
      setSearchParams({}, { replace: true })
    }
  }, [searchParams, setSearchParams])

  const calcPlan = useCallback(async (strat: 'snowball' | 'avalanche', extra: number) => {
    const active = loans.filter(l => l.owed_cents > 0)
    if (active.length === 0) return
    const missing = active.some(l => l.monthly_cents <= 0 || l.annual_interest_rate_bps === null)
    if (missing) return
    setPlanning(true)
    try {
      const [result, base] = await Promise.all([
        apiFetch<PayoffPlan>('/loans/payoff-plan', { method: 'POST', body: { strategy: strat, extra_payment_cents: extra } }),
        extra > 0
          ? apiFetch<PayoffPlan>('/loans/payoff-plan', { method: 'POST', body: { strategy: strat, extra_payment_cents: 0 } })
          : Promise.resolve(null),
      ])
      setPlan(result)
      if (base) setBasePlan(base)
      else setBasePlan(result)
    } catch { /* silent */ }
    finally { setPlanning(false) }
  }, [loans])

  useEffect(() => {
    if (loans.length > 0) void calcPlan(strategy, extraCents)
  }, [strategy, extraCents, loans.length])

  const activeLoans = loans.filter(l => l.owed_cents > 0)
  const paidOffLoans = loans.filter(l => l.owed_cents <= 0)
  const totalOwed = activeLoans.reduce((s, l) => s + l.owed_cents, 0)
  const totalMonthly = activeLoans.reduce((s, l) => s + l.monthly_cents, 0)
  const payoffOrder = plan?.payoff_order ?? []

  const sliderMax = 20000
  const sliderPct = Math.round((extraCents / sliderMax) * 100)
  const monthsSaved = (plan && basePlan && extraCents > 0)
    ? Math.max(0, basePlan.months - plan.months)
    : 0

  return (
    <div className="lk-screen">
      {/* ── Header ── */}
      <div className="lk-header">
        <div>
          <h1 className="lk-header__title">Loans &amp; Debt Tracker</h1>
          <p className="lk-header__sub">Crush your debt using structured payoff plans · Zero-based debt payoff</p>
        </div>
        <div className="lk-header__actions">
          <button className="lk-btn-primary" onClick={() => setShowNew(true)}>
            <Plus size={16} strokeWidth={2.5} /> Add Loan
          </button>
          <button className="lk-btn-outline" onClick={() => setShowCalc(true)}>
            Debt Strategy Calculator
          </button>
        </div>
      </div>

      {/* ── Mobile hero ── */}
      <div className="lk-mob-hero">
        <div className="lk-mob-hero__label">Total Debt:</div>
        <div className="lk-mob-hero__amount">{formatMoney(totalOwed, currency)}</div>
        <div className="lk-mob-hero__sub">
          Monthly Min: {formatMoney(totalMonthly, currency)}
          {plan ? ` · Projected: ${new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric' }).format(new Date(plan.projected_payoff_date + 'T12:00:00'))}` : ''}
        </div>
        {plan && (
          <div className="lk-mob-hero__pill">
            <TrendingDown size={13} /> Save {formatMoney(plan.total_interest_cents, currency)} interest
          </div>
        )}
      </div>

      {/* ── Summary cards (desktop/tablet) ── */}
      <div className="lk-summary-row">
        <div className="lk-summary-card">
          <div className="lk-summary-card__body">
            <div className="lk-summary-card__label">Total Debt Remaining</div>
            <div className="lk-summary-card__value">{loading ? '—' : formatMoney(totalOwed, currency)}</div>
            <div className="lk-summary-card__sub">Across {activeLoans.length} tracked account{activeLoans.length !== 1 ? 's' : ''}</div>
          </div>
          <div className="lk-summary-card__icon lk-summary-card__icon--alert">
            <AlertTriangle size={18} />
          </div>
        </div>
        <div className="lk-summary-card">
          <div className="lk-summary-card__body">
            <div className="lk-summary-card__label">Monthly Minimums</div>
            <div className="lk-summary-card__value">{loading ? '—' : formatMoney(totalMonthly, currency)}</div>
            <div className="lk-summary-card__sub">Required total monthly payment</div>
          </div>
          <div className="lk-summary-card__icon lk-summary-card__icon--cal">
            <Calendar size={18} />
          </div>
        </div>
        <div className="lk-summary-card">
          <div className="lk-summary-card__body">
            <div className="lk-summary-card__label">Debt-Free Date Projected</div>
            <div className="lk-summary-card__value">
              {plan
                ? new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric' }).format(new Date(plan.projected_payoff_date + 'T12:00:00'))
                : planning ? '…' : '—'}
            </div>
            {plan && (
              <div className="lk-interest-pill">
                <TrendingDown size={12} /> Save {formatMoney(plan.total_interest_cents, currency)} interest
              </div>
            )}
          </div>
          <div className="lk-summary-card__icon lk-summary-card__icon--date">
            <Target size={18} />
          </div>
        </div>
      </div>

      {/* ── Mobile strategy ── */}
      <div className="lk-mob-strategy">
        {(['snowball', 'avalanche'] as const).map(s => (
          <button key={s} className={`lk-mob-strategy__btn${strategy === s ? ' lk-mob-strategy__btn--active' : ''}`}
            onClick={() => setStrategy(s)}>
            {s === 'snowball' ? 'Snowball (Smallest)' : 'Avalanche'}
          </button>
        ))}
      </div>

      {/* ── Mobile extra payment ── */}
      <div className="lk-mob-extra">
        <span className="lk-mob-extra__label">Extra Payment:</span>
        <select className="lk-mob-extra__select" value={extraCents}
          onChange={e => setExtraCents(Number(e.target.value))}>
          {EXTRA_OPTIONS.map(v => (
            <option key={v} value={v}>{v === 0 ? 'None' : `+ ${formatMoney(v, currency)}/mo`}</option>
          ))}
        </select>
      </div>

      {/* ── Strategy + slider (desktop/tablet) ── */}
      <div className="lk-strategy-row">
        <div className="lk-strategy-options">
          <button className={`lk-strategy-btn${strategy === 'snowball' ? ' lk-strategy-btn--active' : ''}`}
            onClick={() => setStrategy('snowball')}>
            <span className="lk-strategy-btn__icon"><Target size={14} /></span>
            <span>Debt Snowball<br /><small style={{ fontWeight: 400, opacity: .8 }}>(Smallest First)</small></span>
          </button>
          <button className={`lk-strategy-btn${strategy === 'avalanche' ? ' lk-strategy-btn--active' : ''}`}
            onClick={() => setStrategy('avalanche')}>
            <span className="lk-strategy-btn__icon"><TrendingUp size={14} /></span>
            <span>Debt Avalanche<br /><small style={{ fontWeight: 400, opacity: .8 }}>(Highest Interest First)</small></span>
          </button>
        </div>
        <div className="lk-strategy-divider" />
        <div className="lk-slider-section">
          <div className="lk-slider-label">
            Extra Payment Slider:
            <span>+ {formatMoney(extraCents, currency)} / mo</span>
          </div>
          <div className="lk-slider-track">
            <div className="lk-slider-fill" style={{ width: `${sliderPct}%` }} />
            <input type="range" className="lk-slider" min={0} max={sliderMax} step={500}
              value={extraCents} onChange={e => setExtraCents(Number(e.target.value))} />
          </div>
          <div className="lk-slider-hint">
            {extraCents > 0 && monthsSaved > 0
              ? `Accelerates payoff by ${monthsSaved} months`
              : extraCents > 0
                ? 'Recalculating…'
                : 'No extra payment'}
          </div>
        </div>
      </div>

      {/* ── Payday Splitter connection note ── */}
      {activeLoans.length > 0 && (
        <div className="lk-payday-note">
          <Zap size={14} className="lk-payday-note__icon" />
          <span>
            <strong>Payday Splitter tip:</strong> In <a href="/app/routine" style={{ color: 'var(--lk-green)', textDecoration: 'underline' }}>Income Routine</a>, link your Debt Payoff envelope to automatically fund loan repayments every payday.
          </span>
        </div>
      )}

      {/* ── Active / Paid-off tab bar ── */}
      {(activeLoans.length > 0 || paidOffLoans.length > 0) && (
        <div className="lk-tab-bar">
          <button className={`lk-tab-btn${activeTab === 'active' ? ' lk-tab-btn--active' : ''}`}
            onClick={() => setActiveTab('active')}>
            Active loans {activeLoans.length > 0 && <span className="lk-tab-badge">{activeLoans.length}</span>}
          </button>
          <button className={`lk-tab-btn${activeTab === 'paid' ? ' lk-tab-btn--active' : ''}`}
            onClick={() => setActiveTab('paid')}>
            Paid Off 🏆 {paidOffLoans.length > 0 && <span className="lk-tab-badge lk-tab-badge--gold">{paidOffLoans.length}</span>}
          </button>
        </div>
      )}

      {/* ── Loan cards (desktop/tablet) ── */}
      {loading ? (
        <div className="lk-empty"><p>Loading loans…</p></div>
      ) : activeTab === 'paid' ? (
        paidOffLoans.length === 0 ? (
          <div className="lk-empty">
            <div className="lk-empty__icon">🏆</div>
            <p>No paid-off loans yet. Keep going!</p>
          </div>
        ) : (
          <div className="lk-loans-list">
            {paidOffLoans.map(loan => (
              <div key={loan.id} className="lk-loan-card lk-loan-card--paid">
                <div className="lk-loan-card__main">
                  <div className="lk-loan-card__name">{loan.lenderPlain}</div>
                  <div className="lk-loan-card__balance-row">
                    Borrowed: <strong>{formatMoney(loan.borrowed_cents, currency)}</strong> · Fully repaid ✅
                  </div>
                  <div className="lk-progress-track">
                    <div className="lk-progress-fill" style={{ width: '100%', background: 'var(--lk-emerald)' }} />
                  </div>
                  <div className="lk-loan-card__pct">100% paid</div>
                </div>
                <div className="lk-loan-card__mid">
                  <span className="lk-envelope-pill" style={{ background: '#E8F5EF', color: 'var(--lk-emerald)' }}>
                    🏆 Debt eliminated!
                  </span>
                </div>
                <div className="lk-loan-card__actions" />
              </div>
            ))}
          </div>
        )
      ) : activeLoans.length === 0 ? (
        <div className="lk-empty">
          <div className="lk-empty__icon"><TrendingDown size={26} /></div>
          <p>No active loans. Record one to start tracking.</p>
          <button className="lk-btn-primary" onClick={() => setShowNew(true)}>
            <Plus size={15} /> Add Loan
          </button>
        </div>
      ) : (
        <div className="lk-loans-list">
          {activeLoans.map(loan => {
            const pct = loan.total_repay_cents > 0
              ? Math.max(0, Math.min(100, ((loan.total_repay_cents - loan.owed_cents) / loan.total_repay_cents) * 100))
              : 0
            const rate = loan.annual_interest_rate_bps !== null
              ? ` (${(loan.annual_interest_rate_bps / 100).toFixed(1)}% p.a.)`
              : ''
            const { label: dueLabel, daysLeft } = dueDateLabel(loan.due_day)
            const pri = priorityLabel(loan, payoffOrder, strategy)
            return (
              <div key={loan.id} className="lk-loan-card">
                <div className="lk-loan-card__main">
                  <div className="lk-loan-card__name">{loan.lenderPlain}{rate}</div>
                  <div className="lk-loan-card__balance-row">
                    Balance: <strong>{formatMoney(loan.owed_cents, currency)}</strong> of {formatMoney(loan.total_repay_cents, currency)}
                  </div>
                  <div className="lk-progress-track">
                    <div className="lk-progress-fill" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="lk-loan-card__pct">{pct.toFixed(1)}% paid</div>
                  <div className="lk-loan-card__meta">
                    <span className="lk-loan-card__monthly">
                      Monthly Min: {formatMoney(loan.monthly_cents, currency)}
                    </span>
                    {dueLabel && (
                      <span className={`lk-due-pill${daysLeft <= 5 ? ' lk-due-pill--urgent' : ''}`}>
                        <Calendar size={11} /> Due: {dueLabel}{daysLeft <= 14 ? ` · ${daysLeft}d` : ''}
                      </span>
                    )}
                  </div>
                </div>
                <div className="lk-loan-card__mid">
                  <span className="lk-envelope-pill">
                    <Link2 size={11} /> Linked to Debt Payoff Envelope
                  </span>
                  {pri.text && (
                    <span className={`lk-priority-pill${pri.target ? ' lk-priority-pill--target' : ''}`}>
                      {pri.target ? '🎯 ' : ''}{pri.text}
                    </span>
                  )}
                </div>
                <div className="lk-loan-card__actions">
                  <button className="lk-pay-btn" onClick={() => setPayLoanId(loan.id)}>Pay Extra</button>
                  <button className="lk-edit-btn" onClick={() => setEditLoanId(loan.id)}>Edit plan</button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* ── Mobile loan cards ── */}
      {activeLoans.map(loan => {
        const { label: dueLabel, daysLeft } = dueDateLabel(loan.due_day)
        const pri = priorityLabel(loan, payoffOrder, strategy)
        return (
          <div key={`mob-${loan.id}`} className="lk-mob-loan-card">
            <div className="lk-mob-loan-card__top">
              <div>
                <div className="lk-mob-loan-card__name">{loan.lenderPlain}</div>
                {pri.text && (
                  <span className={`lk-priority-pill${pri.target ? ' lk-priority-pill--target' : ''}`} style={{ marginTop: 4, display: 'inline-flex' }}>
                    {pri.target ? '🎯 ' : ''}{pri.text}
                  </span>
                )}
              </div>
              <div className="lk-mob-loan-card__amount">{formatMoney(loan.owed_cents, currency)} left</div>
            </div>
            <div className="lk-mob-loan-card__bottom">
              <span className="lk-envelope-pill"><Link2 size={11} /> Linked to Envelope</span>
              {dueLabel && (
                <span className={`lk-due-pill${daysLeft <= 5 ? ' lk-due-pill--urgent' : ''}`}>
                  <Calendar size={11} /> Due {dueLabel}{daysLeft <= 14 ? ` · ${daysLeft}d` : ''}
                </span>
              )}
              <button className="lk-pay-btn" style={{ padding: '5px 12px', fontSize: 12 }} onClick={() => setPayLoanId(loan.id)}>Pay</button>
            </div>
          </div>
        )
      })}

      {/* ── Mobile paid-off ── */}
      {paidOffLoans.length > 0 && (
        <details className="lk-paid-off">
          <summary>Paid Off 🏆 ({paidOffLoans.length})</summary>
          {paidOffLoans.map(loan => (
            <div key={`mob-paid-${loan.id}`} className="lk-mob-loan-card" style={{ opacity: .7 }}>
              <div className="lk-mob-loan-card__top">
                <div className="lk-mob-loan-card__name">{loan.lenderPlain}</div>
                <span style={{ fontSize: 12, color: 'var(--lk-emerald)', fontWeight: 700 }}>🏆 Paid off</span>
              </div>
            </div>
          ))}
        </details>
      )}

      {/* ── Scheduled payment strip ── */}
      {plan && extraCents > 0 && (
        <div className="lk-scheduled-strip">
          <span className="lk-scheduled-strip__icon"><Zap size={16} /></span>
          <span>
            Next scheduled extra payment: <strong>{formatMoney(extraCents, currency)}</strong> allocated from unallocated funds toward{' '}
            <strong>{loans.find(l => l.id === payoffOrder[0])?.lenderPlain ?? 'top-priority loan'}</strong>.
          </span>
        </div>
      )}

      {/* ── Mobile FAB ── */}
      <button className="lk-fab" aria-label="Add loan" onClick={() => setShowNew(true)}>
        <Plus size={22} strokeWidth={2.5} />
      </button>

      {/* ── Sheets ── */}
      <RecordLoanSheet open={showNew} onClose={() => setShowNew(false)} onDone={refresh} />
      <PayExtraSheet
        open={!!payLoanId}
        loan={loans.find(l => l.id === payLoanId) ?? null}
        onClose={() => setPayLoanId(null)}
        onDone={refresh}
      />
      <EditLoanTermsSheet
        open={!!editLoanId}
        loan={loans.find(l => l.id === editLoanId) ?? null}
        onClose={() => setEditLoanId(null)}
        onDone={refresh}
      />
      <StrategyCalculatorSheet
        open={showCalc}
        onClose={() => setShowCalc(false)}
        loans={activeLoans}
        currency={currency}
        locale={locale}
      />
    </div>
  )
}

// ── Pay Extra Sheet ───────────────────────────────────────────

function PayExtraSheet({ open, loan, onClose, onDone }: {
  open: boolean; loan: LoanView | null; onClose: () => void; onDone: () => Promise<void>
}) {
  const { currency } = useStore()
  const handleConfirm = async (cents: number) => {
    if (!loan) return
    try {
      await apiFetch(`/loans/${loan.id}/pay`, {
        method: 'POST', body: { amount_cents: cents }, idempotencyKey: newKey(), offlineFallback: true,
      })
      await onDone()
      showToast(`Payment of ${formatMoney(cents, currency)} logged toward ${loan.lenderPlain}.`)
      onClose()
    } catch { showToast('Could not log payment. Check your connection and try again.') }
  }
  return (
    <BottomSheet open={open} onClose={onClose} title={`Pay Extra — ${loan?.lenderPlain ?? ''}`}>
      {loan && (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 16, fontSize: 13, color: 'var(--color-text-muted)' }}>
            <span>Outstanding balance: <strong style={{ color: 'var(--color-text)' }}>{formatMoney(loan.owed_cents, currency)}</strong></span>
            <span>Monthly minimum: <strong style={{ color: 'var(--color-text)' }}>{formatMoney(loan.monthly_cents, currency)}</strong></span>
            <span>Set aside in envelope: <strong style={{ color: 'var(--color-text)' }}>{formatMoney(loan.envelope_balance_cents, currency)}</strong></span>
          </div>
          <p style={{ fontSize: 12, color: 'var(--color-text-muted)', marginBottom: 12 }}>
            This records a payment in Pockiva only. It does not transfer money to your lender.
            Make the actual payment through your bank or mobile money separately.
          </p>
          <AmountKeypad onConfirm={handleConfirm} maxCents={loan.owed_cents} />
        </>
      )}
    </BottomSheet>
  )
}

// ── Edit Loan Terms Sheet ─────────────────────────────────────

function EditLoanTermsSheet({ open, loan, onClose, onDone }: {
  open: boolean; loan: LoanView | null; onClose: () => void; onDone: () => Promise<void>
}) {
  const { currency } = useStore()
  const [monthly, setMonthly] = useState('')
  const [annualRate, setAnnualRate] = useState('')
  const [dueDay, setDueDay] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open || !loan) return
    setMonthly(minorUnitsToInput(loan.monthly_cents, currency))
    setAnnualRate(loan.annual_interest_rate_bps === null ? '' : (loan.annual_interest_rate_bps / 100).toFixed(2))
    setDueDay(loan.due_day ? String(loan.due_day) : '')
    setError('')
  }, [open, loan, currency])

  const save = async () => {
    if (!loan) return
    const rate = Number.parseFloat(annualRate)
    if (!annualRate.trim() || !Number.isFinite(rate) || rate < 0 || rate > 1000) {
      setError('Enter an annual interest rate between 0% and 1000%.'); return
    }
    setBusy(true); setError('')
    try {
      await apiFetch(`/loans/${loan.id}/terms`, {
        method: 'PATCH',
        body: {
          monthly_cents: parseMinorUnits(monthly || '0', currency),
          annual_interest_rate_bps: Math.round(rate * 100),
          due_day: dueDay ? parseInt(dueDay) : null,
        },
      })
      await onDone()
      showToast('Loan plan updated.')
      onClose()
    } catch (e: unknown) {
      const err = e as { detail?: string }
      setError(err?.detail ?? 'Could not update the loan plan.')
    } finally { setBusy(false) }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="Edit loan plan">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="field">
          <label className="field__label">Minimum monthly payment ({useStore.getState().currency})</label>
          <input value={monthly} onChange={e => setMonthly(e.target.value)} type="number" min="0"
            step={10 ** -currencyFractionDigits(useStore.getState().currency)} inputMode="decimal" className="field__input" />
        </div>
        <div className="field">
          <label className="field__label">Annual interest rate (%)</label>
          <input value={annualRate} onChange={e => setAnnualRate(e.target.value)} type="number"
            min="0" max="1000" step="0.01" inputMode="decimal" className="field__input" />
        </div>
        <div className="field">
          <label className="field__label">Due day of month (optional)</label>
          <input value={dueDay} onChange={e => setDueDay(e.target.value)} type="number"
            inputMode="numeric" placeholder="e.g. 25" min="1" max="31" className="field__input" />
        </div>
        {error && <p role="alert" style={{ color: 'var(--color-danger)', fontSize: 13 }}>{error}</p>}
        <button type="button" onClick={() => void save()} disabled={busy || !loan} className="btn btn--primary btn--block">
          {busy ? 'Saving…' : 'Save loan plan'}
        </button>
      </div>
    </BottomSheet>
  )
}

// ── Strategy Calculator Sheet ─────────────────────────────────

function StrategyCalculatorSheet({ open, onClose, loans, currency, locale }: {
  open: boolean; onClose: () => void; loans: LoanView[]; currency: string; locale: string
}) {
  const [extra, setExtra] = useState('0')
  const [snowball, setSnowball] = useState<PayoffPlan | null>(null)
  const [avalanche, setAvalanche] = useState<PayoffPlan | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const missingTerms = loans.some(l => l.monthly_cents <= 0 || l.annual_interest_rate_bps === null)

  const compare = async () => {
    setBusy(true); setError('')
    try {
      const extraCents = parseMinorUnits(extra || '0', currency)
      const [sb, av] = await Promise.all([
        apiFetch<PayoffPlan>('/loans/payoff-plan', { method: 'POST', body: { strategy: 'snowball', extra_payment_cents: extraCents } }),
        apiFetch<PayoffPlan>('/loans/payoff-plan', { method: 'POST', body: { strategy: 'avalanche', extra_payment_cents: extraCents } }),
      ])
      setSnowball(sb); setAvalanche(av)
    } catch (e: unknown) {
      const err = e as { detail?: string }
      setError(err?.detail ?? 'Could not calculate plans.')
    } finally { setBusy(false) }
  }

  const fmt = (plan: PayoffPlan) =>
    new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' })
      .format(new Date(plan.projected_payoff_date + 'T12:00:00'))

  return (
    <BottomSheet open={open} onClose={onClose} title="Debt Strategy Calculator">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <p style={{ fontSize: 13, color: 'var(--color-text-muted)', margin: 0 }}>
          Compare Snowball (smallest balance first) vs Avalanche (highest interest first).
          Interest is estimated monthly from APR; fees and rate changes are not included.
        </p>
        {missingTerms && (
          <p style={{ fontSize: 12, color: 'var(--color-text-muted)', background: 'var(--lk-amber-pale)', padding: '8px 12px', borderRadius: 8 }}>
            Set a minimum payment and APR for every loan using <strong>Edit plan</strong> before comparing.
          </p>
        )}
        <div className="field">
          <label className="field__label">Extra monthly payment ({currency})</label>
          <input value={extra} onChange={e => setExtra(e.target.value)} type="number" min="0"
            step={10 ** -currencyFractionDigits(currency)} inputMode="decimal" placeholder="0" className="field__input" />
        </div>
        {error && <p role="alert" style={{ color: 'var(--color-danger)', fontSize: 13 }}>{error}</p>}
        <button className="btn btn--primary btn--block" disabled={busy || missingTerms} onClick={() => void compare()}>
          {busy ? 'Calculating…' : 'Compare strategies'}
        </button>
        {snowball && avalanche && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 4 }}>
            {([['Snowball', snowball], ['Avalanche', avalanche]] as const).map(([label, p]) => (
              <div key={label} style={{ background: 'var(--lk-pale)', borderRadius: 10, padding: '12px 14px' }}>
                <strong style={{ fontSize: 13, color: 'var(--lk-green)' }}>{label}</strong>
                <div style={{ fontSize: 13, marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span>Payoff: <strong>{fmt(p)}</strong></span>
                  <span>{p.months} months</span>
                  <span>Interest: {formatMoney(p.total_interest_cents, currency)}</span>
                  <span>Total paid: {formatMoney(p.total_payments_cents, currency)}</span>
                </div>
              </div>
            ))}
            {avalanche.total_interest_cents < snowball.total_interest_cents && (
              <div style={{ gridColumn: '1/-1', fontSize: 12, color: 'var(--lk-muted)', background: 'var(--lk-surface)', borderRadius: 8, padding: '8px 12px', border: '1px solid var(--lk-border)' }}>
                Avalanche saves you <strong>{formatMoney(snowball.total_interest_cents - avalanche.total_interest_cents, currency)}</strong> in interest.
                Snowball may feel faster due to early wins.
              </div>
            )}
          </div>
        )}
      </div>
    </BottomSheet>
  )
}

// ── Record Loan Sheet ─────────────────────────────────────────

function RecordLoanSheet({ open, onClose, onDone }: {
  open: boolean; onClose: () => void; onDone: () => Promise<void>
}) {
  const { dek, userId, currency } = useStore()
  const [lender, setLender] = useState('')
  const [category, setCategory] = useState('')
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

  const reset = () => {
    setLender(''); setCategory(''); setAmount(''); setTotalRepay(''); setOwed('')
    setMonthly(''); setAnnualRate(''); setDueDay(''); setAddToMoney(true); setError('')
  }

  useEffect(() => {
    if (!open) return
    let active = true
    setPending(null); setPendingReady(false); setError('')
    if (!userId || !dek) { setError('Unlock your account before recording a loan.'); return }
    loadPendingLoan(userId, dek).then(saved => {
      if (active) { setPending(saved); setPendingReady(true) }
    }).catch(() => { if (active) setError('Could not read the saved loan request.') })
    return () => { active = false }
  }, [open, userId, dek])

  const sendPending = async (saved: StoredPendingLoan, accountId: string, accountDek: CryptoKey) => {
    if (useStore.getState().userId !== accountId || useStore.getState().dek !== accountDek)
      throw new Error('Your account changed. Unlock the original account to retry.')
    try {
      await apiFetch('/loans', {
        method: 'POST', body: saved.request.body, idempotencyKey: saved.request.key,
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
    } catch { showToast('Loan saved, but balances could not refresh. Reopen Home to check.') }
    reset(); onClose()
  }

  const retryPending = async () => {
    if (!pending || !userId || !dek || busy) return
    setBusy(true); setError('')
    try { await sendPending(pending, userId, dek) }
    catch (f) { setError(f instanceof Error ? f.message : 'Could not confirm. Retry safely.') }
    finally { setBusy(false) }
  }

  const cancelPending = async () => {
    if (!pending || !userId || !dek || busy) return
    setBusy(true); setError('')
    try {
      if (useStore.getState().userId !== userId || useStore.getState().dek !== dek)
        throw new Error('Your account changed.')
      const result = await apiFetch<{ saved: boolean }>('/loans/cancel-pending', {
        method: 'POST', body: { idempotency_key: pending.request.key },
      })
      if (result.saved) { await sendPending(pending, userId, dek) }
      else {
        await clearPendingLoan(userId, pending.ciphertext)
        setPending(null)
        setError('Pending request cancelled. You can enter a loan again.')
      }
    } catch (f) { setError(f instanceof Error ? f.message : 'Could not confirm cancellation.') }
    finally { setBusy(false) }
  }

  const handleSave = async () => {
    if (!dek || !userId || !pendingReady || pending || busy) return
    if (!lender.trim()) { setError('Enter the lender name.'); return }
    const amountCents = parseMinorUnits(amount || '0', currency)
    if (amountCents <= 0) { setError('Enter the loan amount.'); return }
    const totalRepayCents = parseMinorUnits(totalRepay || '0', currency)
    if (totalRepayCents < amountCents) { setError('Total repayment cannot be less than the amount borrowed.'); return }
    const owedCents = parseMinorUnits(owed || '0', currency)
    if (owedCents < 0 || owedCents > totalRepayCents) { setError('Amount owed must be between zero and total repayment.'); return }
    const annualRatePercent = annualRate.trim() ? Number.parseFloat(annualRate) : null
    if (annualRatePercent !== null && (!Number.isFinite(annualRatePercent) || annualRatePercent < 0 || annualRatePercent > 1000)) {
      setError('Enter an annual interest rate between 0% and 1000%.'); return
    }
    setBusy(true); setError('')
    try {
      const lenderEnc = await safeEncrypt(lender.trim(), dek)
      const { epoch } = await apiFetch<{ epoch: number }>('/loans/creation-epoch')
      if (useStore.getState().userId !== userId || useStore.getState().dek !== dek)
        throw new Error('Your account changed. Unlock the original account before saving.')
      const saved = await claimPendingLoan(userId, dek, {
        key: newKey(), epoch,
        body: {
          lender_enc: lenderEnc, name_enc: lenderEnc,
          borrowed_cents: amountCents, total_repay_cents: totalRepayCents,
          owed_cents: owedCents,
          monthly_cents: parseMinorUnits(monthly || '0', currency),
          annual_interest_rate_bps: annualRatePercent === null ? null : Math.round(annualRatePercent * 100),
          due_day: dueDay ? parseInt(dueDay) : null,
          record_received: addToMoney, ring_fence: false,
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
      setError(e instanceof Error ? e.message : typeof detail === 'string' ? detail : 'Could not confirm the save.')
    } finally { setBusy(false) }
  }

  return (
    <BottomSheet open={open} onClose={() => { if (!busy) { reset(); onClose() } }} title="Add Loan">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {!pendingReady ? <p>Checking for a previous loan request…</p>
          : pending ? (
            <>
              <p style={{ fontSize: 13 }}>A previous loan save could not be confirmed. Retry it safely, or cancel before recording another.</p>
              <button onClick={retryPending} disabled={busy} className="btn btn--primary btn--block">
                {busy ? 'Retrying…' : 'Retry previous loan'}
              </button>
              <button onClick={cancelPending} disabled={busy} className="btn btn--block">Cancel pending request</button>
            </>
          ) : (
            <>
              <div className="field">
                <label className="field__label">Lender name</label>
                <input value={lender} onChange={e => setLender(e.target.value)} placeholder="e.g. Equity Bank, SACCO, Tala" className="field__input" />
              </div>
              <div className="field">
                <label className="field__label">Loan category</label>
                <select value={category} onChange={e => setCategory(e.target.value)} className="field__input">
                  <option value="">Select category…</option>
                  {LOAN_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="field">
                  <label className="field__label">Amount borrowed ({currency})</label>
                  <input value={amount} onChange={e => setAmount(e.target.value)} type="number"
                    step={10 ** -currencyFractionDigits(currency)} inputMode="decimal" placeholder="0" className="field__input" />
                </div>
                <div className="field">
                  <label className="field__label">Total repayment ({currency})</label>
                  <input value={totalRepay} onChange={e => setTotalRepay(e.target.value)} type="number"
                    step={10 ** -currencyFractionDigits(currency)} inputMode="decimal" placeholder="0" className="field__input" />
                </div>
              </div>
              <div className="field">
                <label className="field__label">Currently owed ({currency})</label>
                <input value={owed} onChange={e => setOwed(e.target.value)} type="number"
                  step={10 ** -currencyFractionDigits(currency)} inputMode="decimal" placeholder="0" className="field__input" />
                <span style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>Remaining balance after any payments already made.</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="field">
                  <label className="field__label">Monthly minimum ({currency})</label>
                  <input value={monthly} onChange={e => setMonthly(e.target.value)} type="number"
                    step={10 ** -currencyFractionDigits(currency)} inputMode="decimal" placeholder="0" className="field__input" />
                </div>
                <div className="field">
                  <label className="field__label">Annual interest rate (%)</label>
                  <input value={annualRate} onChange={e => setAnnualRate(e.target.value)} type="number"
                    min="0" max="1000" step="0.01" inputMode="decimal" placeholder="Unknown" className="field__input" />
                </div>
              </div>
              <div className="field">
                <label className="field__label">Due day of month (optional)</label>
                <input value={dueDay} onChange={e => setDueDay(e.target.value)} type="number"
                  inputMode="numeric" placeholder="e.g. 25" min="1" max="31" className="field__input" />
              </div>
              <div className="record-loan__toggle-row">
                <div>
                  <span className="record-loan__toggle-label">Add loan amount to my money</span>
                  <span className="record-loan__toggle-sub">
                    {addToMoney ? 'Record the borrowed amount as money received in your wallet.' : 'Tracking only: no money added to wallet.'}
                  </span>
                </div>
                <button role="switch" aria-checked={addToMoney} aria-label="Add loan amount to my money"
                  onClick={() => setAddToMoney(v => !v)}
                  className={`toggle-switch${addToMoney ? ' toggle-switch--on' : ''}`} />
              </div>
              {error && <p role="alert" style={{ color: 'var(--color-danger)', fontSize: 13 }}>{error}</p>}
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
