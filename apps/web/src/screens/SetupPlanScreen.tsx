import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BrandWordmark } from '@/components/BrandWordmark'
import { apiFetch } from '@/lib/api'
import { useStore } from '@/store'
import { showToast } from '@/components/Toast'
import { currencyCodes, currencyDisplayName } from '@/lib/currencies'
import { Layers, FileText } from 'lucide-react'

const PLANS = [
  {
    id: 'blank',
    icon: FileText,
    label: 'Blank slate',
    desc: 'Start from scratch. Add your own envelopes as you go.',
    badge: null,
    color: '#596781',
    bg: '#F3F5F8',
  },
  {
    id: 'starter_template',
    icon: Layers,
    label: 'Starter template',
    desc: 'Preview editable envelopes using your available money or your own planning amount. No fixed amount is required.',
    badge: 'Popular',
    color: '#0B2249',
    bg: '#EFF6FF',
  },
]

export function SetupPlanScreen() {
  const navigate = useNavigate()
  const { setIsNewUser, currency, setPrefs } = useStore()
  const [selected, setSelected] = useState<string | null>(null)
  const [currencyBusy, setCurrencyBusy] = useState(false)
  const [error, setError] = useState('')

  const saveCurrency = async (nextCurrency: string) => {
    if (nextCurrency === currency || currencyBusy) return
    setCurrencyBusy(true)
    setError('')
    try {
      const profile = await apiFetch<{
        base_currency: string
        currency_minor_unit_digits: number
      }>('/auth/me', {
        method: 'PATCH',
        body: { base_currency: nextCurrency },
      })
      setPrefs({
        currency: profile.base_currency,
        currencyMinorUnitDigits: profile.currency_minor_unit_digits,
      })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save your base currency.')
    } finally {
      setCurrencyBusy(false)
    }
  }

  const handleStart = async () => {
    if (!selected) {
      setError('Choose a starting point to continue.')
      return
    }
    setError('')
    setIsNewUser(true)
    if (selected === 'starter_template') {
      navigate('/app/envelopes?action=template', { replace: true })
    } else {
      showToast('Your account is ready. Add income or envelopes when you are ready.')
      navigate('/app/', { replace: true })
    }
  }

  return (
    <div className="auth-page setup-plan-page">
      <button className="auth-back-btn" onClick={() => navigate(-1)} aria-label="Back">← Back</button>
      <div className="auth-card auth-card--wide">
        <div className="auth-logo" onClick={() => navigate('/', { replace: true })} role="button" tabIndex={0} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && navigate('/', { replace: true })}>
          <img src="/icon.svg" alt="Pockiva" className="auth-icon" />
          <span className="auth-wordmark"><BrandWordmark /></span>
        </div>

        <h2 className="auth-heading">How do you want to start?</h2>
        <p className="auth-sub">Choose your base currency first, then pick a starting point. You can adjust your envelopes later.</p>

        <div className="auth-field" style={{ marginBottom: 16 }}>
          <label className="auth-label" htmlFor="base-currency">Base currency</label>
          <select
            id="base-currency"
            className="auth-input"
            value={currency}
            disabled={currencyBusy}
            onChange={event => void saveCurrency(event.target.value)}
          >
            {[...new Set([...currencyCodes, currency])].sort().map(code => (
              <option key={code} value={code}>{code} — {currencyDisplayName(code)}</option>
            ))}
          </select>
          <p className="auth-sub" style={{ margin: '6px 0 0', fontSize: 12 }}>
            Choose before setting up envelopes. Pockiva will not convert existing amounts.
          </p>
        </div>

        <div className="plan-cards">
          {PLANS.map(p => {
            const Icon = p.icon
            const active = selected === p.id
            return (
              <button
                key={p.id}
                className={`plan-card${active ? ' plan-card--active' : ''}`}
                onClick={() => setSelected(p.id)}
                aria-pressed={active}
              >
                <div className="plan-card__icon" style={{ background: p.bg, color: p.color }}>
                  <Icon size={22} strokeWidth={2} />
                </div>
                <div className="plan-card__content">
                  <div className="plan-card__label">
                    {p.label}
                    {p.badge && <span className="plan-card__badge">{p.badge}</span>}
                  </div>
                  <p className="plan-card__desc">{p.desc}</p>
                </div>
                <div className={`plan-card__radio${active ? ' plan-card__radio--on' : ''}`} />
              </button>
            )
          })}
        </div>

        {error && <p className="auth-error" role="alert">{error}</p>}

        <button className="auth-btn-primary" onClick={handleStart} disabled={!selected} style={{ marginTop: 20 }}>
          {selected === 'starter_template' ? 'Preview Starter template →' : selected ? 'Go to Pockiva →' : 'Choose a starting point'}
        </button>
      </div>
    </div>
  )
}
