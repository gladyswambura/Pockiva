import { useEffect, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { useT } from '@/i18n/useT'
import { Wallet, CreditCard, PiggyBank, AlertCircle, Crown, Check, Zap, Link2 } from 'lucide-react'
import { useStore } from '@/store'
import { formatMoney } from '@/lib/money'
import { apiFetch, getToken } from '@/lib/api'

export function PlanScreen() {
  const t = useT()
  const { summary, planTier } = useStore()

  const bankBalance = summary?.bankBalanceCents ?? 0
  const wallet = summary?.walletCents ?? 0
  const envelopes = summary?.envelopesTotalCents ?? 0
  const savings = summary?.savingsCents ?? 0
  const debts = summary?.totalOwedCents ?? 0
  const netPosition = summary?.netPositionCents ?? 0

  const planItems = [
    {
      id: 'wallet',
      icon: Wallet,
      label: t.home.wallet,
      amount: wallet,
      color: 'var(--color-accent)',
      description: 'Available to allocate',
    },
    {
      id: 'envelopes',
      icon: CreditCard,
      label: t.home.inEnvelopes,
      amount: envelopes,
      color: 'var(--color-success)',
      description: 'Active spending envelopes',
    },
    {
      id: 'savings',
      icon: PiggyBank,
      label: t.home.savings,
      amount: savings,
      color: 'var(--color-info)',
      description: 'Pockiva-recorded savings',
    },
    {
      id: 'debts',
      icon: AlertCircle,
      label: t.home.debtsOwed,
      amount: debts,
      color: 'var(--color-danger)',
      description: 'Loans & debts owed',
    },
  ]

  return (
    <div className="screen-page plan-screen" data-testid="plan-screen">
      <header className="screen-heading">
        <div>
          <h1>{t.plan.title}</h1>
          <p>Where your money sits, with reports, history, and account controls.</p>
        </div>
      </header>

      <nav className="filter-pills" aria-label="Plan and history tools">
        <NavLink to="/app/plan" className={({ isActive }) => `filter-pill${isActive ? ' filter-pill--active' : ''}`} style={{ textDecoration: 'none' }}>Plan</NavLink>
        <NavLink to="/app/history" className="filter-pill" style={{ textDecoration: 'none' }}>History</NavLink>
        <NavLink to="/app/report" className="filter-pill" style={{ textDecoration: 'none' }}>Reports</NavLink>
        <NavLink to="/app/settings" className="filter-pill" style={{ textDecoration: 'none' }}>Settings</NavLink>
      </nav>

      <section className="screen-content">
        {/* Net Position Card */}
        <div className={`summary-card net-position ${netPosition >= 0 ? 'positive' : 'negative'}`}>
          <div className="card-header">
            <span className="card-label">{t.home.netPosition}</span>
          </div>
          <div className="card-value">{formatMoney(Math.abs(netPosition))}</div>
          <div className="card-sub">{netPosition >= 0 ? 'You own more than you owe' : 'You owe more than you own'}</div>
        </div>

        {/* Bank Balance Card */}
        <div className="summary-card bank-balance">
          <div className="card-header">
            <span className="card-label">Pockiva balance</span>
          </div>
          <div className="card-value">{formatMoney(bankBalance)}</div>
          <div className="card-sub">Recorded across wallet, envelopes and savings. Not a live bank balance.</div>
        </div>

        {/* Plan Breakdown */}
        <div className="plan-breakdown">
          <h2 className="section-title">Your Money Plan</h2>
          <div className="plan-grid">
            {planItems.map(item => (
              <PlanCard key={item.id} {...item} />
            ))}
          </div>
        </div>

        {/* Subscription */}
        <SubscriptionSection currentTier={planTier} />
      </section>
    </div>
  )
}

function PlanCard({ icon: Icon, label, amount, color, description }: {
  icon: React.ComponentType<{ size?: number }>
  label: string
  amount: number
  color: string
  description: string
}) {
  const percentage = 0

  return (
    <div className="plan-card" style={{ '--item-color': color } as React.CSSProperties}>
      <div className="plan-card-header">
        <div className="plan-card-icon" style={{ backgroundColor: color }}>
          <Icon size={20} />
        </div>
        <div>
          <div className="plan-card-label">{label}</div>
          <div className="plan-card-desc">{description}</div>
        </div>
      </div>
      <div className="plan-card-value">{formatMoney(amount)}</div>
      <div className="plan-card-progress">
        <div className="progress-bar">
          <div className="progress-fill" style={{ width: `${percentage}%`, backgroundColor: color }} />
        </div>
        <span className="progress-text">{percentage}% funded</span>
      </div>
    </div>
  )
}

const PACKAGES = [
  {
    id: 'starter',
    name: 'Starter',
    icon: Wallet,
    priceMonthly: 19900,
    features: [
      'Personal money planning',
      'Spending and savings tracking',
      'Data export',
    ],
  },
  {
    id: 'plus',
    name: 'Plus',
    icon: Zap,
    priceMonthly: 49900,
    features: [
      'Everything in Starter',
      'Advanced goals, reports, and reminders',
    ],
    highlight: true,
  },
  {
    id: 'connect',
    name: 'Connect',
    icon: Link2,
    priceMonthly: 150000,
    features: [
      'Everything in Plus',
      'Institution connections, when available',
    ],
    comingSoon: true,
  },
]

interface SubState {
  tier: string
  status: string
  trial_ends_at: string | null
  current_period_end: string | null
  billing: string | null
}

function SubscriptionSection({ currentTier }: { currentTier: string }) {
  const [sub, setSub] = useState<SubState | null>(null)
  const setPlanTier = useStore(s => s.setPlanTier)

  const refreshSub = async () => {
    if (!getToken()) return
    try {
      const s = await apiFetch<SubState>('/subscription')
      setSub(s)
      if (s.status === 'active' && s.tier !== 'free') setPlanTier(s.tier)
    } catch { /* not signed in / offline */ }
  }

  useEffect(() => { refreshSub() }, [])

  const trialDays = sub?.trial_ends_at
    ? Math.max(0, Math.ceil((new Date(sub.trial_ends_at).getTime() - Date.now()) / 86_400_000))
    : null
  const activePackage = PACKAGES.find(packageTier => packageTier.id === currentTier)

  return (
    <section className="subscription-section" style={{ marginTop: 'var(--space-6)' }}>
      <div className="section-heading">
        <h2 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Crown size={20} color="var(--color-accent)" /> Pockiva Plan
        </h2>
        {activePackage && (
          <span className="tag tag--success">Current: {activePackage.name}</span>
        )}
      </div>

      {/* Trial / grace status */}
      {sub?.status === 'trialing' && trialDays !== null && (
        <p className="banner" style={{ marginBottom: 16 }}>
          Trial: {trialDays} day{trialDays !== 1 ? 's' : ''} left. Choose a package below to keep using Pockiva.
        </p>
      )}
      {sub?.status === 'grace' && (
        <p className="banner" style={{ marginBottom: 16, background: 'var(--tag-debt-bg)', borderColor: 'var(--tag-debt-text)', color: 'var(--tag-debt-text)' }}>
          Payment overdue: renew to avoid losing access.
        </p>
      )}
      {sub && !activePackage && sub.status !== 'trialing' && sub.status !== 'grace' && (
        <p className="banner" style={{ marginBottom: 16 }}>
          Your current access remains active while the new packages are prepared. Checkout is not available yet.
        </p>
      )}
      <p style={{ margin: '0 0 16px', color: 'var(--color-text-muted)', fontSize: 13, lineHeight: 1.5 }}>
        Proposed monthly prices in KES. Package checkout is not available yet; prices and features may change.
      </p>
      <div className="plan-grid">
        {PACKAGES.map(tier => {
          const isCurrent = tier.id === currentTier

          return (
            <article
              key={tier.id}
              className="plan-card"
              style={{
                '--item-color': tier.highlight ? 'var(--color-accent)' : 'var(--color-primary)',
                border: tier.highlight ? '2px solid var(--color-accent)' : '1px solid var(--color-border)',
                position: 'relative',
              } as React.CSSProperties}
            >
              {tier.highlight && (
                <span className="tag tag--warning" style={{ position: 'absolute', top: 8, right: 8 }}>
                  Most popular
                </span>
              )}
              {isCurrent && (
                <span className="tag tag--success" style={{ position: 'absolute', top: 8, right: 8 }}>
                  Current
                </span>
              )}

              <div className="plan-card-header">
                <div className="plan-card-icon" style={{ backgroundColor: tier.highlight ? 'var(--color-accent)' : 'var(--color-primary)' }}>
                  <tier.icon size={20} />
                </div>
                <div>
                  <div className="plan-card-label">{tier.name}</div>
                </div>
              </div>

              <div className="plan-card-value">
                {formatMoney(tier.priceMonthly, 'KES')}/month
              </div>

              <ul className="plan-features">
                {tier.features.map(f => (
                  <li key={f}>
                    <Check size={14} color="var(--color-success)" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>

              {!isCurrent && (
                <button
                  className="btn btn-primary"
                  style={{ width: '100%', marginTop: 12, minHeight: 44 }}
                  disabled
                >
                  {tier.id === 'connect' ? 'Coming soon' : 'Checkout unavailable'}
                </button>
              )}
              {isCurrent && (
                <button
                  className="btn btn--ghost"
                  disabled
                  style={{ width: '100%', marginTop: 12, minHeight: 44, opacity: .6 }}
                >
                  Current plan
                </button>
              )}
            </article>
          )
        })}
      </div>
    </section>
  )
}