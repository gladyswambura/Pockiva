import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Plus, LockKeyhole, HelpCircle, ChevronRight, Share2,
  TrendingUp, Clock, Flame, Lock,
} from 'lucide-react'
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

// ── Sparkline ─────────────────────────────────────────────────────────────────
function Sparkline({ onClick }: { onClick?: () => void }) {
  return (
    <svg
      className="sg-spark"
      viewBox="0 0 80 40"
      aria-hidden="true"
      onClick={onClick}
      style={onClick ? { cursor: 'pointer' } : undefined}
    >
      <defs>
        <linearGradient id="sg-spark-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%"   stopColor="#14986b" stopOpacity="0.25" />
          <stop offset="100%" stopColor="#14986b" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M2 35 C14 33 18 26 28 28 S44 22 52 18 66 16 78 8 L78 40 L2 40 Z" fill="url(#sg-spark-grad)" />
      <path d="M2 35 C14 33 18 26 28 28 S44 22 52 18 66 16 78 8" className="sg-spark__line" />
      <circle cx="78" cy="8" r="3" className="sg-spark__dot" />
    </svg>
  )
}

// ── Progress ring ─────────────────────────────────────────────────────────────
function Ring({ pct, size = 52 }: { pct: number; size?: number }) {
  const r    = (size - 8) / 2
  const circ = 2 * Math.PI * r
  const dash = (pct / 100) * circ
  return (
    <svg width={size} height={size} className="sg-ring" aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} className="sg-ring__track" />
      <circle
        cx={size / 2} cy={size / 2} r={r}
        className="sg-ring__arc"
        strokeDasharray={`${dash} ${circ}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <text x={size / 2} y={size / 2 + 4} textAnchor="middle" className="sg-ring__label">
        {pct}%
      </text>
    </svg>
  )
}

// ── Pill toggle ───────────────────────────────────────────────────────────────
function Toggle({ on }: { on: boolean }) {
  return (
    <span className={`sg-pill-toggle${on ? ' sg-pill-toggle--on' : ''}`}>
      <span className="sg-pill-toggle__knob" />
    </span>
  )
}

// ── Progress bar ──────────────────────────────────────────────────────────────
function Bar({ pct }: { pct: number }) {
  return (
    <div className="sg-bar">
      <div className="sg-bar__fill" style={{ width: `${pct}%` }} />
    </div>
  )
}

// ── Personal Goals panel ──────────────────────────────────────────────────────
function PersonalGoalsPanel({ onNewGoal }: { onNewGoal: () => void }) {
  const goals = [
    { name: 'Emergency Fund', pct: 68, saved: 68000,  target: 100000, locked: false, lockLabel: '' },
    { name: 'Mombasa Trip',   pct: 45, saved: 22500,  target: 50000,  locked: true,  lockLabel: 'Time-Locked (Dec 2026)' },
  ]
  return (
    <div className="sg-panel">
      <div className="sg-panel__header">
        <h2 className="sg-panel__title">Personal Goals</h2>
        <button className="sg-new-btn sg-new-btn--sm" onClick={onNewGoal}>
          <Plus size={14} /> New Goal
        </button>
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
        <Share2 size={14} /> Share Progress Card
      </button>
    </div>
  )
}

// ── Challenges panel ──────────────────────────────────────────────────────────
function ChallengesPanel() {
  const cols = 21
  const pct  = 42
  return (
    <div className="sg-panel">
      <h2 className="sg-panel__title">Gamified Challenges</h2>
      <p className="sg-panel__sub">52-Week &amp; 100-Day Mia Kwa Mia Challenge</p>
      <div className="sg-challenge-grid" aria-label="Challenge tracker">
        <div className="sg-challenge-nums">
          {Array.from({ length: cols }, (_, i) => <span key={i}>{i + 1}</span>)}
        </div>
        <div className="sg-challenge-row">
          {Array.from({ length: cols }, (_, i) => (
            <span key={i} className="sg-check sg-check--done">✓</span>
          ))}
        </div>
        <div className="sg-challenge-row">
          {Array.from({ length: cols }, (_, i) => (
            <span key={i} className="sg-check sg-check--outlined">✓</span>
          ))}
        </div>
      </div>
      <p className="sg-challenge-pct">{pct}% completed</p>
      <Bar pct={pct} />
      <p className="sg-streak">
        <Flame size={14} className="sg-flame" /> Current Streak:{' '}
        <span className="sg-streak__val">14 Days 🔥</span>
      </p>
      <div className="sg-card__actions">
        <button className="sg-outline-btn sg-outline-btn--grow"><Plus size={14} /> Deposit</button>
        <button className="sg-grey-btn" disabled><Lock size={13} /> 2-of-3 Admin Lock</button>
      </div>
    </div>
  )
}

// ── Group / Chama Vaults panel ────────────────────────────────────────────────
function ChamaPanel() {
  const members = [
    { initial: 'A', name: 'Amina',  color: '#9B59B6', pct: 12, streak: true },
    { initial: 'G', name: 'Gladys', color: '#E67E22', pct: 8,  streak: true },
    { initial: 'K', name: 'Ken',    color: '#5D7A8A', pct: 20, streak: false },
  ]
  const [privacy, setPrivacy] = useState(false)
  return (
    <div className="sg-panel">
      <div className="sg-panel__header">
        <h2 className="sg-panel__title">Group / Chama Vaults</h2>
        <button className="sg-new-btn sg-new-btn--sm"><Plus size={14} /> New Vault</button>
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
    </div>
  )
}

// ── Auto-Rules panel ──────────────────────────────────────────────────────────
function AutoRulesPanel() {
  const [rules, setRules] = useState([
    { label: 'Round-Up to Nearest KES 50',    on: true },
    { label: 'Guilty-Pleasure Dining Trigger', on: true },
    { label: 'Safe-Autosave Floor: KES 3,000', on: true },
  ])
  const toggle = (i: number) =>
    setRules(r => r.map((x, j) => j === i ? { ...x, on: !x.on } : x))
  return (
    <div className="sg-panel">
      <h2 className="sg-panel__title">Auto-Save Rules</h2>
      <p className="sg-panel__sub">Rules run automatically when conditions are met.</p>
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
      <button className="sg-outline-btn" style={{ marginTop: 4 }}>
        <Plus size={14} /> Add Rule
      </button>
    </div>
  )
}

// ── Main screen ───────────────────────────────────────────────────────────────
export function SavingsScreen() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { summary, setSummary } = useStore()
  const [summaryStatus, setSummaryStatus] = useState<'loading' | 'ready' | 'error'>('loading')

  const requestedTab = searchParams.get('tab') as SavingsTab | null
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

  const selectTab = (tab: SavingsTab) => setSearchParams(tab === 'personal' ? {} : { tab })
  const createGoal = () => selectTab('personal')

  // Use currency from API response, fall back to KES
  const currency = summary?.currency ?? 'KES'

  const totalSaved =
    summaryStatus === 'loading' ? '…'
    : summaryStatus === 'error' || !summary ? 'KES —'
    : formatMoney(summary.savingsCents, currency)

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
            {summaryStatus === 'ready' && summary && summary.savingsCents === 0 && (
              <em style={{ color: 'var(--color-text-muted)', fontStyle: 'normal', fontSize: 12 }}>
                No savings yet — start a goal!
              </em>
            )}
          </div>
          <Sparkline onClick={() => selectTab('personal')} />
        </div>
        <div className="sg-summary-card">
          <div className="sg-summary-card__body">
            <span>Partner MMF Vault <small>(12.5% p.a.)</small></span>
            <strong>KES —</strong>
            <em>Coming soon</em>
          </div>
          <LockKeyhole size={16} className="sg-summary-card__icon" />
        </div>
        <div className="sg-summary-card">
          <div className="sg-summary-card__body">
            <span>Pending Sweep</span>
            <strong>KES —</strong>
          </div>
          <HelpCircle size={16} className="sg-summary-card__icon" />
        </div>
      </div>

      {/* ── Mobile: hero card ── */}
      <div className="sg-mobile-hero">
        <span>Total Saved</span>
        <strong>{totalSaved}</strong>
        <div className="sg-mobile-hero__strip">
          MMF Vault · Pending Sweep — coming soon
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

      {/* ── Round-up banner (mobile only) ── */}
      <button className="sg-roundup-banner" onClick={() => selectTab('rules')}>
        <TrendingUp size={14} /> Round-up: KES 50 enabled
        <ChevronRight size={14} className="sg-roundup-banner__chevron" />
      </button>

      {/* ── Active tab panel ── */}
      <div className="sg-tab-content">
        {activeTab === 'personal'   && <PersonalGoalsPanel onNewGoal={createGoal} />}
        {activeTab === 'challenges' && <ChallengesPanel />}
        {activeTab === 'group'      && <ChamaPanel />}
        {activeTab === 'rules'      && <AutoRulesPanel />}
      </div>

    </div>
  )
}
