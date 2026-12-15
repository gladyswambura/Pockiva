import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useStore, type EnvelopeState } from '@/store'
import { useT } from '@/i18n/useT'
import { BottomSheet } from '@/components/BottomSheet'
import { AmountKeypad } from '@/components/AmountKeypad'
import { ConfirmDialog } from '@/components/Shared'
import { showToast } from '@/components/Toast'
import { apiFetch, newKey, getToken } from '@/lib/api'
import { safeDecrypt, safeEncrypt } from '@/lib/crypto'
import { currencyFractionDigits, formatMoney, minorUnitsToInput, parseMinorUnits } from '@/lib/money'
import { encryptTransactionNote, type SpendingMood, type SpendingTrigger } from '@/lib/transactionNotes'
import { Plus } from 'lucide-react'
import { colors, envelopeColors } from '@/lib/tokens'
import { EnvelopeIdentityPicker, envelopeGroupDefaults, getEnvelopeIcon } from '@/components/EnvelopeIdentityPicker'
import { StarterTemplateSheet } from '@/components/StarterTemplateSheet'
import { TransactionTagsPicker } from '@/components/TransactionTagsPicker'

const GROUP_LABELS: Record<string, string> = {
  essentials: 'Essentials & commitments', education: 'Education', debt: 'Debts',
  emergency: 'Emergency', goals: 'Goals', family: 'Family',
  giving: 'Giving', personal: 'Personal', system: 'Pockiva', other: 'Other',
}

const GROUP_ORDER = ['essentials', 'debt', 'goals', 'emergency', 'education', 'family', 'giving', 'personal', 'other']

function isSavingsGoalEnvelope(envelope: EnvelopeState): boolean {
  return envelope.groupCode === 'goals' || envelope.groupCode === 'emergency' || envelope.goalCents > 0
}

const GROUP_COLORS: Record<string, string> = {
  essentials: envelopeColors[0], education: envelopeColors[2], debt: colors.danger,
  emergency: envelopeColors[7], goals: envelopeColors[5], family: envelopeColors[3],
  giving: envelopeColors[11], personal: envelopeColors[1], system: envelopeColors[11], other: envelopeColors[10],
}

type SheetMode = 'add' | 'spend' | 'release' | 'move' | 'edit' | 'create' | 'fundall' | 'clearall' | 'deleteall' | 'template' | null
type FilterKey = 'all' | 'essentials' | 'debt' | 'goals'
type ViewMode = 'cards' | 'table'

export function EnvelopesScreen() {
  const t = useT()
  const { summary, envelopes, setEnvelopes, setSummary, dek, currency, _hasHydrated } = useStore()
  const [filter, setFilter] = useState<FilterKey>('all')
  const [view, setView] = useState<ViewMode | null>(null)
  const [largeScreen, setLargeScreen] = useState(() => window.matchMedia('(min-width: 1024px)').matches)
  const [sheet, setSheet] = useState<SheetMode>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [loading, setLoading] = useState(true)
  const [searchParams, setSearchParams] = useSearchParams()
  const activeView = view ?? (largeScreen ? 'table' : 'cards')

  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)')
    const update = () => setLargeScreen(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    const a = searchParams.get('action')
    if (a === 'new') { open('create'); setSearchParams({}, { replace: true }) }
    if (a === 'fundall') { open('fundall'); setSearchParams({}, { replace: true }) }
    if (a === 'template') { open('template'); setSearchParams({}, { replace: true }) }
    if ((a === 'spend' || a === 'add' || a === 'move') && !loading) {
      const id = searchParams.get('envelope')
      if (id && envelopes.some(envelope => envelope.id === id)) open(a, id)
      else showToast('Could not find that envelope. Please try again.')
      setSearchParams({}, { replace: true })
    }
  }, [searchParams, setSearchParams, loading, envelopes])

  const active = envelopes.find(e => e.id === activeId) ?? null
  const token = getToken()

  const refreshEnvelopes = async () => {
    if (!_hasHydrated || !token) return
    try {
      const raw = await apiFetch<{ id: string; name_enc: string; group_code: string; color: string; icon: string; sort_order: number; plan_cents: number; goal_cents: number; balance_cents: number; funded_cents: number; spent_cents: number; rollover_mode: 'carry' | 'savings_goal'; rollover_target_id: string | null; lock_until: string | null; kind: string; archived_at: string | null }[]>('/envelopes')
      const currentDek = useStore.getState().dek
      const decoded: EnvelopeState[] = await Promise.all(raw.map(async e => ({
        id: e.id,
        nameEnc: e.name_enc ?? '',
        namePlain: currentDek ? await safeDecrypt(e.name_enc ?? '', currentDek) : '',
        groupCode: e.group_code ?? 'other',
        color: e.color ?? GROUP_COLORS[e.group_code ?? 'other'] ?? 'var(--env-blue)',
        icon: e.icon ?? 'circle',
        sortOrder: e.sort_order,
        planCents: e.plan_cents,
        goalCents: e.goal_cents,
        balanceCents: e.balance_cents,
        fundedCents: e.funded_cents,
        spentCents: e.spent_cents,
        rolloverMode: e.rollover_mode,
        rolloverTargetId: e.rollover_target_id,
        lockUntil: e.lock_until,
        kind: e.kind,
        archivedAt: e.archived_at,
      })))
      setEnvelopes(decoded)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { refreshEnvelopes() }, [token, _hasHydrated, dek])

  const open = (mode: SheetMode, id?: string) => {
    setActiveId(id ?? null)
    setSheet(mode)
  }
  const close = () => { setSheet(null); setActiveId(null) }

  const handleDelete = async () => {
    if (!active) return
    try {
      await apiFetch(`/envelopes/${active.id}`, { method: 'DELETE', idempotencyKey: newKey() })
      await refreshEnvelopes()
      const s = await apiFetch<ReturnType<typeof useStore.getState>['summary']>('/summary')
      setSummary(s!)
      showToast(`${active.namePlain} deleted. Balance returned to wallet.`)
    } catch { showToast('Could not delete envelope.') }
    setConfirmDelete(false)
    close()
  }

  const filtered = filter === 'all'
    ? envelopes
    : envelopes.filter(e => (e.groupCode || 'other') === filter)

  // Group filtered envelopes
  const groupCodes = [...new Set(filtered.map(e => e.groupCode || 'other'))]
    .sort((a, b) => (GROUP_ORDER.indexOf(a) + 1 || 99) - (GROUP_ORDER.indexOf(b) + 1 || 99))

  const filters: { key: FilterKey; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'essentials', label: 'Essentials' },
    { key: 'debt', label: 'Debts' },
    { key: 'goals', label: 'Goals' },
  ]

  const canFundAll = envelopes.some(e => e.planCents > 0) && (summary?.walletCents ?? 0) > 0

  return (
    <div className="screen-page" data-testid="envelopes-screen">
      <div className="screen-heading">
        <h1>{t.envelopes.title}</h1>
        <div className="header-actions env-header-actions">
          {envelopes.length > 0 && (
            <details className="env-manage">
              <summary className="btn btn--ghost">Manage</summary>
              <div className="env-manage__menu">
                <button disabled={!canFundAll} onClick={event => {
                  event.currentTarget.closest('details')?.removeAttribute('open'); open('fundall')
                }}>Fund all</button>
                <button onClick={event => {
                  event.currentTarget.closest('details')?.removeAttribute('open'); open('clearall')
                }}>Clear all balances</button>
                <button className="env-manage__danger" onClick={event => {
                  event.currentTarget.closest('details')?.removeAttribute('open'); open('deleteall')
                }}>Delete all envelopes</button>
              </div>
            </details>
          )}
          <button className="btn btn--ghost env-template-btn" onClick={() => open('template')}>Use Starter template</button>
          <button className="btn btn--primary env-new-btn" onClick={() => open('create')}>
            <Plus size={18} /> New envelope
          </button>
          <button className="env-fab" onClick={() => open('create')} aria-label="New envelope">
            <Plus size={22} />
          </button>
        </div>
      </div>
      <p className="env-action-hint">
        <strong>Starter template</strong> lets you tick a ready-made set of envelopes and set a plan amount for each, all in one go.
        <strong> New envelope</strong> adds a single envelope of your own. Neither one adds money; record income first, then fund them.
      </p>

      {/* Filter pills + view toggle */}
      <div className="envelopes-toolbar">
        <div className="filter-pills" role="tablist" aria-label="Filter envelopes">
          {filters.map(f => (
            <button
              key={f.key}
              role="tab"
              aria-selected={filter === f.key}
              className={`filter-pill ${filter === f.key ? 'filter-pill--active' : ''}`}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="view-toggle" role="tablist" aria-label="View mode">
          <button role="tab" aria-selected={activeView === 'cards'} className={`view-toggle__btn ${activeView === 'cards' ? 'view-toggle__btn--active' : ''}`} onClick={() => setView('cards')}>Cards</button>
          <button role="tab" aria-selected={activeView === 'table'} className={`view-toggle__btn ${activeView === 'table' ? 'view-toggle__btn--active' : ''}`} onClick={() => setView('table')}>Table</button>
        </div>
      </div>

      <section aria-label="Ready to assign" className="env-ready-card">
        <div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 4 }}>Ready to assign</div>
          <strong style={{ fontSize: 24 }}>{formatMoney(summary?.walletCents ?? 0, currency)}</strong>
          <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
            Income stays unallocated until you choose envelopes. Use Manage to fund monthly plans or allocate it yourself.
          </p>
        </div>
        {!loading && (summary?.walletCents ?? 0) > 0 && (
          <div className="env-ready-card__next">
            <strong>Next step after adding income</strong>
            <p>
              {envelopes.length === 0
                ? 'Create envelopes or choose a Starter template, then assign your income.'
                : canFundAll
                  ? 'Fund your planned envelopes now, or assign money to them one at a time.'
                  : 'Choose an envelope below and use Add to assign some of this income.'}
            </p>
            <div className="env-ready-card__actions">
              {canFundAll && (
                <button type="button" className="btn btn--primary" onClick={() => open('fundall')}>
                  Fund planned envelopes
                </button>
              )}
              {envelopes.length === 0 && (
                <button type="button" className="btn btn--primary" onClick={() => open('create')}>
                  New envelope
                </button>
              )}
              <button type="button" className="btn btn--ghost" onClick={() => open('template')}>
                Use Starter template
              </button>
            </div>
          </div>
        )}
      </section>

      {loading ? (
        <div className="loading-block">Loading envelopes…</div>
      ) : filtered.length === 0 ? (
        <div className="env-empty-card">
          <div className="home-empty-icon" aria-hidden="true">✉</div>
          <p className="home-empty-sub">No envelopes created.</p>
        </div>
      ) : activeView === 'table' ? (
        <EnvelopeTable envelopes={filtered} currency={currency} onOpen={id => open('edit', id)}
          onAction={(action, id) => open(action, id)} />
      ) : (
        groupCodes.map(g => (
          <section key={g} className="envelope-group">
            <div className="section-heading">
              <h2>{GROUP_LABELS[g] ?? g}</h2>
              <span className="link-info" style={{ cursor: 'default' }}>
                {(filtered.filter(e => (e.groupCode || 'other') === g)).length} envelope{(filtered.filter(e => (e.groupCode || 'other') === g)).length !== 1 ? 's' : ''}
              </span>
            </div>
            <div className="envelope-grid">
              {filtered.filter(e => (e.groupCode || 'other') === g).map(e => (
                <EnvelopeCard
                  key={e.id}
                  envelope={e}
                  onOpen={() => open('edit', e.id)}
                  onSpend={() => open('spend', e.id)}
                  onAdd={() => open('add', e.id)}
                  onMove={() => open('move', e.id)}
                />
              ))}
            </div>
          </section>
        ))
      )}

      {/* Action sheets */}
      <AllocateSheet open={sheet === 'add'} envelope={active} onClose={close} onDone={refreshEnvelopes} />
      <SpendSheet open={sheet === 'spend'} envelope={active} onClose={close} onDone={refreshEnvelopes} />
      <ReleaseSheet open={sheet === 'release'} envelope={active} onClose={close} onDone={refreshEnvelopes} />
      <MoveMoneySheet open={sheet === 'move'} envelope={active} envelopes={envelopes} onClose={close} onDone={refreshEnvelopes} />
      <EditSheet
        open={sheet === 'edit'}
        envelope={active}
        goalEnvelopes={envelopes.filter(e => e.id !== active?.id && isSavingsGoalEnvelope(e))}
        onClose={close}
        onDone={refreshEnvelopes}
        onDelete={() => setConfirmDelete(true)}
      />
      <CreateSheet open={sheet === 'create'} onClose={close} onDone={refreshEnvelopes} />
      <FundAllSheet open={sheet === 'fundall'} envelopes={envelopes} onClose={close} onDone={refreshEnvelopes} />
      <BulkActionSheet open={sheet === 'clearall'} mode="clear" envelopes={envelopes} onClose={close} onDone={refreshEnvelopes} />
      <BulkActionSheet open={sheet === 'deleteall'} mode="delete" envelopes={envelopes} onClose={close} onDone={refreshEnvelopes} />
      <StarterTemplateSheet open={sheet === 'template'} onClose={close} onDone={refreshEnvelopes} />

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete ${active?.namePlain ?? 'envelope'}?`}
        message={`Its balance will be returned to your wallet. This cannot be undone.`}
        confirmLabel="Delete" danger
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  )
}

// ── Envelope card (wide) ─────────────────────────────────────

function getTag(e: EnvelopeState): { variant: string; label: string; meta: string | null } {
  if (e.kind === 'debt') {
    const pct = e.planCents > 0 ? Math.round(((e.planCents - e.balanceCents) / e.planCents) * 100) : 0
    return { variant: 'debt', label: `Debt · ${pct}% repaid`, meta: `Still owed ${formatMoney(e.balanceCents)}` }
  }
  if (e.lockUntil && new Date(`${e.lockUntil}T23:59:59`) > new Date()) return { variant: 'locked', label: 'Locked', meta: null }
  if (e.planCents > 0 && e.spentCents >= e.planCents) return { variant: 'paid', label: 'Paid ✓', meta: null }
  if (e.goalCents > 0) {
    const savedPct = e.goalCents > 0 ? Math.min(100, Math.round(e.balanceCents / e.goalCents * 100)) : 0
    return { variant: 'goal', label: `Goal · ${savedPct}%`, meta: `Goal ${formatMoney(e.goalCents)}` }
  }
  if (e.fundedCents > 0 && (e.balanceCents / e.fundedCents) < 0.2) return { variant: 'low', label: 'Running low', meta: null }
  if (e.planCents > 0 && e.fundedCents >= e.planCents) return { variant: 'funded', label: 'Funded', meta: null }
  if (e.planCents > 0) return { variant: 'needs', label: 'Needs money', meta: null }
  return { variant: 'empty', label: 'Empty', meta: null }
}

function EnvelopeCard({ envelope: e, onOpen, onSpend, onAdd, onMove }: {
  envelope: EnvelopeState
  onOpen: () => void
  onSpend: () => void
  onAdd: () => void
  onMove: () => void
}) {
  const pct = e.planCents > 0 ? Math.min(100, (e.fundedCents / e.planCents) * 100) : 0
  const tag = getTag(e)
  const Icon = getEnvelopeIcon(e.icon.toLowerCase())

  return (
    <div className="env-card" role="button" tabIndex={0} onClick={onOpen}
      onKeyDown={ev => { if (ev.target === ev.currentTarget && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); onOpen() } }}>
      <div className="env-card__strip" style={{ background: e.color }} />
      <div className="env-card__content">
        <div className="env-card__body">
          <span className="icon-tile icon-tile--sm" style={{ background: `color-mix(in srgb, ${e.color} 14%, var(--color-surface))`, color: e.color }}>
            <Icon size={18} />
          </span>
          <span className="env-card__main">
            <span className="env-card__name">{e.namePlain || '\u00b7\u00b7\u00b7'}</span>
            {e.planCents > 0 && (
              <div className="progress">
                <div className="progress__fill" style={{ width: `${pct}%`, background: e.color }} />
              </div>
            )}
            <span className="env-card__tagline">
              {tag.meta && <span className="env-card__meta">{tag.meta}</span>}
              <span className={`tag tag--${tag.variant}`}>{tag.label}</span>
            </span>
          </span>
          <span className="env-card__amount">{formatMoney(e.balanceCents)}</span>
        </div>
        <div className="env-card__actions" onClick={ev => ev.stopPropagation()}>
          <button className="btn btn--ghost" onClick={onSpend}>Spend</button>
          <button className="btn btn--ghost" onClick={onAdd}>Add</button>
          <button className="btn btn--ghost" onClick={onMove}>Move</button>
        </div>
      </div>
    </div>
  )
}

// ── Table view (wide) ────────────────────────────────────────

function EnvelopeTable({ envelopes, currency, onOpen, onAction }: {
  envelopes: EnvelopeState[]
  currency: string
  onOpen: (id: string) => void
  onAction: (action: 'spend' | 'add' | 'move', id: string) => void
}) {
  return (
    <div className="envelope-table-wrap">
      <table className="envelope-table">
        <thead>
          <tr>
            <th scope="col">Envelope</th>
            <th scope="col" className="ta-right">Monthly plan</th>
            <th scope="col" className="ta-right">Funded</th>
            <th scope="col" className="ta-right">Spent</th>
            <th scope="col" className="ta-right">Available</th>
            <th scope="col">Status</th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {envelopes.map(e => (
            <tr key={e.id} onClick={() => onOpen(e.id)} className="envelope-table__row">
              <td>
                <button className="envelope-table__name" onClick={event => { event.stopPropagation(); onOpen(e.id) }}>
                  <span className="envelope-table__dot" style={{ background: e.color }} aria-hidden="true" />
                  <span>{e.namePlain || '···'}<small>{GROUP_LABELS[e.groupCode] ?? e.groupCode}</small></span>
                </button>
              </td>
              <td className="ta-right num">{formatMoney(e.planCents, currency)}</td>
              <td className="ta-right num">{formatMoney(e.fundedCents, currency)}</td>
              <td className="ta-right num">{formatMoney(e.spentCents, currency)}</td>
              <td className="ta-right num envelope-table__available">{formatMoney(e.balanceCents, currency)}</td>
              <td><span className={`tag tag--${getTag(e).variant}`}>{getTag(e).label}</span></td>
              <td>
                <div className="envelope-table__actions" onClick={event => event.stopPropagation()}>
                  {(['spend', 'add', 'move'] as const).map(action => (
                    <button key={action} className="btn btn--ghost" onClick={() => onAction(action, e.id)}
                      aria-label={`${action === 'add' ? 'Add to' : action === 'move' ? 'Move from' : 'Spend from'} ${e.namePlain || 'envelope'}`}>
                      {action === 'spend' ? 'Spend' : action === 'add' ? 'Add' : 'Move'}
                    </button>
                  ))}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ── Fund all sheet ───────────────────────────────────────────

function FundAllSheet({ open, envelopes, onClose, onDone }: { open: boolean; envelopes: EnvelopeState[]; onClose: () => void; onDone: () => void }) {
  const { summary, setSummary } = useStore()
  const funded = envelopes.filter(e => e.planCents > 0)
  const totalNeeded = funded.reduce((s, e) => s + Math.max(0, e.planCents - e.fundedCents), 0)
  const available = summary?.walletCents ?? 0

  const handleConfirm = async () => {
    try {
      await apiFetch('/ledger/fund-all', { method: 'POST', body: {}, idempotencyKey: newKey(), offlineFallback: true })
      await onDone()
      const s = await apiFetch<ReturnType<typeof useStore.getState>['summary']>('/summary')
      setSummary(s!)
      showToast('Envelopes funded to plan.')
      onClose()
    } catch { showToast('Could not fund envelopes.') }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="Fund all envelopes">
      <p className="sheet-sub">Available in wallet: <strong>{formatMoney(available)}</strong></p>
      <div className="fundall-list">
        {funded.map(e => {
          const need = Math.max(0, e.planCents - e.fundedCents)
          return (
            <div key={e.id} className="fundall-row">
              <span className="fundall-row__name">{e.namePlain}</span>
              <span className="fundall-row__need">{need > 0 ? formatMoney(need) : 'Funded ✓'}</span>
            </div>
          )
        })}
      </div>
      {totalNeeded > available && (
        <p className="sheet-warn">You need {formatMoney(totalNeeded - available)} more. Add income first.</p>
      )}
      <button className="btn btn--primary btn--block" onClick={handleConfirm} style={{ marginTop: 16 }}>
        Confirm · {formatMoney(Math.min(totalNeeded, available))}
      </button>
    </BottomSheet>
  )
}
// ── Allocate sheet ────────────────────────────────────────────

function AllocateSheet({ open, envelope, onClose, onDone }: { open: boolean; envelope: EnvelopeState | null; onClose: () => void; onDone: () => void }) {
  const { summary, setSummary } = useStore()
  if (!envelope) return null
  const handleConfirm = async (cents: number) => {
    try {
      await apiFetch('/ledger/allocate', { method: 'POST', body: { envelope_id: envelope.id, amount_cents: cents }, idempotencyKey: newKey(), offlineFallback: true })
      await onDone()
      const s = await apiFetch<typeof summary>('/summary'); setSummary(s!)
      showToast(`Added to ${envelope.namePlain}.`)
      onClose()
    } catch (e: unknown) {
      const err = e as { error?: { message?: string } }
      showToast(err?.error?.message ?? 'Could not allocate.')
    }
  }
  return (
    <BottomSheet open={open} onClose={onClose} title={`Add to ${envelope.namePlain}`}>
      <p className="sheet-sub">Wallet: <strong>{formatMoney(summary?.walletCents ?? 0)}</strong> available</p>
      <AmountKeypad onConfirm={handleConfirm} maxCents={summary?.walletCents} />
    </BottomSheet>
  )
}

// ── Spend sheet ───────────────────────────────────────────────

function SpendSheet({ open, envelope, onClose, onDone }: { open: boolean; envelope: EnvelopeState | null; onClose: () => void; onDone: () => void }) {
  const { setSummary, summary, dek } = useStore()
  const [note, setNote] = useState('')
  const [mood, setMood] = useState<SpendingMood | ''>('')
  const [trigger, setTrigger] = useState<SpendingTrigger | ''>('')
  useEffect(() => {
    if (open) {
      setNote('')
      setMood('')
      setTrigger('')
    }
  }, [open])
  if (!envelope) return null
  const handleConfirm = async (cents: number) => {
    try {
      const noteEnc = await encryptTransactionNote({ note, mood: mood || undefined, trigger: trigger || undefined }, dek)
      await apiFetch('/ledger/spend', { method: 'POST', body: { account_id: envelope.id, amount_cents: cents, note_enc: noteEnc }, idempotencyKey: newKey(), offlineFallback: true })
      await onDone()
      const s = await apiFetch<typeof summary>('/summary'); setSummary(s!)
      showToast(`Spent ${formatMoney(cents)} from ${envelope.namePlain}. ${formatMoney(Math.max(0, envelope.balanceCents - cents))} left.`)
      onClose()
    } catch (e: unknown) {
      const err = e as { detail?: { message?: string }; error?: { message?: string } }
      showToast(e instanceof Error ? e.message : err?.detail?.message ?? err?.error?.message ?? 'Could not log spend.')
    }
  }
  return (
    <BottomSheet open={open} onClose={onClose} title={envelope.kind === 'debt' ? `Pay towards ${envelope.namePlain}` : `Spend from ${envelope.namePlain}`}>
      <p className="sheet-sub">Balance {formatMoney(envelope.balanceCents)}</p>
      <div className="field" style={{ marginBottom: 12 }}>
        <label className="field__label">What was it for? (note)</label>
        <input value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Naivas, matatu fare" className="field__input" style={{ marginTop: 6 }} />
      </div>
      <TransactionTagsPicker mood={mood} trigger={trigger} onMoodChange={setMood} onTriggerChange={setTrigger} />
      <AmountKeypad onConfirm={handleConfirm} maxCents={envelope.balanceCents} />
    </BottomSheet>
  )
}

// ── Release sheet ─────────────────────────────────────────────

function ReleaseSheet({ open, envelope, onClose, onDone }: { open: boolean; envelope: EnvelopeState | null; onClose: () => void; onDone: () => void }) {
  const { setSummary, summary } = useStore()
  if (!envelope) return null
  const handleConfirm = async (cents: number) => {
    try {
      await apiFetch('/ledger/release', { method: 'POST', body: { envelope_id: envelope.id, amount_cents: cents }, idempotencyKey: newKey(), offlineFallback: true })
      await onDone()
      const s = await apiFetch<typeof summary>('/summary'); setSummary(s!)
      showToast('Released to wallet.')
      onClose()
    } catch { showToast('Could not release.') }
  }
  return (
    <BottomSheet open={open} onClose={onClose} title={`Move from ${envelope.namePlain}`}>
      <AmountKeypad onConfirm={handleConfirm} maxCents={envelope.balanceCents} />
    </BottomSheet>
  )
}

// ── Edit sheet ────────────────────────────────────────────────

function EditSheet({ open, envelope, goalEnvelopes, onClose, onDone, onDelete }: { open: boolean; envelope: EnvelopeState | null; goalEnvelopes: EnvelopeState[]; onClose: () => void; onDone: () => void; onDelete: () => void }) {
  const { dek, currency } = useStore()
  const [name, setName] = useState('')
  const [plan, setPlan] = useState('')
  const [group, setGroup] = useState('essentials')
  const [color, setColor] = useState('')
  const [icon, setIcon] = useState('home')
  const [rolloverMode, setRolloverMode] = useState<'carry' | 'savings_goal'>('carry')
  const [rolloverTargetId, setRolloverTargetId] = useState('')

  useEffect(() => {
    if (envelope) {
      setName(envelope.namePlain)
      setPlan(minorUnitsToInput(envelope.planCents, currency))
      setGroup(envelope.groupCode || 'essentials')
      setColor(envelope.color)
      setIcon(envelope.icon)
      setRolloverMode(envelope.rolloverMode ?? 'carry')
      setRolloverTargetId(envelope.rolloverTargetId ?? '')
    }
  }, [envelope, currency])

  if (!envelope) return null
  const isGoalEnvelope = group === 'goals' || group === 'emergency' || envelope.goalCents > 0

  const handleSave = async () => {
    if (!dek) { showToast('Encryption key not loaded. Lock and unlock the app first.'); return }
    try {
      const nameEnc = await safeEncrypt(name, dek)
      await apiFetch(`/envelopes/${envelope.id}`, {
        method: 'PATCH',
        body: {
          name_enc: nameEnc,
          group_code: group,
          plan_cents: parseMinorUnits(plan || '0', currency),
          color: group === 'debt' ? colors.danger : color,
          icon,
          rollover_mode: isGoalEnvelope ? 'carry' : rolloverMode,
          rollover_target_id: isGoalEnvelope || rolloverMode === 'carry' ? null : rolloverTargetId || null,
        },
      })
      await onDone()
      showToast('Envelope updated.')
      onClose()
    } catch (e: unknown) {
      const err = e as { detail?: { message?: string } }
      showToast(err?.detail?.message ?? 'Could not update envelope.')
    }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="Edit envelope">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Field label="Name">
          <input value={name} onChange={e => setName(e.target.value)} className="field__input" placeholder="Enter envelope name" autoFocus />
        </Field>
        <Field label={`Monthly plan (${currency})`}>
          <input value={plan} onChange={e => setPlan(e.target.value)} type="number" step={10 ** -currencyFractionDigits(currency)} className="field__input" />
        </Field>
        <Field label="Group">
          <select value={group} onChange={e => { const next = e.target.value; const defaults = envelopeGroupDefaults(next); setGroup(next); setColor(defaults.color); setIcon(defaults.icon); if (next === 'goals' || next === 'emergency') { setRolloverMode('carry'); setRolloverTargetId('') } }} className="field__input">
            {Object.entries(GROUP_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </Field>
        {group !== 'goals' && group !== 'emergency' && envelope.goalCents <= 0 && (
          <>
            <Field label="Monthly rollover">
              <select value={rolloverMode} onChange={e => setRolloverMode(e.target.value as 'carry' | 'savings_goal')} className="field__input">
                <option value="carry">Keep the balance in this envelope</option>
                <option value="savings_goal">Sweep the full balance into a savings goal</option>
              </select>
            </Field>
            {rolloverMode === 'savings_goal' && (
              <>
                <Field label="Savings goal">
                  <select value={rolloverTargetId} onChange={e => setRolloverTargetId(e.target.value)} className="field__input">
                    <option value="">Choose a savings goal</option>
                    {goalEnvelopes.map(goal => <option key={goal.id} value={goal.id}>{goal.namePlain || 'Savings goal'}</option>)}
                  </select>
                </Field>
                <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  On the 1st of each month, Pockiva moves the full remaining balance, including any carried amount, to this goal in its ledger. No external payment is made.
                </p>
              </>
            )}
          </>
        )}
        <EnvelopeIdentityPicker color={color} icon={icon} onColorChange={setColor} onIconChange={setIcon} debtLocked={group === 'debt'} />
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button onClick={handleSave} className="btn btn--primary" style={{ flex: 1 }}>Save</button>
          <button onClick={onDelete} className="btn btn--danger">Delete</button>
        </div>
      </div>
    </BottomSheet>
  )
}

// ── Create sheet ──────────────────────────────────────────────

function CreateSheet({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { dek, currency } = useStore()
  const [name, setName] = useState('')
  const [plan, setPlan] = useState('')
  const [group, setGroup] = useState('essentials')
  const [color, setColor] = useState(envelopeGroupDefaults('essentials').color)
  const [icon, setIcon] = useState(envelopeGroupDefaults('essentials').icon)
  const [error, setError] = useState('')

  const handleCreate = async () => {
    if (!name.trim()) { setError('Give the envelope a name.'); return }
    if (!dek) { setError('Your encryption key is not loaded. Lock and unlock the app first.'); return }
    const nameEnc = await safeEncrypt(name, dek)
    try {
      await apiFetch('/envelopes', {
        method: 'POST',
        body: { name_enc: nameEnc, group_code: group, plan_cents: parseMinorUnits(plan || '0', currency), color: group === 'debt' ? colors.danger : color, icon },
      })
      await onDone()
      showToast(`${name} created.`)
      setName(''); setPlan(''); setError('')
      onClose()
    } catch (e: unknown) {
      const err = e as { detail?: { message?: string } }
      setError(err?.detail?.message ?? 'Could not create envelope.')
    }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="New envelope">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Field label="Name">
          <input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Rent, Food, Tithe" autoFocus className="field__input" />
        </Field>
        <Field label="Group">
          <select value={group} onChange={e => { const next = e.target.value; const defaults = envelopeGroupDefaults(next); setGroup(next); setColor(defaults.color); setIcon(defaults.icon) }} className="field__input">
            {Object.entries(GROUP_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label={`Monthly plan (${currency}, optional)`}>
          <input value={plan} onChange={e => setPlan(e.target.value)} type="number" step={10 ** -currencyFractionDigits(currency)} placeholder="0" className="field__input" />
        </Field>
        <EnvelopeIdentityPicker color={color} icon={icon} onColorChange={setColor} onIconChange={setIcon} debtLocked={group === 'debt'} />
        {error && <p style={{ color: 'var(--color-danger)', fontSize: 13 }}>{error}</p>}
        <button onClick={handleCreate} className="btn btn--primary btn--block">Create envelope</button>
      </div>
    </BottomSheet>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <label className="field__label">{label}</label>
      {children}
    </div>
  )
}

// ── Bulk action sheet (clear all / delete all) ────────────────────────────

function BulkActionSheet({ open, mode, envelopes, onClose, onDone }: {
  open: boolean
  mode: 'clear' | 'delete'
  envelopes: EnvelopeState[]
  onClose: () => void
  onDone: () => void
}) {
  const { setSummary, summary } = useStore()
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => { if (open) setConfirmed(false) }, [open])

  const isClear = mode === 'clear'
  const totalBalance = envelopes.reduce((s, e) => s + e.balanceCents, 0)

  const handleConfirm = async () => {
    setBusy(true)
    try {
      if (isClear) {
        await apiFetch('/auth/envelopes/clear-all', { method: 'POST', body: {}, idempotencyKey: newKey() })
        showToast('All envelope balances cleared. Funds returned to wallet.')
      } else {
        await apiFetch('/auth/envelopes/delete-all', { method: 'DELETE', idempotencyKey: newKey() })
        showToast('All envelopes deleted. Funds returned to wallet.')
      }
      await onDone()
      const s = await apiFetch<typeof summary>('/summary'); setSummary(s!)
      onClose()
    } catch { showToast(`Could not ${isClear ? 'clear' : 'delete'} envelopes.`) }
    finally { setBusy(false) }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title={isClear ? 'Clear all envelopes' : 'Delete all envelopes'}>
      {!confirmed ? (
        <>
          <p style={{ fontSize: 14, lineHeight: 1.6, marginBottom: 16 }}>
            {isClear
              ? `This will zero out all ${envelopes.length} envelope balances and return ${formatMoney(totalBalance)} to your wallet. The envelopes themselves stay.`
              : `This will permanently delete all ${envelopes.length} envelopes and return ${formatMoney(totalBalance)} to your wallet. This cannot be undone.`
            }
          </p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn--ghost" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
            <button
              className="btn"
              style={{ flex: 1, background: isClear ? 'var(--color-warning, #B45309)' : 'var(--color-danger)', color: '#fff', border: 'none', borderRadius: 'var(--radius-card)', fontWeight: 700, cursor: 'pointer', height: 48 }}
              onClick={() => setConfirmed(true)}
            >
              Yes, {isClear ? 'clear' : 'delete'} all
            </button>
          </div>
        </>
      ) : (
        <>
          <p style={{ fontSize: 14, lineHeight: 1.6, marginBottom: 16, fontWeight: 600, color: 'var(--color-danger)' }}>
            Are you absolutely sure? {isClear ? 'All balances will be zeroed.' : 'All envelopes will be gone forever.'}
          </p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn--ghost" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
            <button
              className="btn"
              style={{ flex: 1, background: 'var(--color-danger)', color: '#fff', border: 'none', borderRadius: 'var(--radius-card)', fontWeight: 700, cursor: busy ? 'not-allowed' : 'pointer', height: 48, opacity: busy ? 0.6 : 1 }}
              onClick={handleConfirm}
              disabled={busy}
            >
              {busy ? 'Working…' : `Confirm ${isClear ? 'clear' : 'delete'}`}
            </button>
          </div>
        </>
      )}
    </BottomSheet>
  )
}

// ── Move money sheet (S11) ────────────────────────────────────

function MoveMoneySheet({ open, envelope, envelopes, onClose, onDone }: {
  open: boolean
  envelope: EnvelopeState | null
  envelopes: EnvelopeState[]
  onClose: () => void
  onDone: () => void
}) {
  const { summary, setSummary } = useStore()
  const [toId, setToId] = useState<string>('')
  const [note, setNote] = useState('')

  const destinations = envelopes.filter(e => e.id !== envelope?.id)

  useEffect(() => {
    if (open && destinations.length > 0) setToId(destinations[0].id)
  }, [open, envelope?.id])

  if (!envelope) return null

  const handleConfirm = async (cents: number) => {
    if (!toId) return
    try {
      await apiFetch('/ledger/transfer', {
        method: 'POST',
        body: { from_account_id: envelope.id, to_account_id: toId, amount_cents: cents, note },
        idempotencyKey: newKey(),
        offlineFallback: true,
      })
      await onDone()
      const s = await apiFetch<typeof summary>('/summary'); setSummary(s!)
      const dest = envelopes.find(e => e.id === toId)
      showToast(`Moved ${formatMoney(cents)} to ${dest?.namePlain ?? 'envelope'}.`)
      onClose()
    } catch (e: unknown) {
      const err = e as { error?: { message?: string } }
      showToast(err?.error?.message ?? 'Could not move money.')
    }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title={`Move money from ${envelope.namePlain}`}>
      <div style={{ marginBottom: 12 }}>
        <label className="field__label">To envelope</label>
        <select
          value={toId}
          onChange={e => setToId(e.target.value)}
          className="field__input"
          style={{ marginTop: 6 }}
        >
          {destinations.map(e => (
            <option key={e.id} value={e.id}>
              {e.namePlain || '···'} — {formatMoney(e.balanceCents)}
            </option>
          ))}
        </select>
      </div>
      <div style={{ marginBottom: 12 }}>
        <label className="field__label">Note (optional)</label>
        <input
          value={note}
          onChange={e => setNote(e.target.value)}
          placeholder="e.g. Covering shortfall"
          className="field__input"
          style={{ marginTop: 6 }}
        />
      </div>
      <AmountKeypad
        onConfirm={handleConfirm}
        maxCents={envelope.balanceCents}
        label={`Available: ${formatMoney(envelope.balanceCents)}`}
        confirmLabel="Move"
      />
    </BottomSheet>
  )
}
