import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Plus, LockKeyhole, HelpCircle, ChevronRight, Share2,
  TrendingUp, Clock, Flame, Lock, ToggleLeft, ToggleRight,
} from 'lucide-react'
import { SavingsPanel } from '@/components/panels/SavingsPanel'
import { apiFetch } from '@/lib/api'
import { formatMoney } from '@/lib/money'
import { mapSummary, type SummaryApi } from '@/lib/summary'
import { useStore } from '@/store'

type SavingsTab = 'personal' | 'challenges' | 'group' | 'rules'

const TABS: { id: SavingsTab; label: string }[] = [
  { id: 'personal',   label: 'Personal Goals' },
  { id: 'challenges', label: 'Challenges' },
  { id: 'group',      label: 'Group / Chama Vaults' },
  { id: 'rules',      label: 'Auto-Rules' },
]

// ── Sparkline ────────────────────────────────────────────────────────────────
function Sparkline() {
  return (
    <svg className="sg-spark" viewBox="0 0 80 36" aria-hidden="true">
      <path d="M2 31 C14 29 18 22 28 24 S44 18 52 14 66 12 78 4" />
      <circle cx="78" cy="4" r="3" />
    </svg>
  )
}

// ── Progress ring ────────────────────────────────────────────────────────────
function Ring({ pct, size = 52 }: { pct: number; size?: number }) {
  const r = (size - 8) / 2
  const circ = 2 * Math.PI * r
  const dash = (pct / 100) * circ
  return (
    <svg width={size} height={size} className="sg-ring" aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} className="sg-ring__track" />
      <circle
        cx={size / 2} cy={size / 2} r={r}
        className="sg-ring__arc"
        strokeDasharray={`${dash} ${circ}`}
        strokeDashoffset={0}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <text x={size / 2} y={size / 2 + 4} textAnchor="middle" className="sg-ring__label">
        {pct}%
      </text>
    </svg>
  )
}

// ── Toggle ───────────────────────────────────────────────────────────────────
function Toggle({ on }: { on: boolean }) {
  return on
    ? <ToggleRight size={28} className="sg-toggle sg-toggle--on" />
    : <ToggleLeft  size={28} className="sg-toggle sg-toggle--off" />
}

// ── Progress bar ─────────────────────────────────────────────────────────────
function Bar({ pct }: { pct: number }) {
  return (
    <div className="sg-bar">
      <div className="sg-bar__fill" style={{ width: `${pct}%` }} />
    </div>
  )
}

// ── Personal Goals card ──────────────────────────────────────────────────────
function PersonalGoalsCard({ onNewGoal }: { onNewGoal: () => void }) {
  const goals = [
    { name: 'Emergency Fund',  pct: 68, saved: 68000,  target: 100000, locked: false },
    { name: 'Mombasa Trip',    pct: 45, saved: 22500,  target: 50000,  locked: true, lockLabel: 'Time-Locked (Dec 2026)' },
  ]
  return (
    <article className="sg-card">
      <div className="sg-card__head">
        <h2 className="sg-card__title">Personal Goals</h2>
      </div>
      <div className="sg-goal-list">
        {goals.map(g => (
          <button key={g.name} className="sg-goal-row" onClick={onNewGoal}>
            <Ring pct={g.pct} />
            <div className="sg-goal-row__body">
              <strong>{g.name}</strong>
              <span>KES {g.saved.toLocaleString()} of KES {g.target.toLocaleString()}</span>
              {g.locked && (
                <span className="sg-badge sg-badge--lock">
                  <Clock size={11} /> {g.lockLabel}
                </span>
              )}
            </div>
            <ChevronRight size={16} className="sg-goal-row__chevron" />
          </button>
        ))}
      </div>
      <button className="sg-outline-btn sg-share-btn">
        <Share2 size={14} /> Share Card
      </button>
    </article>
  )
}

// ── Challenges card ──────────────────────────────────────────────────────────
function ChallengesCard() {
  const weeks = 21
  const done  = 21
  const pct   = 42
  return (
    <article className="sg-card">
      <div className="sg-card__head">
        <h2 className="sg-card__title">Gamified Challenges</h2>
        <p className="sg-card__sub">52-Week &amp; 100-Day Mia Kwa Mia Challenge</p>
      </div>
      <div className="sg-challenge-grid" aria-label="Challenge tracker">
        <div className="sg-challenge-nums">
          {Array.from({ length: weeks }, (_, i) => <span key={i}>{i + 1}</span>)}
        </div>
        <div className="sg-challenge-row sg-challenge-row--done">
          {Array.from({ length: done }, (_, i) => <span key={i} className="sg-check sg-check--done">✓</span>)}
          {Array.from({ length: weeks - done }, (_, i) => <span key={i} className="sg-check" />)}
        </div>
        <div className="sg-challenge-row sg-challenge-row--grey">
          {Array.from({ length: weeks }, (_, i) => <span key={i} className="sg-check sg-check--grey" />)}
        </div>
      </div>
      <p className="sg-challenge-pct">{pct}% completed</p>
      <Bar pct={pct} />
      <p className="sg-streak"><Flame size={14} className="sg-flame" /> Current Streak: <span className="sg-streak__val">14 Days 🔥</span></p>
      <div className="sg-card__actions">
        <button className="sg-outline-btn sg-outline-btn--grow"><Plus size={14} /> Deposit</button>
        <button className="sg-grey-btn" disabled><Lock size={13} /> 2-of-3 Admin Lock</button>
      </div>
    </article>
  )
}

// ── Chama Vaults card ────────────────────────────────────────────────────────
function ChamaCard() {
  const members = [
    { initial: 'A', name: 'Amina',  color: '#9B59B6', pct: 12, streak: true },
    { initial: 'G', name: 'Gladys', color: '#E67E22', pct: 8,  streak: true },
    { initial: 'K', name: 'Ken',    color: '#5D7A8A', pct: 20, streak: false },
  ]
  const [privacy, setPrivacy] = useState(false)
  return (
    <article className="sg-card">
      <div className="sg-card__head">
        <h2 className="sg-card__title">Group / Chama Vaults</h2>
      </div>
      <strong className="sg-chama-name">Chama Trip Fund</strong>
      <p className="sg-chama-meta">KES 2,500 of KES 10,000 (25%) · KES 7,500 to go</p>
      <Bar pct={25} />
      <div className="sg-chama-members">
        {members.map(m => (
          <div key={m.name} className="sg-member">
            <div className="sg-member__avatar" style={{ background: m.color }}>{m.initial}</div>
            <div className="sg-member__info">
              <span>{m.name}</span>
              <span>{m.streak && <Flame size={10} className="sg-flame" />} {m.pct}%</span>
            </div>
          </div>
        ))}
        <div className="sg-chama-privacy">
          <span>Privacy</span>
          <button className="sg-toggle-btn" onClick={() => setPrivacy(v => !v)} aria-pressed={privacy}>
            <Toggle on={privacy} />
          </button>
        </div>
      </div>
    </article>
  )
}

// ── Auto-Rules card ──────────────────────────────────────────────────────────
function AutoRulesCard() {
  const [rules, setRules] = useState([
    { label: 'Round-Up to Nearest KES 50',    on: true },
    { label: 'Guilty-Pleasure Dining Trigger', on: true },
    { label: 'Safe-Autosave Floor: KES 3,000', on: true },
  ])
  const toggle = (i: number) => setRules(r => r.map((x, j) => j === i ? { ...x, on: !x.on } : x))
  return (
    <article className="sg-card">
      <div className="sg-card__head">
        <h2 className="sg-card__title">Auto-Save Rules</h2>
      </div>
      <div className="sg-rules-list">
        {rules.map((r, i) => (
          <div key={r.label} className="sg-rule-row">
            <span>{r.label}</span>
            <button className="sg-toggle-btn" onClick={() => toggle(i)} aria-pressed={r.on}>
              <Toggle on={r.on} />
            </button>
          </div>
        ))}
      </div>
    </article>
  )
}

// ── Main screen ──────────────────────────────────────────────────────────────
export function SavingsScreen() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { summary, setSummary } = useStore()
  const [summaryStatus, setSummaryStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [newGoalRequest, setNewGoalRequest] = useState(0)

  const requestedTab = searchParams.get('tab')
  const activeTab: SavingsTab =
    requestedTab === 'challenges' || requestedTab === 'group' || requestedTab === 'rules'
      ? requestedTab : 'personal'

  useEffect(() => {
    let active = true
    apiFetch<SummaryApi>('/summary')
      .then(raw => { if (active) { setSummary(mapSummary(raw)); setSummaryStatus('ready') } })
      .catch(() => { if (active) setSummaryStatus('error') })
    return () => { active = false }
  }, [setSummary])

  useEffect(() => {
    if (searchParams.get('action') !== 'new-goal') return
    setNewGoalRequest(v => v + 1)
    setSearchParams({}, { replace: true })
  }, [searchParams, setSearchParams])

  const selectTab = (tab: SavingsTab) => setSearchParams(tab === 'personal' ? {} : { tab })
  const createGoal = () => { selectTab('personal'); setNewGoalRequest(v => v + 1) }

  const totalSaved = summaryStatus === 'loading' ? '…'
    : summaryStatus === 'error' || !summary ? 'KES —'
    : formatMoney(summary.savingsCents)

  return (
    <div className="screen-page sg-screen">

      {/* ── Header ── */}
      <header className="screen-heading sg-header">
        <h1>Savings &amp; Goals</h1>
        <div className="sg-header__actions">
          <button className="sg-kes-btn">
            <span className="sg-flag">🇰🇪</span> KES
          </button>
          <button className="sg-new-btn" onClick={createGoal}>
            <Plus size={15} /> New Goal
          </button>
        </div>
      </header>

      {/* ── Desktop: 3 summary cards ── */}
      <div className="sg-summary-row">
        <div className="sg-summary-card">
          <div className="sg-summary-card__body">
            <span>Total Savings</span>
            <strong>{totalSaved}</strong>
          </div>
          <Sparkline />
        </div>
        <div className="sg-summary-card">
          <div className="sg-summary-card__body">
            <span>Partner MMF Vault <small>(12.5% p.a.)</small></span>
            <strong>KES 145,000</strong>
            <em>+KES 4,210 interest</em>
          </div>
          <LockKeyhole size={16} className="sg-summary-card__icon" />
        </div>
        <div className="sg-summary-card">
          <div className="sg-summary-card__body">
            <span>Pending Sweep</span>
            <strong>KES 3,500</strong>
          </div>
          <HelpCircle size={16} className="sg-summary-card__icon" />
        </div>
      </div>

      {/* ── Mobile: hero card ── */}
      <div className="sg-mobile-hero">
        <span>Total Saved:</span>
        <strong>{totalSaved}</strong>
        <div className="sg-mobile-hero__strip">
          MMF Vault: KES 145,000 (12.5% p.a.) · +KES 4,210 accrued
        </div>
      </div>

      {/* ── Tab bar ── */}
      <div className="sg-tabs" role="tablist">
        {TABS.map(t => (
          <button
            key={t.id}
            role="tab"
            aria-selected={activeTab === t.id}
            className={`sg-tab${activeTab === t.id ? ' sg-tab--active' : ''}`}
            onClick={() => selectTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ── Round-up banner (mobile) ── */}
      <button className="sg-roundup-banner">
        <TrendingUp size={14} /> Round-up: KES 50 enabled
        <ChevronRight size={14} className="sg-roundup-banner__chevron" />
      </button>

      {/* ── Dashboard grid ── */}
      <div className="sg-grid">
        {/* Personal Goals — real data via SavingsPanel on personal tab, mock card otherwise */}
        {activeTab === 'personal' ? (
          <SavingsPanel
            newGoalRequest={newGoalRequest}
            onNewGoalHandled={() => setNewGoalRequest(0)}
          />
        ) : (
          <PersonalGoalsCard onNewGoal={createGoal} />
        )}

        {activeTab === 'challenges' ? (
          <ChallengesCard />
        ) : activeTab === 'group' ? (
          <ChamaCard />
        ) : activeTab === 'rules' ? (
          <AutoRulesCard />
        ) : (
          /* Personal tab: show all 3 other cards in the grid */
          <>
            <ChallengesCard />
            <ChamaCard />
            <AutoRulesCard />
          </>
        )}
      </div>
    </div>
  )
}
