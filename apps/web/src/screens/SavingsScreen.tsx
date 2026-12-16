import { useEffect, useState } from 'react'
import './savings/savings.css'
import { useSearchParams } from 'react-router-dom'
import { Plus, LockKeyhole, HelpCircle, TrendingUp } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { formatMoney } from '@/lib/money'
import { mapSummary, type SummaryApi } from '@/lib/summary'
import { useStore } from '@/store'
import { SavingsOverview } from './savings/SavingsOverview'
import { PersonalGoalsTab } from './savings/PersonalGoalsTab'
import { ChallengesTab } from './savings/ChallengesTab'
import { ChamaVaultsTab } from './savings/ChamaVaultsTab'
import { AutoRulesTab } from './savings/AutoRulesTab'

type SavingsTab = 'overview' | 'personal' | 'challenges' | 'group' | 'rules'

const TABS: { id: SavingsTab; label: string; short: string }[] = [
  { id: 'overview',    label: 'Overview',             short: 'Overview' },
  { id: 'personal',   label: 'Personal Goals',        short: 'Personal' },
  { id: 'challenges', label: 'Challenges',            short: 'Challenges' },
  { id: 'group',      label: 'Group / Chama Vaults',  short: 'Chama' },
  { id: 'rules',      label: 'Auto-Rules',            short: 'Rules' },
]

function Sparkline() {
  return (
    <svg className="sv-spark" viewBox="0 0 80 40" aria-hidden="true">
      <defs>
        <linearGradient id="sv-spark-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%"   stopColor="#075B46" stopOpacity="0.3" />
          <stop offset="100%" stopColor="#075B46" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M2 35 C14 33 18 26 28 28 S44 22 52 18 66 16 78 8 L78 40 L2 40 Z" fill="url(#sv-spark-grad)" />
      <path d="M2 35 C14 33 18 26 28 28 S44 22 52 18 66 16 78 8" className="sv-spark__line" />
      <circle cx="78" cy="8" r="3" className="sv-spark__dot" />
    </svg>
  )
}

export function SavingsScreen() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { summary, setSummary } = useStore()
  const [summaryStatus, setSummaryStatus] = useState<'loading' | 'ready' | 'error'>('loading')

  const raw = searchParams.get('tab') as SavingsTab | null
  const activeTab: SavingsTab =
    raw === 'personal' || raw === 'challenges' || raw === 'group' || raw === 'rules'
      ? raw : 'overview'

  useEffect(() => {
    let active = true
    apiFetch<SummaryApi>('/summary')
      .then(raw => { if (active) { setSummary(mapSummary(raw)); setSummaryStatus('ready') } })
      .catch(() => { if (active) setSummaryStatus('error') })
    return () => { active = false }
  }, [setSummary])

  const selectTab = (tab: SavingsTab) =>
    setSearchParams(tab === 'overview' ? {} : { tab })

  const currency = summary?.currency ?? 'KES'

  const totalSaved =
    summaryStatus === 'loading' ? '…'
    : summaryStatus === 'error' || !summary ? 'KES —'
    : formatMoney(summary.savingsCents, currency)

  return (
    <div className="sv-screen">

      {/* ── Page header ── */}
      <div className="sv-header">
        <div className="sv-header__left">
          <h1 className="sv-header__title">Savings &amp; Goals</h1>
          <p className="sv-header__sub">Build your future, together and solo</p>
        </div>
        <div className="sv-header__right">
          <span className="sv-currency-chip">🇰🇪 KES</span>
          <button className="sv-primary-btn" onClick={() => selectTab('personal')}>
            <Plus size={15} /> New Goal
          </button>
        </div>
      </div>

      {/* ── Desktop: 3 summary cards ── */}
      <div className="sv-summary-row">
        <div className="sv-summary-card">
          <div className="sv-summary-card__body">
            <span className="sv-summary-card__label">TOTAL SAVINGS</span>
            <strong className="sv-summary-card__value">{totalSaved}</strong>
            <span className="sv-summary-card__hint">
              <TrendingUp size={11} /> Updated live
            </span>
          </div>
          <Sparkline />
        </div>
        <div className="sv-summary-card">
          <div className="sv-summary-card__body">
            <span className="sv-summary-card__label">PARTNER MMF VAULT <small>(12.5% p.a.)</small></span>
            <strong className="sv-summary-card__value">KES —</strong>
            <span className="sv-summary-card__hint sv-summary-card__hint--green">Coming soon</span>
          </div>
          <LockKeyhole size={16} className="sv-summary-card__icon" />
        </div>
        <div className="sv-summary-card">
          <div className="sv-summary-card__body">
            <span className="sv-summary-card__label">PENDING SWEEP</span>
            <strong className="sv-summary-card__value">KES —</strong>
            <span className="sv-summary-card__hint">◷ Settling in 24h</span>
          </div>
          <HelpCircle size={16} className="sv-summary-card__icon" />
        </div>
      </div>

      {/* ── Mobile hero card ── */}
      <div className="sv-mobile-hero">
        <span className="sv-mobile-hero__label">Total Savings</span>
        <strong className="sv-mobile-hero__value">{totalSaved}</strong>
        <div className="sv-mobile-hero__tiles">
          <div className="sv-mobile-hero__tile"><span>MMF Vault</span><b>KES —</b></div>
          <div className="sv-mobile-hero__tile"><span>Accrued</span><b>KES —</b></div>
          <div className="sv-mobile-hero__tile"><span>Pending</span><b>KES —</b></div>
        </div>
      </div>

      {/* ── Tab bar ── */}
      <div className="sv-tabs" role="tablist">
        {TABS.map(t => (
          <button key={t.id} role="tab"
            aria-selected={activeTab === t.id}
            className={`sv-tab${activeTab === t.id ? ' sv-tab--active' : ''}`}
            onClick={() => selectTab(t.id)}>
            <span className="sv-tab__long">{t.label}</span>
            <span className="sv-tab__short">{t.short}</span>
          </button>
        ))}
      </div>

      {/* ── Tab content ── */}
      <div className="sv-content">
        {activeTab === 'overview'    && <SavingsOverview onTab={(t) => selectTab(t as SavingsTab)} />}
        {activeTab === 'personal'    && <PersonalGoalsTab />}
        {activeTab === 'challenges'  && <ChallengesTab />}
        {activeTab === 'group'       && <ChamaVaultsTab />}
        {activeTab === 'rules'       && <AutoRulesTab />}
      </div>

      {/* ── Mobile FAB ── */}
      <button className="sv-fab" onClick={() => selectTab('personal')} aria-label="New Goal">
        <Plus size={22} />
      </button>

    </div>
  )
}
