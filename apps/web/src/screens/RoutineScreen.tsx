import { useEffect, useState } from 'react'
import { useT } from '@/i18n/useT'
import { EmptyState } from '@/components/Shared'
import { useStore } from '@/store'
import { showToast } from '@/components/Toast'
import { apiFetch, newKey, getToken } from '@/lib/api'
import { safeDecrypt, safeEncrypt } from '@/lib/crypto'
import { BottomSheet } from '@/components/BottomSheet'
import { CalendarClock, ClipboardList, Check, Plus, Trash2 } from 'lucide-react'
import { currencyFractionDigits, formatMoney, parseMinorUnits } from '@/lib/money'

interface RoutineStep {
  id: string
  label_enc: string | null
  sort_order: number
  done_this_month: boolean
}

interface RoutineStepView extends RoutineStep {
  labelPlain: string
}

interface BillApiItem {
  id: string
  name_enc: string
  amount_cents: number
  due_date: string
  envelope_id: string | null
  paid_at: string | null
}

interface BillView extends BillApiItem {
  namePlain: string
}

const DEFAULT_STEP_LABELS = new Set([
  'Check your bank balance', 'Record income', 'Fund all envelopes to plan',
  'Move to savings', 'Review loans', 'Check goals',
])

// The API seeds default steps as plain bytes; only these known labels are shown unencrypted.
async function stepLabel(labelHex: string | null, dek: CryptoKey | null): Promise<string> {
  if (!labelHex) return 'Step'
  const text = await safeDecrypt(labelHex, dek)
  if (text !== '[encrypted]' && text !== labelHex) return text
  try {
    const bytes = new Uint8Array(labelHex.match(/.{2}/g)?.map(b => parseInt(b, 16)) ?? [])
    const plain = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    if (DEFAULT_STEP_LABELS.has(plain)) return plain
  } catch { /* not plain text */ }
  return text === labelHex ? 'Step' : text
}

export function RoutineScreen() {
  const t = useT()
  const { dek, _hasHydrated, envelopes, setEnvelopes, currency } = useStore()
  const [steps, setSteps] = useState<RoutineStepView[]>([])
  const [loading, setLoading] = useState(true)
  const [bills, setBills] = useState<BillView[]>([])
  const [billsLoading, setBillsLoading] = useState(true)
  const [billsError, setBillsError] = useState('')
  const [envelopesError, setEnvelopesError] = useState('')
  const [billSheetOpen, setBillSheetOpen] = useState(false)
  const [billName, setBillName] = useState('')
  const [billAmount, setBillAmount] = useState('')
  const [billDueDate, setBillDueDate] = useState('')
  const [billEnvelopeId, setBillEnvelopeId] = useState('')
  const [billBusy, setBillBusy] = useState(false)
  const [billActionId, setBillActionId] = useState<string | null>(null)
  const [confirmRemoveBillId, setConfirmRemoveBillId] = useState<string | null>(null)

  const token = getToken()

  const refresh = async () => {
    const raw = await apiFetch<RoutineStep[]>('/routine')
    const decoded: RoutineStepView[] = await Promise.all(raw.map(async s => ({
      ...s,
      labelPlain: await stepLabel(s.label_enc, dek),
    })))
    setSteps(decoded)
    setLoading(false)
  }

  useEffect(() => {
    if (!_hasHydrated || !token) return
    refresh().catch(() => setLoading(false))
  }, [token, _hasHydrated])

  useEffect(() => {
    if (!_hasHydrated || !token) return
    let active = true
    apiFetch<{ id: string; name_enc: string | null; group_code: string | null; color: string | null; icon: string | null; sort_order: number; plan_cents: number; goal_cents: number; balance_cents: number; funded_cents: number; spent_cents: number; lock_until: string | null; kind: string; archived_at: string | null }[]>('/envelopes')
      .then(async raw => Promise.all(raw.map(async envelope => ({
        id: envelope.id,
        nameEnc: envelope.name_enc ?? '',
        namePlain: envelope.name_enc && dek ? await safeDecrypt(envelope.name_enc, dek) : 'Envelope',
        groupCode: envelope.group_code ?? 'other',
        color: envelope.color ?? 'var(--env-blue)',
        icon: envelope.icon ?? 'wallet',
        sortOrder: envelope.sort_order,
        planCents: envelope.plan_cents,
        goalCents: envelope.goal_cents,
        balanceCents: envelope.balance_cents,
        fundedCents: envelope.funded_cents,
        spentCents: envelope.spent_cents,
        lockUntil: envelope.lock_until,
        kind: envelope.kind,
        archivedAt: envelope.archived_at,
      }))))
      .then(decoded => { if (active) setEnvelopes(decoded) })
      .catch(() => {
        if (active) setEnvelopesError('Could not load envelope choices. You can still record this bill without linking an envelope.')
      })
    return () => { active = false }
  }, [token, _hasHydrated, dek, setEnvelopes])

  useEffect(() => {
    if (!_hasHydrated || !token) return
    let active = true
    setBillsLoading(true)
    apiFetch<BillApiItem[]>('/bills')
      .then(async raw => Promise.all(raw.map(async bill => ({
        ...bill,
        namePlain: dek ? await safeDecrypt(bill.name_enc, dek) : 'Locked bill',
      }))))
      .then(decoded => { if (active) setBills(decoded) })
      .catch(() => { if (active) setBillsError('Could not load bills. Check your connection and retry.') })
      .finally(() => { if (active) setBillsLoading(false) })
    return () => { active = false }
  }, [token, _hasHydrated, dek])

  const addBill = async () => {
    const amount = Number(billAmount)
    if (!billName.trim()) { setBillsError('Give this bill a name.'); return }
    if (!Number.isFinite(amount) || amount <= 0) { setBillsError('Enter an amount above zero.'); return }
    if (!billDueDate) { setBillsError('Choose a due date.'); return }
    if (!dek) { setBillsError('Unlock your encrypted profile and try again.'); return }

    setBillsError('')
    setBillBusy(true)
    try {
      const nameEnc = await safeEncrypt(billName.trim(), dek)
      if (!nameEnc) throw new Error('Could not encrypt this bill name.')
      const saved = await apiFetch<BillApiItem>('/bills', {
        method: 'POST',
        body: {
          name_enc: nameEnc,
          amount_cents: parseMinorUnits(billAmount, currency),
          due_date: billDueDate,
          envelope_id: billEnvelopeId || null,
        },
        idempotencyKey: newKey(),
      })
      setBills(current => [...current, { ...saved, namePlain: billName.trim() }]
        .sort((a, b) => a.due_date.localeCompare(b.due_date)))
      setBillName('')
      setBillAmount('')
      setBillDueDate('')
      setBillEnvelopeId('')
      setBillSheetOpen(false)
      showToast('Upcoming bill recorded.')
    } catch (failure) {
      setBillsError(failure instanceof Error ? failure.message : 'Could not save this bill.')
    } finally {
      setBillBusy(false)
    }
  }

  const markBillPaid = async (bill: BillView) => {
    setBillActionId(bill.id)
    setBillsError('')
    try {
      const updated = await apiFetch<BillApiItem>(`/bills/${bill.id}/paid`, { method: 'PATCH' })
      setBills(current => current.map(item => item.id === bill.id ? { ...updated, namePlain: item.namePlain } : item))
      showToast('Marked paid in Pockiva. No money was moved.')
    } catch (failure) {
      setBillsError(failure instanceof Error ? failure.message : 'Could not update this bill.')
    } finally {
      setBillActionId(null)
    }
  }

  const removeBill = async (bill: BillView) => {
    setBillActionId(bill.id)
    setBillsError('')
    try {
      await apiFetch<void>(`/bills/${bill.id}`, { method: 'DELETE' })
      setBills(current => current.filter(item => item.id !== bill.id))
      setConfirmRemoveBillId(null)
      showToast('Bill removed.')
    } catch (failure) {
      setBillsError(failure instanceof Error ? failure.message : 'Could not remove this bill.')
    } finally {
      setBillActionId(null)
    }
  }

  const toggleStep = async (step: RoutineStepView) => {
    const next = steps.map(s => s.id === step.id ? { ...s, done_this_month: !s.done_this_month } : s)
    setSteps(next)
    try {
      await apiFetch('/routine', {
        method: 'PATCH',
        body: { steps: next.map(s => ({ id: s.id, done_this_month: s.done_this_month })) },
        idempotencyKey: newKey(),
      })
    } catch {
      setSteps(steps)
      showToast('Could not save. Check your connection.')
    }
  }

  const done = steps.filter(s => s.done_this_month).length
  const progress = steps.length > 0 ? (done / steps.length) * 100 : 0

  return (
    <div className="screen-page routine-screen">
      <header className="screen-heading">
        <div>
          <h1>{t.routine.title}</h1>
          <p>Your monthly money routine. Tick each step as you do it.</p>
        </div>
      </header>

      <div className="screen-content">
        <section className="routine-bills" aria-label="Upcoming bills">
          <div className="routine-bills__header">
            <div>
              <h2>Upcoming bills</h2>
              <p>Record due dates to estimate money needed from your unallocated wallet.</p>
            </div>
            <button type="button" className="btn btn--primary" onClick={() => { setBillsError(''); setBillSheetOpen(true) }}>
              <Plus size={16} /> Add bill
            </button>
          </div>
          <p className="routine-bills__note">
            Add bills manually. Linking an envelope counts its current balance toward that bill; marking paid only updates Pockiva and does not make a payment.
          </p>
          {billsError && !billSheetOpen && <p className="routine-bills__error" role="alert">{billsError}</p>}
          {billsLoading ? (
            <p className="routine-bills__empty">Loading bills…</p>
          ) : bills.length === 0 ? (
            <p className="routine-bills__empty">No bills recorded. Your dashboard will show Safe-to-Spend after you add an upcoming bill.</p>
          ) : (
            <div className="routine-bills__list">
              {bills.map(bill => {
                const linkedEnvelope = envelopes.find(envelope => envelope.id === bill.envelope_id)
                return (
                  <article key={bill.id} className={`routine-bill${bill.paid_at ? ' routine-bill--paid' : ''}`}>
                    <span className="routine-bill__icon"><CalendarClock size={18} /></span>
                    <div className="routine-bill__info">
                      <strong>{bill.namePlain}</strong>
                      <span>
                        {new Date(`${bill.due_date}T00:00:00`).toLocaleDateString()}
                        {linkedEnvelope ? ` · ${linkedEnvelope.namePlain || 'Linked envelope'}` : ''}
                        {bill.paid_at ? ' · Marked paid' : ''}
                      </span>
                    </div>
                    <strong className="routine-bill__amount">{formatMoney(bill.amount_cents, currency)}</strong>
                    {!bill.paid_at && (
                      <button
                        type="button"
                        className="routine-bill__action"
                        disabled={billActionId === bill.id}
                        onClick={() => markBillPaid(bill)}
                      >
                        {billActionId === bill.id ? 'Saving…' : 'Mark paid'}
                      </button>
                    )}
                    {confirmRemoveBillId === bill.id ? (
                      <div className="routine-bill__confirm">
                        <span>Remove bill?</span>
                        <button type="button" disabled={billActionId === bill.id} onClick={() => removeBill(bill)}>Remove</button>
                        <button type="button" onClick={() => setConfirmRemoveBillId(null)}>Cancel</button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="routine-bill__remove"
                        aria-label={`Remove ${bill.namePlain}`}
                        disabled={billActionId === bill.id}
                        onClick={() => setConfirmRemoveBillId(bill.id)}
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </section>

        {loading ? (
          <div style={{ height: 120, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-text-muted)' }}>
            Loading routine…
          </div>
        ) : steps.length === 0 ? (
          <EmptyState
            icon={<ClipboardList size={40} />}
            message="Your routine will appear once you add income."
          />
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <span style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>
                {done} of {steps.length} done this month
              </span>
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-success)' }}>
                {progress.toFixed(0)}%
              </span>
            </div>
            <div className="progress-bar" style={{ marginBottom: 8 }}>
              <div className="progress-fill" style={{ width: `${progress}%`, background: 'var(--color-success)' }} />
            </div>

            <div className="journal-entries">
              {steps.map(step => (
                <article key={step.id} className="routine-card" style={{ opacity: step.done_this_month ? .65 : 1 }}>
                  <div className="routine-card-icon">
                    {step.done_this_month ? <Check size={20} /> : <ClipboardList size={20} />}
                  </div>
                  <div className="routine-card-info">
                    <div className="routine-card-name" style={{ textDecoration: step.done_this_month ? 'line-through' : 'none', color: step.done_this_month ? 'var(--color-text-muted)' : 'var(--color-text)' }}>
                      {step.labelPlain}
                    </div>
                    <div className="routine-card-meta">
                      {step.done_this_month ? 'Done' : 'Pending'}
                    </div>
                  </div>
                  <button
                    onClick={() => toggleStep(step)}
                    aria-label={step.done_this_month ? 'Mark pending' : 'Mark done'}
                    style={{
                      width: 44, height: 44, borderRadius: 50, flexShrink: 0,
                      border: `2px solid ${step.done_this_month ? 'var(--color-success)' : 'var(--color-border)'}`,
                      background: step.done_this_month ? 'var(--color-success)' : 'var(--color-surface)',
                      color: '#fff', cursor: 'pointer', display: 'grid', placeItems: 'center',
                    }}
                  >
                    {step.done_this_month && <Check size={18} />}
                  </button>
                </article>
              ))}
            </div>
          </>
        )}
      </div>

      <BottomSheet open={billSheetOpen} onClose={() => setBillSheetOpen(false)} title="Add an upcoming bill">
        <div className="routine-bill-form">
          <p>Enter one upcoming amount and due date. This is a planning record, not a payment instruction.</p>
          <label className="field">
            <span className="field-label">Bill name</span>
            <input className="field-input" value={billName} onChange={event => setBillName(event.target.value)} placeholder="e.g. Electricity" maxLength={120} />
          </label>
          <label className="field">
            <span className="field-label">Amount ({currency})</span>
            <input className="field-input" type="number" min={10 ** -currencyFractionDigits(currency)} step={10 ** -currencyFractionDigits(currency)} inputMode="decimal" value={billAmount} onChange={event => setBillAmount(event.target.value)} placeholder="0" />
          </label>
          <label className="field">
            <span className="field-label">Due date</span>
            <input className="field-input" type="date" value={billDueDate} onChange={event => setBillDueDate(event.target.value)} />
          </label>
          {envelopes.length > 0 && (
            <label className="field">
              <span className="field-label">Envelope covering this bill (optional)</span>
              <select className="field-input" value={billEnvelopeId} onChange={event => setBillEnvelopeId(event.target.value)}>
                <option value="">Not covered by an envelope</option>
                {envelopes.map(envelope => <option key={envelope.id} value={envelope.id}>{envelope.namePlain || 'Envelope'}</option>)}
              </select>
            </label>
          )}
          {envelopesError && <p className="routine-bills__error" role="status">{envelopesError}</p>}
          {billsError && <p className="routine-bills__error" role="alert">{billsError}</p>}
          <button type="button" className="btn btn--primary" disabled={billBusy} onClick={addBill}>
            {billBusy ? 'Saving…' : 'Save bill'}
          </button>
        </div>
      </BottomSheet>
    </div>
  )
}