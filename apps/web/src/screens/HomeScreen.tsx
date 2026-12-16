import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useStore, type EnvelopeState } from '@/store'
import { BottomSheet } from '@/components/BottomSheet'
import { AmountKeypad } from '@/components/AmountKeypad'
import { showToast } from '@/components/Toast'
import { apiFetch, newKey, getToken } from '@/lib/api'
import { formatMoney } from '@/lib/money'
import { getMeta, setMeta } from '@/lib/db'
import { safeDecrypt } from '@/lib/crypto'
import { encryptTransactionNote, type SpendingMood, type SpendingTrigger } from '@/lib/transactionNotes'
import { KIND_ICONS, KIND_LABELS, type LedgerEntry } from '@/lib/ledger'
import { TransactionTagsPicker } from '@/components/TransactionTagsPicker'
import { mapSummary, type SummaryApi } from '@/lib/summary'
import { getEnvelopeIcon } from '@/components/EnvelopeIdentityPicker'
import {
  Bell, Plus, Lock, ChevronRight, Shield,
  CheckCircle2, AlertCircle, GraduationCap, X, ArrowDownLeft, ArrowUpRight, Repeat,
  PiggyBank, CreditCard, BookOpen, ClipboardList, AlertTriangle,
} from 'lucide-react'

const HOME_GROUP_ORDER = ['essentials', 'debt', 'goals', 'emergency', 'education', 'family', 'giving', 'personal', 'other']
const HOME_GROUP_LABELS: Record<string, string> = {
  essentials: 'Essentials & commitments',
  debt: 'Debts',
  goals: 'Goals',
  emergency: 'Emergency',
  education: 'Education',
  family: 'Family',
  giving: 'Giving',
  personal: 'Personal',
  system: 'Pockiva',
  other: 'Other',
}

function getGreeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

function getDateLabel() {
  return new Date().toLocaleDateString('en-KE', { weekday: 'long', day: 'numeric', month: 'long' })
}

const MOB_SAYINGS = [
  'Haba na haba hujaza kibaba — little by little fills the pot.',
  'Usipoziba ufa, utajenga ukuta — plug the small leak before it becomes a wall.',
  'Spend less than you earn, every single month.',
  'Pesa ya kesho inaanza leo — tomorrow\'s money starts today.',
  'An envelope without a plan is a pocket with a hole.',
  'Akiba ya siku nyingi ndiyo utajiri — many days of saving is true wealth.',
  'Track every shilling. The small ones add up fastest.',
  'Subira huvuta heri — patience brings good fortune.',
  'A goal without a budget is just a wish.',
  'Jijengee leo, usitegemee kesho — build yourself today, don\'t wait for tomorrow.',
]

function useSaying(pool: string[]) {
  const [idx, setIdx] = useState(() => new Date().getMinutes() % pool.length)
  useEffect(() => {
    const id = setInterval(() => setIdx(i => (i + 1) % pool.length), 3 * 60 * 1000)
    return () => clearInterval(id)
  }, [pool.length])
  return pool[idx]
}

// STATE 1: Pockiva balance === 0 && envelopes.length === 0  → blank (new user)
// STATE 2: Pockiva balance > 0  && envelopes.length === 0    → has-income (step 2)
// STATE 3: Pockiva balance > 0  && envelopes.length > 0      → active (daily dashboard)
// Edge:    Pockiva balance === 0 && envelopes.length > 0      → plan-chosen (has plan, no income yet)
type HomeState = 'blank' | 'has-income' | 'plan-chosen' | 'active'

function detectState(envelopes: EnvelopeState[], pockivaBalance: number): HomeState {
  if (pockivaBalance > 0 && envelopes.length > 0) return 'active'
  if (pockivaBalance > 0 && envelopes.length === 0) return 'has-income'
  if (envelopes.length > 0) return 'plan-chosen'
  return 'blank'
}

export function HomeScreen() {
  const navigate = useNavigate()
  const { summary, setSummary, envelopes, setEnvelopes, loans, setLoans, dek, accessToken, userId, _hasHydrated, isNewUser, setIsNewUser } = useStore()
  const [loading, setLoading] = useState(!summary)
  const [loansLoaded, setLoansLoaded] = useState<boolean | null>(null)
  const [envelopesLoaded, setEnvelopesLoaded] = useState<boolean | null>(null)
  const [activity, setActivity] = useState<LedgerEntry[]>([])
  const [activityStatus, setActivityStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [userName, setUserName] = useState('')
  const [searchParams, setSearchParams] = useSearchParams()
  const [guideSkipped, setGuideSkipped] = useState<boolean | null>(null)
  const [dismissedAttentionItems, setDismissedAttentionItems] = useState<Set<string>>(() => new Set())
  const [avatarOpen, setAvatarOpen] = useState(false)
  const avatarRef = useRef<HTMLDivElement>(null)
  const action = searchParams.get('action')
  const token = accessToken || getToken()

  const fetchEnvelopes = async () => {
    if (!token) return
    try {
      const raw = await apiFetch<{ id: string; name_enc: string; group_code: string; color: string; icon: string; sort_order: number; plan_cents: number; goal_cents: number; balance_cents: number; funded_cents: number; spent_cents: number; lock_until: string | null; kind: string; archived_at: string | null }[]>('/envelopes')
      const currentDek = useStore.getState().dek
      const decoded: EnvelopeState[] = await Promise.all(raw.map(async e => ({
        id: e.id, nameEnc: e.name_enc ?? '', namePlain: currentDek ? await safeDecrypt(e.name_enc ?? '', currentDek) : '',
        groupCode: e.group_code ?? 'other', color: e.color ?? 'var(--env-blue)', icon: e.icon ?? 'circle',
        sortOrder: e.sort_order, planCents: e.plan_cents, goalCents: e.goal_cents,
        balanceCents: e.balance_cents, fundedCents: e.funded_cents, spentCents: e.spent_cents,
        lockUntil: e.lock_until, kind: e.kind, archivedAt: e.archived_at,
      })))
      setEnvelopes(decoded)
      setEnvelopesLoaded(true)
    } catch { setEnvelopesLoaded(false) }
  }

  const fetchLoans = async () => {
    if (!token) return
    try {
      const raw = await apiFetch<{
        id: string
        account_id: string
        lender_enc: string | null
        borrowed_cents: number
        total_repay_cents: number
        owed_cents: number
        monthly_cents: number
        due_day: number | null
        envelope_balance_cents: number
      }[]>('/loans')
      const currentDek = useStore.getState().dek
      const decoded = await Promise.all(raw.map(async loan => ({
        id: loan.id,
        accountId: loan.account_id,
        lenderEnc: loan.lender_enc,
        lenderPlain: loan.lender_enc ? await safeDecrypt(loan.lender_enc, currentDek) : 'Loan',
        borrowedCents: loan.borrowed_cents,
        totalRepayCents: loan.total_repay_cents,
        owedCents: loan.owed_cents,
        monthlyCents: loan.monthly_cents,
        dueDay: loan.due_day,
        envelopeBalanceCents: loan.envelope_balance_cents,
      })))
      setLoans(decoded)
      setLoansLoaded(true)
    } catch {
      setLoansLoaded(false)
    }
  }

  const fetchActivity = async () => {
    try {
      const data = await apiFetch<{ items: LedgerEntry[] }>('/ledger?limit=3')
      setActivity(data.items)
      setActivityStatus('ready')
    } catch {
      setActivityStatus('error')
    }
  }

  const refreshMoney = async (): Promise<boolean> => {
    let refreshed = false
    try { const raw = await apiFetch<SummaryApi>('/summary'); setSummary(mapSummary(raw)); refreshed = true } catch { /* report after the deposit */ }
    await fetchEnvelopes()
    await fetchActivity()
    return refreshed
  }

  useEffect(() => {
    if (!userId) return
    let active = true
    setGuideSkipped(null)
    getMeta<boolean>(`home_guide_skipped:${userId}`)
      .then(value => { if (active) setGuideSkipped(value === true) })
      .catch(() => {
        if (active) {
          setGuideSkipped(false)
          showToast('Could not load your guide preference on this device.')
        }
      })
    return () => { active = false }
  }, [userId])

  const skipGuide = async () => {
    if (!userId) return
    try {
      await setMeta(`home_guide_skipped:${userId}`, true)
      setGuideSkipped(true)
    } catch {
      showToast('Could not save your guide preference. Please try again.')
    }
  }

  useEffect(() => {
    if (!_hasHydrated || !token) return
    getMeta<string>('user_name').then(v => setUserName(v ?? '')).catch(() => {})
    apiFetch<SummaryApi>('/summary')
      .then(raw => { setSummary(mapSummary(raw)); setLoading(false) })
      .catch(() => setLoading(false))
    fetchEnvelopes()
    fetchLoans()
    fetchActivity()
  }, [token, _hasHydrated, dek])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (avatarRef.current && !avatarRef.current.contains(e.target as Node)) setAvatarOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const closeAction = () => setSearchParams({})
  const openEnvelopeAction = (id: string, action: 'spend' | 'add' | 'move') => {
    navigate(`/app/envelopes?${new URLSearchParams({ action, envelope: id })}`)
  }
  const pockivaBalance = summary?.bankBalanceCents ?? 0
  const unallocated = summary?.walletCents ?? 0
  const homeState = detectState(envelopes, pockivaBalance)
  const savingsGoals = envelopes.filter(e => e.goalCents > 0).slice(0, 3)
  const visibleEnvelopes = envelopes.slice(0, 4)
  const homeGroupCodes = [...new Set(visibleEnvelopes.map(e => e.groupCode || 'other'))]
    .sort((a, b) => (HOME_GROUP_ORDER.indexOf(a) + 1 || 99) - (HOME_GROUP_ORDER.indexOf(b) + 1 || 99))

  const attentionItems = (() => {
    const items: { id: string; icon: 'loan' | 'goal' | 'low' | 'unfunded'; title: string; sub: string; amount: number }[] = []
    loans.forEach(l => {
      if (l.owedCents > 0 && l.monthlyCents > 0)
        items.push({ id: l.id, icon: 'loan', title: l.lenderPlain || 'Loan', sub: 'Planned monthly repayment', amount: l.monthlyCents })
    })
    envelopes.forEach(e => {
      if ((e.kind === 'goal' || e.groupCode === 'goals') && e.goalCents > 0 && e.balanceCents < e.goalCents)
        items.push({ id: e.id, icon: 'goal', title: e.namePlain || 'Goal', sub: 'Keep building steadily', amount: e.goalCents - e.balanceCents })
      else if (e.planCents > 0 && e.balanceCents > 0 && e.balanceCents / e.planCents < 0.2)
        items.push({ id: e.id, icon: 'low', title: e.namePlain || 'Envelope', sub: 'Running low', amount: e.balanceCents })
      else if (e.planCents > 0 && e.fundedCents === 0 && pockivaBalance > 0)
        items.push({ id: e.id, icon: 'unfunded', title: e.namePlain || 'Envelope', sub: 'Due this month', amount: e.planCents })
    })
    return items
      .filter(item => !dismissedAttentionItems.has(`${item.icon}:${item.id}`))
      .slice(0, 4)
  })()
  const dismissAttentionItem = (icon: string, id: string) => {
    setDismissedAttentionItems(current => new Set(current).add(`${icon}:${id}`))
  }
  const savings = summary?.savingsCents ?? 0
  const netPosition = summary?.netPositionCents ?? 0
  const firstName = userName.split(' ')[0] || ''

  const step1Done = pockivaBalance > 0
  const step2Done = envelopes.length > 0
  const step3Done = step2Done && envelopes.some(e => e.spentCents > 0)
  const guideProgress = [step1Done, step2Done, step3Done].filter(Boolean).length
  const showMobileGuide = guideSkipped === false && guideProgress < 3
  const showWideGuide = guideSkipped === false && guideProgress < 3
  const showIncomeNudge = homeState === 'plan-chosen' && guideSkipped === false
  const totalPlanCents = envelopes.reduce((s, e) => s + e.planCents, 0)
  const isReturning = homeState === 'active'
  const mobSaying = useSaying(MOB_SAYINGS)

  return (
    <div className="home-root">

      {/* ── WIDE top bar (≥768px) ── */}
      <header className="home-topbar">
        <div className="home-topbar__left">
          <h1 className="home-topbar__greeting">{getGreeting()}{firstName ? `, ${firstName}` : ''}</h1>
          <p className="home-topbar__date">{getDateLabel()}</p>
        </div>
        <div className="home-topbar__actions">
          <button className="home-topbar__icon-btn" aria-label="Notifications"><Bell size={20} /></button>
          <button className="home-topbar__add-btn" onClick={() => setSearchParams({ action: 'deposit' })}>
            <Plus size={16} strokeWidth={2.5} /> {pockivaBalance > 0 ? 'Add to wallet' : 'Add income'}
          </button>
          <div className="home-topbar__avatar-wrap" ref={avatarRef}>
            <button className="home-topbar__avatar" onClick={() => setAvatarOpen(v => !v)} aria-label="Profile menu">
              {firstName.charAt(0).toUpperCase() || 'P'}
            </button>
            {avatarOpen && (
              <div className="home-avatar-menu">
                {[
                  { label: 'Profile', action: () => navigate('/app/settings') },
                  { label: 'Settings', action: () => navigate('/app/settings') },
                  { label: 'Lock now', action: () => navigate('/lock') },
                  { label: 'Sign out', action: () => navigate('/') },
                ].map(item => (
                  <button key={item.label} className="home-avatar-menu__item" onClick={() => { item.action(); setAvatarOpen(false) }}>
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ══════════════════════════════════════════
          MOBILE LAYOUT  (<768px)
          Rendered as a separate stacking section,
          hidden on wide via CSS.
      ══════════════════════════════════════════ */}
      <div className="mob-layout">

        {/* Mobile header */}
        <div className="mob-header">
          <div className="mob-header__greet">
            <span className="mob-header__sub">{getGreeting()}</span>
            <span className="mob-header__name">Hello{firstName ? `, ${firstName}` : ''}</span>
          </div>
          <div className="mob-header__actions">
            <button className="mob-icon-btn" aria-label="Notifications"><Bell size={18} /></button>
            <button className="mob-avatar" onClick={() => navigate('/app/settings')} aria-label="Profile">
              {firstName.charAt(0).toUpperCase() || 'P'}
            </button>
          </div>
        </div>

        {/* Main balance card */}
        <div className="mob-balance-card">
          <div className="mob-balance-card__label">POCKIVA BALANCE</div>
          <div className="mob-balance-card__value">
            {loading ? <span className="skel skel--lg" style={{ background: 'rgba(255,255,255,.2)' }} /> : formatMoney(pockivaBalance)}
          </div>
          <div className="mob-balance-card__hint">Recorded across your wallet, envelopes and savings. Not a live bank balance.</div>
          <div className="mob-balance-card__tiles">
            {[
              { label: 'Unallocated', value: unallocated },
              { label: 'Savings',     value: savings },
              { label: 'Loans', value: summary?.totalOwedCents ?? null },
              { label: 'Net position', value: netPosition },
            ].map(t => (
              <div key={t.label} className="mob-balance-tile">
                <span className="mob-balance-tile__label">{t.label}</span>
                <b className="mob-balance-tile__value">{loading || t.value === null ? '—' : formatMoney(t.value)}</b>
              </div>
            ))}
          </div>
        </div>

        {/* Cheer banner — rotating saying */}
        {pockivaBalance > 0 && (
          <div className="mob-cheer">
            {mobSaying}
          </div>
        )}

        {/* Add income / Add to wallet button */}
        <div style={{ display: 'flex', gap: 8, padding: '0 18px', marginBottom: 14 }}>
          <button
            className="btn btn--primary"
            style={{ flex: 1, fontSize: 14 }}
            onClick={() => setSearchParams({ action: 'deposit' })}
          >
            + {pockivaBalance > 0 ? 'Add to wallet' : 'Add income'}
          </button>
        </div>

          <section className="mob-attention" aria-label="Needs attention">
            <div className="mob-attention__header">
              <h2 className="mob-attention__title">Needs attention</h2>
              <button className="mob-attention__see-all" onClick={() => navigate('/app/envelopes')}>See all</button>
            </div>
            {attentionItems.map(item => (
              <div key={`${item.icon}:${item.id}`} className="mob-attention__card">
                <button className="mob-attention__open" onClick={() => navigate(item.icon === 'loan' ? '/app/loans' : '/app/envelopes')}>
                  <span className={`mob-attention__icon mob-attention__icon--${item.icon}`}>
                    {item.icon === 'loan' || item.icon === 'low' || item.icon === 'unfunded' ? <AlertCircle size={18} /> :
                     <GraduationCap size={18} />}
                  </span>
                  <span className="mob-attention__body">
                    <strong>{item.title}</strong>
                    <span>{item.sub}</span>
                  </span>
                  <span className="mob-attention__amount">{formatMoney(item.amount)}</span>
                </button>
                <button
                  type="button"
                  aria-label={`Dismiss ${item.title} reminder`}
                  onClick={() => dismissAttentionItem(item.icon, item.id)}
                  style={{ border: 0, background: 'transparent', color: 'var(--color-text-muted)', padding: 4, cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>
            ))}
            {(attentionItems.length === 0 || envelopesLoaded === false || loansLoaded === false) && (
              <p className="mob-attention__empty">
                {envelopesLoaded === false || loansLoaded === false
                  ? 'Could not load all reminders. Check your connection.'
                  : envelopesLoaded === null || loansLoaded === null
                    ? 'Checking your reminders…'
                    : 'Nothing needs your attention right now.'}
              </p>
            )}
          </section>

        {/* Guide: only for users with NO envelopes yet */}
        {showMobileGuide && (
          <div className="mob-guide-card">
            <div className="mob-guide-card__header">
              <span className="mob-guide-card__title">Your first month</span>
              <button className="mob-guide-card__skip" onClick={() => void skipGuide()}>Skip</button>
            </div>
            <div className="mob-guide-card__steps">
              <MobGuideStep num={1} done={step1Done} active={!step1Done}
                title="Add your income" desc="Whatever you have received." />
              <MobGuideStep num={2} done={step2Done} active={step1Done && !step2Done}
                title="Create envelopes" desc="Start with rent or food." />
              <MobGuideStep num={3} done={step3Done} active={step2Done && !step3Done}
                title="Spend and watch" desc="Log a spend with a note." />
            </div>
            {!step1Done && (
              <button className="mob-guide-card__btn" onClick={() => setSearchParams({ action: 'deposit' })}>
                + Add income
              </button>
            )}
            {step1Done && !step2Done && (
              <>
                <button className="mob-guide-card__btn" onClick={() => navigate('/app/envelopes')}>
                  Create envelope
                </button>
                <button className="mob-guide-card__link" onClick={() => navigate('/app/envelopes?action=template')}>
                  Use the Starter Template
                </button>
              </>
            )}
            {step1Done && step2Done && (
              <button className="mob-guide-card__btn" onClick={() => setSearchParams({ action: 'spend' })}>
                Log a spend
              </button>
            )}
          </div>
        )}

        {/* Income nudge: has envelopes but no income yet */}
        {showIncomeNudge && (
          <div className="mob-income-nudge">
            <span className="mob-income-nudge__text">Your envelopes are ready. Add income, then choose how to assign it.</span>
            <button className="btn btn--primary" style={{ marginTop: 10, width: '100%' }} onClick={() => setSearchParams({ action: 'deposit' })}>
              + Add income
            </button>
          </div>
        )}

        {/* Envelopes section heading */}
        <div className="mob-section-header">
          <span className="mob-section-header__title">Your envelopes</span>
        </div>

        {/* Empty state — always show when no envelopes */}
        {envelopes.length === 0 && (
          <div className="mob-empty-card">
            <div className="mob-empty-card__icon-tile">✉</div>
            <p className="mob-empty-card__sub">
              {envelopesLoaded === null ? 'Loading envelopes…' : envelopesLoaded ? 'No envelopes created.' : 'Could not load envelopes. Check your connection.'}
            </p>
          </div>
        )}

        {/* S23: plan-chosen envelope rows */}
        {envelopes.length > 0 && homeState === 'plan-chosen' && (
          <div className="mob-env-list">
            {visibleEnvelopes.map(e => <WaitingEnvRow key={e.id} envelope={e} onClick={() => navigate('/app/envelopes')} />)}
          </div>
        )}

        {/* S06v2: active envelope horizontal scroll cards */}
        {envelopes.length > 0 && homeState === 'active' && (
          <div className="mob-env-scroll">
            {visibleEnvelopes.map(e => <MobEnvCard key={e.id} envelope={e} onClick={() => navigate('/app/envelopes')} />)}
          </div>
        )}
        {envelopes.length > 0 && (
          <div className="mob-section-header">
            <span>{envelopes.length} {envelopes.length === 1 ? 'envelope' : 'envelopes'}</span>
            <button className="mob-section-header__link" onClick={() => navigate('/app/envelopes')}>See all</button>
          </div>
        )}

        <section className="mob-activity" aria-label="Recent activity">
          <div className="mob-activity__header">
            <h2 className="mob-activity__title">Recent activity</h2>
            <button className="mob-section-header__link" onClick={() => navigate('/app/history')}>See all</button>
          </div>
          {activityStatus === 'loading' ? (
            <p className="mob-activity__empty">Loading recent activity…</p>
          ) : activityStatus === 'error' ? (
            <p className="mob-activity__empty">Could not load recent activity. Check your connection and reopen Home.</p>
          ) : activity.length === 0 ? (
            <p className="mob-activity__empty">Your recent transactions will appear here.</p>
          ) : activity.map(item => {
            const direction = KIND_ICONS[item.kind] ?? 'transfer'
            const label = KIND_LABELS[item.kind] ?? item.kind
            return (
              <div className="mob-activity__card" key={item.id}>
                <span className={`mob-activity__icon mob-activity__icon--${direction}`}>
                  {direction === 'in' ? <ArrowDownLeft size={18} /> : direction === 'out' ? <ArrowUpRight size={18} /> : <Repeat size={18} />}
                </span>
                <div className="mob-activity__body">
                  <strong>{label}</strong>
                  <span>{new Date(item.created_at).toLocaleDateString('en-KE', { day: 'numeric', month: 'short' })}</span>
                </div>
                <strong className="mob-activity__amount">
                  {direction === 'in' ? '+' : direction === 'out' ? '−' : ''}{formatMoney(item.amount_cents)}
                </strong>
              </div>
            )
          })}
        </section>

        <SafeToSpendCard
          safeToSpendCents={summary?.safeToSpendCents ?? null}
          walletCents={summary?.walletCents ?? 0}
          billsCents={summary?.upcomingBillsCents ?? 0}
          coveredCents={summary?.billEnvelopeCoveredCents ?? 0}
          billCount={summary?.upcomingBillsCount ?? 0}
          currency={summary?.currency ?? 'KES'}
        />
        <CashFlowCard
          incomeCents={summary?.monthlyIncomeCents ?? 0}
          expensesCents={summary?.monthlyExpensesCents ?? 0}
        />

        <div style={{ height: 24 }} />
      </div>

      {/* ══════════════════════════════════════════
          WIDE LAYOUT  (≥768px)
      ══════════════════════════════════════════ */}
      <div className="wide-layout">

        {/* Wide summary cards */}
        <section className="home-summary-row" aria-label="Money summary">
          {[
            { label: 'POCKIVA BALANCE', value: pockivaBalance, extra: 'Recorded in Pockiva; this is not a live bank balance.' },
            { label: 'UNALLOCATED', value: unallocated, extra: 'Available to assign to your plan.' },
            { label: 'SAVINGS', value: savings, extra: 'Set aside in your Pockiva plan.' },
            { label: 'LOANS', value: summary?.totalOwedCents ?? null, extra: 'Outstanding loans tracked in Pockiva.' },
            { label: 'NET POSITION', value: netPosition, extra: 'Pockiva balance minus tracked loans.' },
          ].map(card => (
            <div key={card.label} className="home-summary-card">
              <div className="home-summary-card__label">{card.label}</div>
              {loading
                ? <div className="skel skel--lg" style={{ marginTop: 8 }} />
                : <div className="home-summary-card__value">{card.value === null ? 'Unavailable' : formatMoney(card.value)}</div>
              }
              {card.extra && <div className="home-summary-card__hint">{card.extra}</div>}
            </div>
          ))}
        </section>

        {/* Wide welcome / context banner */}
        {isNewUser && homeState === 'blank' && guideSkipped === false && (
          <div className="home-welcome-banner">
            <div className="home-welcome-banner__left">
              <h2 className="home-welcome-banner__heading">
                Welcome{firstName ? `, ${firstName}` : ''}. Let's give every shilling a place.
              </h2>
              <p className="home-welcome-banner__sub">It takes about two minutes. You can change anything later.</p>
            </div>
            <div className="home-welcome-banner__right">
              <div className="home-welcome-banner__progress-label">
                <span>Your first month</span>
                <span>{guideProgress} of 3</span>
              </div>
              <div className="home-welcome-banner__track">
                <div className="home-welcome-banner__fill" style={{ width: `${(guideProgress / 3) * 100}%` }} />
              </div>
              <button
                style={{ marginTop: 8, fontSize: 12, color: 'var(--color-text-muted)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                onClick={() => setIsNewUser(false)}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {homeState === 'has-income' && guideSkipped === false && (
          <div className="home-income-nudge">
            <div className="home-income-nudge__copy">
              <strong>{formatMoney(unallocated)} is waiting for a place.</strong>
              <span>Use a Starter template or create an envelope for your income.</span>
            </div>
            <div className="home-income-nudge__actions">
              <button
                className="btn btn--primary"
                onClick={() => navigate('/app/envelopes?action=template')}
              >
                Use Starter template
              </button>
              <button
                className="btn btn--ghost"
                onClick={() => navigate('/app/envelopes?action=new')}
              >
                Create an envelope
              </button>
            </div>
          </div>
        )}

        {homeState === 'plan-chosen' && guideSkipped === false && (
          <div className="home-welcome-banner">
            <div className="home-welcome-banner__left">
              <h2 className="home-welcome-banner__heading">
                Your plan is set{firstName ? `, ${firstName}` : ''}. Now add your income.
              </h2>
              <p className="home-welcome-banner__sub">Add income, then choose how to assign it to your envelopes.</p>
            </div>
            <div className="home-welcome-banner__right">
              <div className="home-welcome-banner__progress-label">
                <span>Your first month</span>
                <span>{guideProgress} of 3</span>
              </div>
              <div className="home-welcome-banner__track">
                <div className="home-welcome-banner__fill" style={{ width: `${(guideProgress / 3) * 100}%` }} />
              </div>
            </div>
          </div>
        )}

        {/* Returning user banner */}
        {isReturning && (
          <div className="home-welcome-banner home-welcome-banner--returning">
            <div className="home-welcome-banner__left">
              <span className="home-welcome-banner__eyebrow">YOUR MONEY, YOUR PLAN</span>
              <h2 className="home-welcome-banner__heading">Every shilling has a place.</h2>
              <p className="home-welcome-banner__sub">Keep your budget current and your savings goals moving.</p>
            </div>
            <div className="home-welcome-banner__right">
              <div className="home-welcome-banner__savings">
                <span>Pockiva Savings balance</span>
                <strong>{formatMoney(savings)}</strong>
              </div>
              <button className="home-welcome-banner__action" onClick={() => navigate('/app/savings')}>
                Open Savings <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}

        {showWideGuide && (
          <section className="home-guide" aria-labelledby="guide-heading">
            <div className="home-guide__header">
              <h2 id="guide-heading" className="home-guide__title">Your first month</h2>
              <button className="home-guide__skip" onClick={() => void skipGuide()}>Skip this guide</button>
            </div>
            <div className="home-guide__cards">
              <GuideCard step={1} done={step1Done} active={!step1Done}
                title="Add your income" desc="Whatever you have received. It lands in Unallocated."
                actionLabel="Add income" onAction={() => setSearchParams({ action: 'deposit' })} />
              <GuideCard step={2} done={step2Done} active={step1Done && !step2Done}
                title="Create envelopes"
                desc="Start with rent, food or transport."
                actionLabel="Create envelope"
                secondaryLabel="Use the Starter Template"
                onAction={() => navigate('/app/envelopes')}
                onSecondary={() => navigate('/app/envelopes?action=template')} />
              <GuideCard step={3} done={step3Done} active={step2Done && !step3Done}
                title="Spend and watch" desc="Record spending with a note and watch the envelope go down."
                actionLabel="Log a spend" onAction={() => setSearchParams({ action: 'spend' })} />
            </div>
          </section>
        )}

        {/* Wide envelopes section */}
        <section className="home-envelopes" aria-labelledby="envelopes-heading">
          <div className="home-envelopes__header">
            <div>
              <h2 id="envelopes-heading" className="home-envelopes__title">Your envelopes</h2>
              {homeState === 'plan-chosen' && totalPlanCents > 0 && (
                <p className="home-envelopes__sub">Monthly targets: {formatMoney(totalPlanCents)}</p>
              )}
            </div>
            {envelopes.length > 0 && (
              <button className="home-envelopes__edit" onClick={() => navigate('/app/envelopes')}>
                {envelopes.length} {envelopes.length === 1 ? 'envelope' : 'envelopes'}
              </button>
            )}
          </div>

          {envelopes.length === 0 ? (
            <div className="home-empty-card">
              <div className="home-empty-card__icon"><Plus size={24} /></div>
              <p className="home-empty-card__sub">Give your money a place to start.</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%', maxWidth: 320 }}>
                <button
                  className="btn btn--primary"
                  onClick={() => navigate('/app/envelopes?action=fundall')}
                >
                  Auto-Assign All
                </button>
                <button
                  className="btn btn--ghost"
                  onClick={() => navigate('/app/envelopes?action=template')}
                >
                  Use Starter Template
                </button>
                <button
                  className="btn btn--ghost"
                  onClick={() => navigate('/app/envelopes?action=new')}
                >
                  Create your first envelope
                </button>
              </div>
            </div>
          ) : homeState === 'active' ? (
            <div className="home-env-groups">
              {homeGroupCodes.map(groupCode => {
                const grouped = visibleEnvelopes.filter(e => (e.groupCode || 'other') === groupCode)
                return (
                  <div className="home-env-group" key={groupCode}>
                    <h3 className="home-env-group__heading">
                      <span>{HOME_GROUP_LABELS[groupCode] ?? groupCode}</span>
                      <span>{grouped.length}</span>
                    </h3>
                    <div className="home-env-grid">
                      {grouped.map(e => <WideEnvCard key={e.id} envelope={e} onClick={() => navigate('/app/envelopes')} onAction={openEnvelopeAction} />)}
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="home-env-grid">
              {visibleEnvelopes.map(e => <WideEnvCard key={e.id} envelope={e} waiting onClick={() => navigate('/app/envelopes')} onAction={openEnvelopeAction} />)}
            </div>
          )}
          {envelopes.length > 0 && (
            <button className="home-envelopes__edit" onClick={() => navigate('/app/envelopes')}>See all envelopes <ChevronRight size={16} /></button>
          )}
        </section>

        {/* Wide needs attention */}
        {homeState === 'active' && (attentionItems.length > 0 || loansLoaded) && (
          <section className="home-attention" aria-label="Needs attention">
            <div className="home-attention__header">
              <h2 className="home-attention__title">Needs attention</h2>
              <button className="home-attention__see-all" onClick={() => navigate('/app/envelopes')}>See all</button>
            </div>
            {attentionItems.length > 0 ? (
              <div className="home-attention__list">
                {attentionItems.map(item => (
                  <div key={item.id} className="home-attention__card" onClick={() => navigate(item.icon === 'loan' ? '/app/loans' : '/app/envelopes')}>
                    <span className={`home-attention__icon home-attention__icon--${item.icon}`}>
                      {item.icon === 'loan' || item.icon === 'low' ? <AlertCircle size={16} /> : <GraduationCap size={16} />}
                    </span>
                    <div className="home-attention__body">
                      <strong>{item.title}</strong>
                      <span>{item.sub}</span>
                    </div>
                    <span className="home-attention__amount">{formatMoney(item.amount)}</span>
                    <button
                      type="button"
                      aria-label={`Dismiss ${item.title} reminder`}
                      onClick={event => { event.stopPropagation(); dismissAttentionItem(item.icon, item.id) }}
                      style={{ border: 0, background: 'transparent', color: 'var(--color-text-muted)', padding: 4, cursor: 'pointer' }}
                    >
                      <X size={16} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="home-attention__empty">
                <CheckCircle2 size={22} />
                <div>
                  <strong>You’re all caught up.</strong>
                  <span>Nothing needs your attention right now.</span>
                </div>
                <button onClick={() => navigate('/app/envelopes')}>Review envelopes</button>
              </div>
            )}
          </section>
        )}

        {homeState === 'active' && (
          <section className="home-savings-preview" aria-labelledby="savings-preview-heading">
            <div className="home-savings-preview__header">
              <div>
                <span className="home-savings-preview__eyebrow">POCKIVA SAVINGS</span>
                <h2 id="savings-preview-heading">Savings goals</h2>
                <p>Track progress toward your targets. No investment return is assumed.</p>
              </div>
              <button onClick={() => navigate('/app/savings')}>
                Open Savings <ChevronRight size={15} />
              </button>
            </div>
            {savingsGoals.length > 0 ? (
              <div className="home-savings-preview__grid">
                {savingsGoals.map(goal => {
                  const progress = Math.min(100, Math.round(goal.balanceCents / goal.goalCents * 100))
                  return (
                    <button
                      key={goal.id}
                      className="home-savings-goal"
                      onClick={() => navigate('/app/savings')}
                      aria-label={`${goal.namePlain || 'Savings goal'}: ${formatMoney(goal.balanceCents)} saved of ${formatMoney(goal.goalCents)}`}
                    >
                      <span className="home-savings-goal__head">
                        <strong>{goal.namePlain || 'Savings goal'}</strong>
                        <span>{progress}%</span>
                      </span>
                      <span className="home-savings-goal__track">
                        <span style={{ width: `${progress}%` }} />
                      </span>
                      <span className="home-savings-goal__meta">
                        <span>{formatMoney(goal.balanceCents)} saved</span>
                        <strong>of {formatMoney(goal.goalCents)}</strong>
                      </span>
                    </button>
                  )
                })}
              </div>
            ) : (
              <div className="home-savings-preview__empty">
                <p>No savings goals yet. Create a target and track your progress.</p>
                <button onClick={() => navigate('/app/savings')}>Create a goal</button>
              </div>
            )}
          </section>
        )}

        <SafeToSpendCard
          safeToSpendCents={summary?.safeToSpendCents ?? null}
          walletCents={summary?.walletCents ?? 0}
          billsCents={summary?.upcomingBillsCents ?? 0}
          coveredCents={summary?.billEnvelopeCoveredCents ?? 0}
          billCount={summary?.upcomingBillsCount ?? 0}
          currency={summary?.currency ?? 'KES'}
        />
        <CashFlowCard
          incomeCents={summary?.monthlyIncomeCents ?? 0}
          expensesCents={summary?.monthlyExpensesCents ?? 0}
        />

        {/* Wide help cards */}
        <section className="home-help-row" aria-label="Help and information">
          <div className="home-help-card">
            <span className="home-help-card__icon" style={{ background: '#EFF6FF', color: '#2563EB' }}>
              <Play size={20} />
            </span>
            <div className="home-help-card__body">
              <strong>Explore the interactive demo</strong>
              <span>Try a sample plan with no sign-up. Your changes stay in this browser.</span>
            </div>
            <button className="home-help-card__action" onClick={() => navigate('/demo')}>Explore <ChevronRight size={14} /></button>
          </div>
          <div className="home-help-card">
            <span className="home-help-card__icon" style={{ background: '#E3F5ED', color: '#2E9E6B' }}>
              <Shield size={20} />
            </span>
            <div className="home-help-card__body">
              <strong>How we keep your data private</strong>
              <span>New income and spending details are encrypted on your device. Older notes may predate this protection.</span>
            </div>
            <button className="home-help-card__action">Read <ChevronRight size={14} /></button>
          </div>
        </section>

      </div>{/* end wide-layout */}

      {/* Sheets */}
      <DepositSheet open={action === 'deposit'} onClose={closeAction} onDone={refreshMoney} pockivaBalance={pockivaBalance} />
      <SpendSheet open={action === 'spend'} envelopes={envelopes} onClose={closeAction} onDone={refreshMoney} />
    </div>
  )
}

function SafeToSpendCard({ safeToSpendCents, walletCents, billsCents, coveredCents, billCount, currency }: {
  safeToSpendCents: number | null
  walletCents: number
  billsCents: number
  coveredCents: number
  billCount: number
  currency: string
}) {
  if (safeToSpendCents === null || billCount === 0) return null

  const billShortfall = Math.max(0, billsCents - coveredCents)

  return (
    <section className="safe-spend-card" aria-label="Safe-to-spend estimate for the next 30 days">
      <div className="safe-spend-card__main">
        <span className="safe-spend-card__eyebrow">SAFE TO SPEND · NEXT 30 DAYS</span>
        <strong className={`safe-spend-card__value${safeToSpendCents < 0 ? ' safe-spend-card__value--shortfall' : ''}`}>
          {formatMoney(safeToSpendCents, currency)}
        </strong>
        <p>Unallocated wallet after recorded bill shortfalls.</p>
      </div>
      <dl className="safe-spend-card__breakdown">
        <div><dt>Unallocated wallet</dt><dd>{formatMoney(walletCents, currency)}</dd></div>
        <div><dt>Recorded bills</dt><dd>{formatMoney(billsCents, currency)}</dd></div>
        <div><dt>Covered by linked envelopes</dt><dd>{formatMoney(coveredCents, currency)}</dd></div>
        <div><dt>Bill amount from wallet</dt><dd>{formatMoney(billShortfall, currency)}</dd></div>
      </dl>
      <p className="safe-spend-card__note">
        Based only on {billCount} recorded unpaid bill{billCount === 1 ? '' : 's'} that are overdue or due within 30 days.
        Allocated envelopes and savings are outside your wallet balance; unlocked linked-envelope funds offset each bill at most once. Nothing is paid or transferred.
      </p>
    </section>
  )
}

function CashFlowCard({ incomeCents, expensesCents }: {
  incomeCents: number
  expensesCents: number
}) {
  if (incomeCents <= 0 && expensesCents <= 0) return null

  const scale = Math.max(incomeCents, expensesCents, 1)

  return (
    <section className="home-cash-flow" aria-label="Recorded cash flow this month">
      <header className="home-cash-flow__header">
        <div>
          <h2>Cash flow</h2>
          <p>Recorded transactions</p>
        </div>
        <span className="home-cash-flow__period">This month</span>
      </header>
      {([
        { label: 'Income', amount: incomeCents, color: 'var(--color-success)' },
        { label: 'Spending', amount: expensesCents, color: 'var(--color-danger)' },
      ]).map(item => (
        <div key={item.label} className="home-cash-flow__row">
          <div className="home-cash-flow__row-heading">
            <span className="home-cash-flow__label">
              <i style={{ backgroundColor: item.color }} aria-hidden="true" />
              {item.label}
            </span>
            <strong>{formatMoney(item.amount)}</strong>
          </div>
          <div
            role="progressbar"
            aria-label={item.label}
            aria-valuemin={0}
            aria-valuemax={scale}
            aria-valuenow={item.amount}
            className="home-cash-flow__bar"
          >
            <span style={{ width: `${item.amount / scale * 100}%`, backgroundColor: item.color }} />
          </div>
        </div>
      ))}
      <p className="home-cash-flow__note">
        From Pockiva entries only. Transfers are excluded.
      </p>
    </section>
  )
}

// ── Mobile guide step ─────────────────────────────────────────

function MobGuideStep({ num, done, active, title, desc }: {
  num: number; done: boolean; active: boolean; title: string; desc: string
}) {
  return (
    <div className="mob-guide-step">
      <span className={`mob-guide-step__badge${active ? ' mob-guide-step__badge--active' : done ? ' mob-guide-step__badge--done' : ''}`}>
        {done ? '✓' : num}
      </span>
      <div className="mob-guide-step__body">
        <div className={`mob-guide-step__title${!active && !done ? ' mob-guide-step__title--muted' : ''}`}>{title}</div>
        <div className="mob-guide-step__desc">{desc}</div>
      </div>
      {!active && !done && <span className="mob-guide-step__lock" aria-hidden>🔒</span>}
    </div>
  )
}

// ── Mobile waiting envelope row (S23) ─────────────────────────

function WaitingEnvRow({ envelope: e, onClick }: { envelope: EnvelopeState; onClick: () => void }) {
  const Icon = getEnvelopeIcon(e.icon.toLowerCase())
  return (
    <button className="mob-env-row" style={{ borderLeftColor: e.color }} onClick={onClick}
      aria-label={`${e.namePlain || 'Envelope'}, waiting for income`}>
      <span className="icon-tile" style={{ background: `color-mix(in srgb, ${e.color} 14%, #fff)`, color: e.color }}>
        <Icon size={20} />
      </span>
      <div className="mob-env-row__main">
        <span className="mob-env-row__name">{e.namePlain || '···'}</span>
        {e.planCents > 0 && <span className="mob-env-row__plan">of {formatMoney(e.planCents)} plan</span>}
        <div className="mob-env-row__progress"><div className="mob-env-row__progress-fill" style={{ width: '0%' }} /></div>
        <span className="mob-env-row__tag">Waiting for income</span>
      </div>
      <span className="mob-env-row__amount">{formatMoney(0)}</span>
    </button>
  )
}

// ── Wide guide card ───────────────────────────────────────────

function GuideCard({ step, done, active, title, desc, actionLabel, onAction, secondaryLabel, onSecondary }: {
  step: number; done: boolean; active: boolean
  title: string; desc: string; actionLabel: string; onAction: () => void
  secondaryLabel?: string; onSecondary?: () => void
}) {
  return (
    <div className={`guide-card${active ? ' guide-card--active' : ''}${done ? ' guide-card--done' : ''}`}>
      <div className="guide-card__top">
        <span className={`guide-card__badge${active ? ' guide-card__badge--active' : done ? ' guide-card__badge--done' : ''}`}>
          {done ? <CheckCircle2 size={16} /> : step}
        </span>
        <strong className="guide-card__title">{title}</strong>
      </div>
      <p className="guide-card__desc">{desc}</p>
      <button
        className={`guide-card__btn${active ? ' guide-card__btn--active' : ''}`}
        onClick={onAction}
        disabled={!active && !done}
      >
        {!active && !done && <Lock size={13} style={{ marginRight: 5 }} />}
        {actionLabel}
      </button>
      {secondaryLabel && onSecondary && active && (
        <button
          className="guide-card__secondary"
          onClick={onSecondary}
        >
          {secondaryLabel}
        </button>
      )}
    </div>
  )
}

// ── Wide active envelope card ─────────────────────────────────

function WideEnvCard({ envelope: e, onClick, onAction, waiting = false }: {
  envelope: EnvelopeState
  onClick: () => void
  onAction: (id: string, action: 'spend' | 'add' | 'move') => void
  waiting?: boolean
}) {
  const pct = e.planCents > 0 ? Math.min(100, (e.fundedCents / e.planCents) * 100) : 0
  const Icon = getEnvelopeIcon(e.icon.toLowerCase())
  return (
    <div className="env-card home-env-card">
      <div className="env-card__strip" style={{ background: e.color }} />
      <div className="env-card__content">
        <button className="env-card__body home-env-card__open" onClick={onClick} aria-label={`${e.namePlain || 'Envelope'}: ${formatMoney(e.balanceCents)}`}>
          <span className="icon-tile" style={{ background: `color-mix(in srgb, ${e.color} 14%, var(--color-surface))`, color: e.color }}>
            <Icon size={20} />
          </span>
          <span className="env-card__main">
            <span className="env-card__name">{e.namePlain || '···'}</span>
            {e.planCents > 0 && <span className="progress"><span className="progress__fill" style={{ display: 'block', width: `${waiting ? 0 : pct}%`, background: e.color }} /></span>}
            {waiting && <span className="tag tag--waiting">Waiting for income</span>}
          </span>
          <span className="env-card__amount">
            <span className="env-card__balance">{formatMoney(e.balanceCents)}</span>
            {e.planCents > 0 && <span className="env-card__plan">of {formatMoney(e.planCents)}</span>}
          </span>
        </button>
        <div className="env-card__actions">
          {(['spend', 'add', 'move'] as const).map(action => (
            <button key={action} className="btn btn--ghost" onClick={() => onAction(e.id, action)} aria-label={`${action === 'add' ? 'Add to' : action === 'move' ? 'Move from' : 'Spend from'} ${e.namePlain || 'envelope'}`}>
              {action === 'spend' ? 'Spend' : action === 'add' ? 'Add' : 'Move'}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

// ── Mobile horizontal envelope card (S06v2 active) ──────────

function MobEnvCard({ envelope: e, onClick }: { envelope: EnvelopeState; onClick: () => void }) {
  const Icon = getEnvelopeIcon(e.icon.toLowerCase())
  const pct = e.planCents > 0 ? Math.min(100, (e.balanceCents / e.planCents) * 100) : 0
  return (
    <button className="mob-env-card" style={{ borderTopColor: e.color }} onClick={onClick}
      aria-label={`${e.namePlain || 'Envelope'}: ${formatMoney(e.balanceCents)}`}>
      <span className="mob-env-card__icon" style={{ background: `color-mix(in srgb, ${e.color} 14%, #fff)`, color: e.color }}>
        <Icon size={22} />
      </span>
      {e.planCents > 0 && (
        <div className="mob-env-card__bar">
          <div className="mob-env-card__bar-fill" style={{ width: `${pct}%`, background: e.color }} />
        </div>
      )}
      <span className="mob-env-card__amount">{formatMoney(e.balanceCents)}</span>
    </button>
  )
}

// ── Deposit sheet ─────────────────────────────────────────────

function DepositSheet({ open, onClose, onDone, pockivaBalance }: { open: boolean; onClose: () => void; onDone: () => Promise<boolean>; pockivaBalance: number }) {
  const navigate = useNavigate()
  const dek = useStore(s => s.dek)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)

  useEffect(() => { if (open) setNote('') }, [open])

  const handleConfirm = async (cents: number, fillEnvelopes = false) => {
    if (saving.current) return
    saving.current = true
    setBusy(true)
    try {
      const noteEnc = await encryptTransactionNote({ note }, dek)
      await apiFetch('/ledger/deposit', { method: 'POST', body: { amount_cents: cents, note_enc: noteEnc }, idempotencyKey: newKey() })
      const refreshed = await onDone()
      showToast(refreshed ? `${formatMoney(cents)} added to Unallocated.` : 'Income saved, but the balance could not refresh. Reopen Home to check it.')
      onClose()
      if (fillEnvelopes) navigate('/app/envelopes?action=fundall')
    } catch (e: unknown) {
      const err = e as { detail?: { message?: string }; error?: { message?: string } }
      showToast(e instanceof Error ? e.message : err?.detail?.message ?? err?.error?.message ?? 'Could not confirm this income. Reopen Home to check before trying again.')
    } finally {
      saving.current = false
      setBusy(false)
    }
  }
  return (
    <BottomSheet open={open} onClose={onClose} title={pockivaBalance > 0 ? 'Add to wallet' : 'Add income'}>
      <p style={{ fontSize: 13, color: 'var(--color-text-muted)', marginBottom: 12 }}>
        Money lands in Unallocated. Assign it to envelopes when you're ready.
      </p>
      <div className="field" style={{ marginBottom: 12 }}>
        <label className="field__label">Note (optional)</label>
        <input value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Salary, customer payment, gift" className="field__input" />
      </div>
      <AmountKeypad
        onConfirm={handleConfirm}
        disabled={busy}
        confirmLabel={busy ? 'Saving…' : 'Save'}
        onSecondary={cents => handleConfirm(cents, true)}
        secondaryLabel="Save and fill my envelopes"
      />
    </BottomSheet>
  )
}

// ── Spend sheet ───────────────────────────────────────────────

function SpendSheet({ open, envelopes, onClose, onDone }: { open: boolean; envelopes: EnvelopeState[]; onClose: () => void; onDone: () => void }) {
  const { currency, dek } = useStore()
  const [selected, setSelected] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [mood, setMood] = useState<SpendingMood | ''>('')
  const [trigger, setTrigger] = useState<SpendingTrigger | ''>('')
  const envelope = envelopes.find(e => e.id === selected) ?? null
  useEffect(() => {
    if (open) {
      setSelected(envelopes.find(item => item.balanceCents > 0)?.id ?? null)
      setNote('')
      setMood('')
      setTrigger('')
    }
  }, [open])
  const handleConfirm = async (cents: number) => {
    if (!envelope) return
    try {
      const noteEnc = await encryptTransactionNote({ note, mood: mood || undefined, trigger: trigger || undefined }, dek)
      await apiFetch('/ledger/spend', { method: 'POST', body: { account_id: envelope.id, amount_cents: cents, note_enc: noteEnc }, idempotencyKey: newKey(), offlineFallback: true })
      showToast(`Spent ${formatMoney(cents)} from ${envelope.namePlain}.`)
      onDone(); onClose()
    } catch (error) { showToast(error instanceof Error ? error.message : 'Could not log spend.') }
  }
  return (
    <BottomSheet open={open} onClose={onClose} title="Log a spend">
      {!envelope ? (
        <p style={{ color: 'var(--color-text-muted)', fontSize: 14 }}>No envelopes with a balance yet.</p>
      ) : (
        <>
          <div style={{ marginBottom: 12 }}>
            <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-text-muted)', display: 'block', marginBottom: 6 }}>Envelope</label>
            <select value={selected ?? ''} onChange={e => setSelected(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid var(--color-border)', fontSize: 15, fontFamily: 'inherit', background: 'var(--color-bg)', color: 'var(--color-text)' }}>
              {envelopes.filter(e => e.balanceCents > 0).map(e => <option key={e.id} value={e.id}>{e.namePlain} — {formatMoney(e.balanceCents)}</option>)}
            </select>
          </div>
          <div style={{ marginBottom: 12 }}>
            <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-text-muted)', display: 'block', marginBottom: 6 }}>What was it for?</label>
            <input value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Naivas, matatu fare"
              style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid var(--color-border)', fontSize: 15, fontFamily: 'inherit', background: 'var(--color-bg)', color: 'var(--color-text)' }} />
          </div>
          <TransactionTagsPicker mood={mood} trigger={trigger} onMoodChange={setMood} onTriggerChange={setTrigger} />
          <AmountKeypad onConfirm={handleConfirm} maxCents={envelope.balanceCents} label={`Spend from ${envelope.namePlain} (${currency})`} />
        </>
      )}
    </BottomSheet>
  )
}
