import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BottomSheet } from '@/components/BottomSheet'
import { AmountKeypad } from '@/components/AmountKeypad'
import { MoneyText } from '@/components/MoneyText'
import { useStore, type SummaryState } from '@/store'
import { showToast } from '@/components/Toast'
import { apiFetch, newKey, getToken } from '@/lib/api'
import { formatMoney } from '@/lib/money'
import { safeDecrypt, safeEncrypt } from '@/lib/crypto'
import { envelopeGroupDefaults } from '@/components/EnvelopeIdentityPicker'
import { PiggyBank, Lock, Unlock, ArrowDownLeft, ArrowUpRight, Plus, Target } from 'lucide-react'

interface SavingsState {
  balance_cents: number
  lock_until: string | null
  history: { id: string; kind: string; amount_cents: number; created_at: string }[]
}

interface SavingsGoal {
  id: string
  name: string
  targetCents: number
  balanceCents: number
}

interface EnvelopeGoalData {
  id: string
  name_enc: string | null
  group_code: string | null
  goal_cents: number
  balance_cents: number
}

interface SummaryResponse {
  bank_balance_cents: number
  wallet_cents: number
  envelopes_total_cents: number
  savings_cents: number
  total_owed_cents: number
  net_position_cents: number
  monthly_plan_cents: number
  still_to_fund_cents: number
  monthly_income_cents: number
  monthly_expenses_cents: number
  safe_to_spend_cents: number | null
  upcoming_bills_cents: number
  bill_envelope_covered_cents: number
  upcoming_bills_count: number
  currency: string
}

function shareProgressCard(progress: number) {
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1080
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    showToast('Could not create the progress card on this device.')
    return
  }
  ctx.fillStyle = '#075b43'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.textAlign = 'center'
  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 54px sans-serif'
  ctx.fillText('POCKIVA', 540, 180)
  ctx.font = 'bold 180px sans-serif'
  ctx.fillText(`${progress}%`, 540, 555)
  ctx.font = '48px sans-serif'
  ctx.fillText('of my savings goal reached', 540, 650)
  ctx.font = '36px sans-serif'
  ctx.fillText('Little by little adds up.', 540, 850)
  canvas.toBlob(blob => {
    if (!blob) {
      showToast('Could not create the progress card. Please try again.')
      return
    }
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'pockiva-progress.png'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }, 'image/png')
}

function mapSummary(raw: SummaryResponse): SummaryState {
  return {
    bankBalanceCents: raw.bank_balance_cents,
    walletCents: raw.wallet_cents,
    envelopesTotalCents: raw.envelopes_total_cents,
    savingsCents: raw.savings_cents,
    totalOwedCents: raw.total_owed_cents,
    netPositionCents: raw.net_position_cents,
    monthlyPlanCents: raw.monthly_plan_cents,
    stillToFundCents: raw.still_to_fund_cents,
    monthlyIncomeCents: raw.monthly_income_cents,
    monthlyExpensesCents: raw.monthly_expenses_cents,
    safeToSpendCents: raw.safe_to_spend_cents,
    upcomingBillsCents: raw.upcoming_bills_cents,
    billEnvelopeCoveredCents: raw.bill_envelope_covered_cents,
    upcomingBillsCount: raw.upcoming_bills_count,
    currency: raw.currency,
  }
}

export function SavingsPanel({ newGoalRequest = 0, onNewGoalHandled, overviewCards }: {
  newGoalRequest?: number
  onNewGoalHandled?: () => void
  overviewCards?: ReactNode
}) {
  const { _hasHydrated, dek, summary, setSummary } = useStore()
  const [showMoveIn, setShowMoveIn] = useState(false)
  const [showMoveOut, setShowMoveOut] = useState(false)
  const [showLock, setShowLock] = useState(false)
  const [showGoalSheet, setShowGoalSheet] = useState(false)
  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null)
  const [contributingGoal, setContributingGoal] = useState<SavingsGoal | null>(null)
  const [savings, setSavings] = useState<SavingsState | null>(null)
  const [goals, setGoals] = useState<SavingsGoal[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [goalsLoading, setGoalsLoading] = useState(true)
  const [goalsError, setGoalsError] = useState('')

  const token = getToken()

  useEffect(() => {
    if (newGoalRequest > 0) {
      setEditingGoal(null)
      setShowGoalSheet(true)
      onNewGoalHandled?.()
    }
  }, [newGoalRequest, onNewGoalHandled])

  const refresh = async () => {
    try {
      setSavings(await apiFetch<SavingsState>('/savings'))
      setLoadError('')
    } catch {
      setLoadError('Savings could not be loaded. Check your connection and try again.')
    } finally {
      setLoading(false)
    }
  }

  const refreshGoals = async () => {
    setGoalsLoading(true)
    try {
      const raw = await apiFetch<EnvelopeGoalData[]>('/envelopes')
      const currentDek = useStore.getState().dek
      const goalRows = raw.filter(item => item.goal_cents > 0 || item.group_code === 'goals')
      const decoded = await Promise.all(goalRows.map(async item => ({
        id: item.id,
        name: currentDek && item.name_enc ? await safeDecrypt(item.name_enc, currentDek) : 'Private savings goal',
        targetCents: item.goal_cents,
        balanceCents: item.balance_cents,
      })))
      setGoals(decoded)
      setGoalsError('')
    } catch {
      setGoalsError('Savings goals could not be loaded. Check your connection and try again.')
    } finally {
      setGoalsLoading(false)
    }
  }

  useEffect(() => {
    if (!_hasHydrated || !token) return
    setLoading(true)
    void refresh()
    void refreshGoals()
  }, [token, _hasHydrated, dek])

  const refreshGoalBalances = async () => {
    await refreshGoals()
    try {
      const latest = await apiFetch<SummaryResponse>('/summary')
      setSummary(mapSummary(latest))
    } catch {
      showToast('Goal updated, but the balance summary could not refresh. Reload to verify it.')
    }
  }

  const openNewGoal = () => {
    setEditingGoal(null)
    setShowGoalSheet(true)
  }

  const openTargetEditor = (goal: SavingsGoal) => {
    setEditingGoal(goal)
    setShowGoalSheet(true)
  }

  const closeGoalSheet = () => {
    setShowGoalSheet(false)
    setEditingGoal(null)
  }

  const isLocked = savings?.lock_until && new Date(savings.lock_until + 'T23:59:59') > new Date()
  const hasBalance = savings !== null && savings.balance_cents > 0

  return (
    <div className={`screen-content savings-page${overviewCards ? ' savings-page--dashboard' : ''}`}>
      {!overviewCards && <header className="savings-intro">
        <div>
          <span className="savings-eyebrow">POCKIVA SAVINGS</span>
          <h2>Build toward the things that matter.</h2>
          <p>Set personal targets and track what you move into them. Savings are recorded in Pockiva; bank transfers and investment returns are not connected.</p>
        </div>
        <div className="savings-intro-actions">
          <button className="savings-action savings-action--primary" onClick={openNewGoal}>
            <Plus size={16} /> Create a goal
          </button>
          <div className="savings-intro-mark" aria-hidden="true">
            <PiggyBank size={28} />
          </div>
        </div>
      </header>}

      <div className={overviewCards ? 'savings-overview-grid' : undefined}>
      <section className="savings-goals-section" aria-labelledby="savings-goals-heading">
        <div className="savings-goals-heading">
          <div>
            {!overviewCards && <span className="savings-eyebrow">PERSONAL TARGETS</span>}
            <h2 id="savings-goals-heading">{overviewCards ? 'Personal Goals' : 'Your savings goals'}</h2>
            {!overviewCards && <p>Progress is based on recorded contributions. No interest or projected returns are included.</p>}
          </div>
        </div>

        {goalsLoading ? (
          <div className="savings-loading" role="status">Loading your goals…</div>
        ) : goalsError ? (
          <div className="savings-goals-empty" role="alert">
            <p>{goalsError}</p>
            <button className="savings-action" onClick={() => { void refreshGoals() }}>Try again</button>
          </div>
        ) : goals.length > 0 ? (
          <div className="savings-goals-grid">
            {goals.map(goal => {
              const progress = goal.targetCents > 0
                ? Math.max(0, Math.min(100, Math.round(goal.balanceCents / goal.targetCents * 100)))
                : 0
              const reached = goal.targetCents > 0 && goal.balanceCents >= goal.targetCents

              return (
                <article className="savings-goal-card" key={goal.id}>
                  <div className="savings-goal-card__top">
                    {goal.targetCents > 0 ? (
                      <span className="savings-goal-ring" style={{ background: `conic-gradient(#14986b ${progress}%, var(--color-border) 0)` }} aria-hidden="true">
                        <span>{progress}%</span>
                      </span>
                    ) : <span className="savings-goal-card__icon"><Target size={19} /></span>}
                    <span className={`tag ${reached ? 'tag--success' : 'tag--neutral'}`}>
                      {reached ? 'Target reached' : goal.targetCents > 0 ? `${progress}% complete` : 'Target needed'}
                    </span>
                  </div>
                  <h3>{goal.name}</h3>
                  <div className="savings-goal-card__amounts">
                    <strong>{formatMoney(goal.balanceCents)}</strong>
                    <span>{goal.targetCents > 0 ? `of ${formatMoney(goal.targetCents)}` : 'saved so far'}</span>
                  </div>
                  {goal.targetCents > 0 ? (
                    <div className="savings-goal-progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label={`${goal.name} progress`}>
                      <span style={{ width: `${progress}%` }} />
                    </div>
                  ) : (
                    <div className="savings-goal-no-target">Add a target to see your progress.</div>
                  )}
                  <div className="savings-goal-card__actions">
                    {goal.targetCents === 0 && (
                      <button className="savings-action" onClick={() => openTargetEditor(goal)}>Set target</button>
                    )}
                    <button
                      className="savings-action savings-action--primary"
                      onClick={() => setContributingGoal(goal)}
                    >
                      {reached ? 'Add more' : 'Add money'}
                    </button>
                    {goal.targetCents > 0 && (
                      <button className="savings-action" onClick={() => shareProgressCard(progress)}>Share progress card</button>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        ) : (
          <div className="savings-goals-empty">
            <div className="savings-empty-icon"><Target size={24} /></div>
            <h3>Start with one goal</h3>
            <p>Choose a target, add money from Unallocated, and watch your progress grow.</p>
            <button className="savings-action savings-action--primary" onClick={openNewGoal}>
              <Plus size={16} /> Create your first goal
            </button>
          </div>
        )}
      </section>
      {overviewCards}
      </div>

      <div className="savings-account-heading">
        <div>
          <span className="savings-eyebrow">Pockiva ledger</span>
          <h2>Savings balance</h2>
        </div>
      </div>

      {loading ? (
        <div className="savings-loading" role="status">
          Loading your savings balance…
        </div>
      ) : loadError ? (
        <section className="savings-empty" role="alert">
          <div className="savings-empty-icon"><PiggyBank size={24} /></div>
          <h2>We could not load your savings</h2>
          <p>{loadError}</p>
          <button className="savings-action savings-action--primary" onClick={() => { setLoading(true); void refresh() }}>
            Try again
          </button>
        </section>
      ) : (
        <div className={`savings-layout${savings?.history.length ? ' savings-layout--with-activity' : ''}`}>
          {hasBalance ? (
            <article className="savings-card">
              <div className="savings-card-top">
                <div className="savings-card-head">
                  <div className="savings-card-icon">
                    <PiggyBank size={22} />
                  </div>
                  <div className="savings-card-info">
                    <div className="savings-card-name">Your savings balance</div>
                    <div className="savings-card-amount">A separate amount tracked in Pockiva.</div>
                  </div>
                </div>
                {isLocked ? (
                  <span className="tag tag--warning"><Lock size={12} /> Locked</span>
                ) : (
                  <span className="tag tag--success"><Unlock size={12} /> Available</span>
                )}
              </div>

              <div className="savings-balance">
                <span>Current balance</span>
                <MoneyText cents={savings.balance_cents} size="xl" color="var(--color-text)" />
              </div>

              {isLocked && savings.lock_until && (
                <div className="savings-card-lock">
                  <Lock size={14} /> Locked until {savings.lock_until}
                </div>
              )}

              <div className="savings-card-actions">
                <button
                  className="savings-action savings-action--primary"
                  onClick={() => setShowMoveIn(true)}
                  disabled={!!isLocked}
                >
                  <ArrowDownLeft size={16} /> Move in
                </button>
                <button
                  className="savings-action"
                  onClick={() => setShowMoveOut(true)}
                  disabled={!!isLocked}
                >
                  <ArrowUpRight size={16} /> Move out
                </button>
              </div>

              <button className="savings-lock-action" onClick={() => setShowLock(true)}>
                {isLocked ? 'Change lock date' : 'Set a lock date'}
              </button>
              <p className="savings-lock-disclaimer">Lock dates can currently be changed immediately; there is no 48-hour cool-off.</p>
            </article>
          ) : (
            <section className="savings-empty">
              <div className="savings-empty-icon"><PiggyBank size={24} /></div>
              <span className="savings-eyebrow">START YOUR SAVINGS</span>
              <h2>Put your first amount aside</h2>
              <p>Move money from your Pockiva wallet to begin tracking it separately.</p>
              <button className="savings-action savings-action--primary" onClick={() => setShowMoveIn(true)}>
                <ArrowDownLeft size={16} /> Move money to savings
              </button>
            </section>
          )}

          {savings && savings.history.length > 0 && (
            <section className="savings-activity">
              <h2 className="section-title">Recent activity</h2>
              <div className="transaction-list">
                {savings.history.map(h => (
                  <div key={h.id} className="transaction-row">
                    <div className={`tx-icon savings-transaction-icon ${h.kind === 'save' ? 'savings-transaction-icon--in' : 'savings-transaction-icon--out'}`}>
                      {h.kind === 'save' ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                    </div>
                    <div className="tx-details">
                      <div className="tx-description">{h.kind === 'save' ? 'Moved to savings' : 'Moved out of savings'}</div>
                      <div className="tx-meta">
                        <time>{new Date(h.created_at).toLocaleDateString('en-KE', { month: 'short', day: 'numeric' })}</time>
                      </div>
                    </div>
                    <div className="tx-amount">{formatMoney(h.amount_cents)}</div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      <MoveInSheet open={showMoveIn} onClose={() => setShowMoveIn(false)} onDone={refresh} />
      <MoveOutSheet open={showMoveOut} onClose={() => setShowMoveOut(false)} onDone={refresh} maxCents={savings?.balance_cents ?? 0} />
      <LockSheet open={showLock} onClose={() => setShowLock(false)} onDone={refresh} currentLock={savings?.lock_until ?? null} />
      <GoalTargetSheet open={showGoalSheet} goal={editingGoal} onClose={closeGoalSheet} onDone={refreshGoals} />
      <GoalContributionSheet
        goal={contributingGoal}
        maxCents={summary?.walletCents ?? 0}
        onClose={() => setContributingGoal(null)}
        onDone={refreshGoalBalances}
      />
    </div>
  )
}

function MoveInSheet({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { setSummary } = useStore()
  const handleConfirm = async (cents: number) => {
    try {
      await apiFetch('/savings/move-in', { method: 'POST', body: { amount_cents: cents }, idempotencyKey: newKey(), offlineFallback: true })
      await onDone()
      const s = await apiFetch<SummaryResponse>('/summary'); setSummary(mapSummary(s))
      showToast('Moved to savings.')
      onClose()
    } catch (e: unknown) {
      const err = e as { error?: { message?: string }; detail?: string }
      showToast(err?.error?.message ?? err?.detail ?? 'Could not move money to savings. Check your wallet balance.')
    }
  }
  return (
    <BottomSheet open={open} onClose={onClose} title="Move money to savings">
      <AmountKeypad onConfirm={handleConfirm} />
    </BottomSheet>
  )
}

function MoveOutSheet({ open, onClose, onDone, maxCents }: { open: boolean; onClose: () => void; onDone: () => void; maxCents: number }) {
  const { setSummary } = useStore()
  const handleConfirm = async (cents: number) => {
    try {
      await apiFetch('/savings/move-out', { method: 'POST', body: { amount_cents: cents }, idempotencyKey: newKey(), offlineFallback: true })
      await onDone()
      const s = await apiFetch<SummaryResponse>('/summary'); setSummary(mapSummary(s))
      showToast('Moved back to wallet.')
      onClose()
    } catch (e: unknown) {
      const err = e as { error?: { message?: string }; detail?: string }
      showToast(err?.error?.message ?? err?.detail ?? 'Could not move money out. Savings may be locked until a future date.')
    }
  }
  return (
    <BottomSheet open={open} onClose={onClose} title="Move money out of savings">
      <p style={{ fontSize: 13, color: 'var(--color-text-muted)', marginBottom: 12 }}>
        {formatMoney(maxCents)} available to move back to your wallet.
      </p>
      <AmountKeypad onConfirm={handleConfirm} maxCents={maxCents} />
    </BottomSheet>
  )
}

function LockSheet({ open, onClose, onDone, currentLock }: { open: boolean; onClose: () => void; onDone: () => void; currentLock: string | null }) {
  const [lockDate, setLockDate] = useState(currentLock ?? '')
  const [error, setError] = useState('')

  const handleSave = async () => {
    try {
      await apiFetch('/savings/lock', { method: 'PUT', body: { lock_until: lockDate || null }, idempotencyKey: newKey(), offlineFallback: true })
      await onDone()
      showToast(lockDate ? 'Savings locked.' : 'Savings unlocked.')
      onClose()
    } catch { setError('Could not update lock.') }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="Lock savings">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="field">
          <label className="field-label">Unlock date (leave blank to unlock now)</label>
          <input
            value={lockDate}
            onChange={e => setLockDate(e.target.value)}
            type="date"
            min={new Date().toISOString().split('T')[0]}
            className="field-input"
          />
        </div>
        {error && <p style={{ color: 'var(--color-danger)', fontSize: 13 }}>{error}</p>}
        <button onClick={handleSave} style={{ padding: '14px', background: 'var(--color-primary)', color: '#fff', border: 'none', borderRadius: 10, fontWeight: 700, cursor: 'pointer', fontSize: 16 }}>
          Save
        </button>
      </div>
    </BottomSheet>
  )
}

function GoalTargetSheet({
  open,
  goal,
  onClose,
  onDone,
}: {
  open: boolean
  goal: SavingsGoal | null
  onClose: () => void
  onDone: () => Promise<void>
}) {
  const { dek } = useStore()
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)

  useEffect(() => {
    if (!open) return
    setName('')
    setError('')
    setSubmitting(false)
    submittingRef.current = false
  }, [open, goal?.id])

  const handleConfirm = async (cents: number) => {
    if (submittingRef.current) return
    const trimmedName = name.trim()
    if (!goal && !trimmedName) {
      setError('Enter a name for your savings goal.')
      return
    }

    submittingRef.current = true
    setSubmitting(true)
    setError('')
    try {
      if (goal) {
        await apiFetch(`/envelopes/${goal.id}`, {
          method: 'PATCH',
          body: { goal_cents: cents },
          idempotencyKey: newKey(),
        })
      } else {
        const nameEnc = await safeEncrypt(trimmedName, dek)
        if (!nameEnc) {
          setError('Unlock your account before creating a savings goal.')
          return
        }
        const defaults = envelopeGroupDefaults('goals')
        await apiFetch('/envelopes', {
          method: 'POST',
          body: {
            name_enc: nameEnc,
            group_code: 'goals',
            color: defaults.color,
            icon: defaults.icon,
            goal_cents: cents,
            kind: 'goal',
          },
          idempotencyKey: newKey(),
        })
      }
      await onDone()
      showToast(goal ? 'Savings target updated.' : 'Savings goal created.')
      onClose()
    } catch (e: unknown) {
      const err = e as { error?: { message?: string }; detail?: string | { message?: string } }
      const message = typeof err?.detail === 'string' ? err.detail : err?.detail?.message
      setError(err?.error?.message ?? message ?? 'Could not save this savings goal. Try again.')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title={goal ? 'Set savings target' : 'Create a savings goal'}>
      {!goal && (
        <div className="field savings-goal-name-field">
          <label className="field-label" htmlFor="savings-goal-name">What are you saving for?</label>
          <input
            id="savings-goal-name"
            className="field-input"
            value={name}
            onChange={event => setName(event.target.value)}
            placeholder="e.g. Emergency fund"
            maxLength={60}
            autoComplete="off"
          />
        </div>
      )}
      <p className="savings-sheet-copy">
        {goal
          ? `Current progress: ${formatMoney(goal.balanceCents)}. Your target can be updated at any time.`
          : 'Choose a target amount. You can add money from your Unallocated Pockiva balance after creating it.'}
      </p>
      {error && <p className="savings-sheet-error" role="alert">{error}</p>}
      {submitting && <p className="savings-sheet-copy" role="status">Saving your goal…</p>}
      <AmountKeypad onConfirm={handleConfirm} confirmLabel={goal ? 'Set target' : 'Create goal'} />
    </BottomSheet>
  )
}

function GoalContributionSheet({
  goal,
  maxCents,
  onClose,
  onDone,
}: {
  goal: SavingsGoal | null
  maxCents: number
  onClose: () => void
  onDone: () => Promise<void>
}) {
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)

  useEffect(() => {
    if (goal) {
      setSubmitting(false)
      submittingRef.current = false
    }
  }, [goal?.id])

  const handleConfirm = async (cents: number) => {
    if (!goal || submittingRef.current) return
    submittingRef.current = true
    setSubmitting(true)
    try {
      await apiFetch('/ledger/allocate', {
        method: 'POST',
        body: { envelope_id: goal.id, amount_cents: cents },
        idempotencyKey: newKey(),
      })
      await onDone()
      showToast(`Added ${formatMoney(cents)} to ${goal.name}.`)
      onClose()
    } catch (e: unknown) {
      const err = e as { error?: { message?: string }; detail?: string | { message?: string } }
      const message = typeof err?.detail === 'string' ? err.detail : err?.detail?.message
      showToast(err?.error?.message ?? message ?? 'Could not add money to this goal. Check your Unallocated balance.')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return (
    <BottomSheet open={!!goal} onClose={onClose} title={goal ? `Add to ${goal.name}` : 'Add to savings goal'}>
      {goal && (
        <>
          <p className="savings-sheet-copy">
            {formatMoney(maxCents)} is available in Unallocated. This moves money inside your Pockiva ledger; it does not send a bank transfer.
          </p>
          {submitting && <p className="savings-sheet-copy" role="status">Recording your contribution…</p>}
          <AmountKeypad onConfirm={handleConfirm} maxCents={maxCents} confirmLabel="Add to goal" />
        </>
      )}
    </BottomSheet>
  )
}