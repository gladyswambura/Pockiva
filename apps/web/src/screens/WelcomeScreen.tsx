import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { BrandWordmark } from '@/components/BrandWordmark'

type InputMode = 'phone' | 'email'

interface Country { code: string; name: string; dial: string; flag: string; digits: [number, number] }

const COUNTRIES: Country[] = [
  { code: 'KE', name: 'Kenya', dial: '+254', flag: '🇰🇪', digits: [9, 9] },
  { code: 'UG', name: 'Uganda', dial: '+256', flag: '🇺🇬', digits: [9, 9] },
  { code: 'TZ', name: 'Tanzania', dial: '+255', flag: '🇹🇿', digits: [9, 9] },
  { code: 'RW', name: 'Rwanda', dial: '+250', flag: '🇷🇼', digits: [9, 9] },
  { code: 'ET', name: 'Ethiopia', dial: '+251', flag: '🇪🇹', digits: [9, 9] },
  { code: 'GH', name: 'Ghana', dial: '+233', flag: '🇬🇭', digits: [9, 9] },
  { code: 'NG', name: 'Nigeria', dial: '+234', flag: '🇳🇬', digits: [10, 10] },
  { code: 'ZA', name: 'South Africa', dial: '+27', flag: '🇿🇦', digits: [9, 9] },
  { code: 'ZM', name: 'Zambia', dial: '+260', flag: '🇿🇲', digits: [9, 9] },
  { code: 'MW', name: 'Malawi', dial: '+265', flag: '🇲🇼', digits: [9, 9] },
  { code: 'ZW', name: 'Zimbabwe', dial: '+263', flag: '🇿🇼', digits: [9, 9] },
  { code: 'OTHER', name: 'Other country', dial: '', flag: '🌐', digits: [7, 15] },
]

function validateEmail(v: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())
}
function nationalDigits(v: string, country: Country) {
  let digits = v.replace(/\D/g, '')
  const dialCode = country.dial.slice(1)
  if (digits.startsWith(dialCode) && digits.length > country.digits[1]) {
    digits = digits.slice(dialCode.length)
  }
  if (digits.startsWith('0')) digits = digits.slice(1)
  return digits
}

function validatePhone(v: string, country: Country) {
  if (country.code === 'OTHER') return /^\+[1-9]\d{6,14}$/.test(v.replace(/[\s()-]/g, ''))
  const digits = nationalDigits(v, country)
  return digits.length >= country.digits[0] && digits.length <= country.digits[1]
}

export function WelcomeScreen() {
  const navigate = useNavigate()
  const location = useLocation()
  const initialIdentifier = (location.state as { identifier?: string } | null)?.identifier ?? ''
  const [searchParams, setSearchParams] = useSearchParams()
  const isSignIn = searchParams.get('signin') === '1'

  const [mode, setMode] = useState<InputMode>(initialIdentifier.startsWith('+') ? 'phone' : 'email')
  const [country, setCountry] = useState<Country>(() =>
    initialIdentifier.startsWith('+')
      ? COUNTRIES.find(item => item.dial && initialIdentifier.startsWith(item.dial)) ?? COUNTRIES[COUNTRIES.length - 1]
      : COUNTRIES[0])
  const [dropOpen, setDropOpen] = useState(false)
  const [name, setName] = useState('')
  const [value, setValue] = useState(initialIdentifier)
  const [error, setError] = useState('')
  const [accountMissing, setAccountMissing] = useState(false)
  const [busy, setBusy] = useState(false)
  const dropRef = useRef<HTMLDivElement>(null)

  const isPhone = mode === 'phone'

  const getIdentifier = () => {
    if (!isPhone) return value.trim().toLowerCase()
    if (country.code === 'OTHER') return value.replace(/[\s()-]/g, '')
    const digits = nationalDigits(value, country)
    return `${country.dial}${digits}`
  }

  const isValid = () =>
    isPhone ? validatePhone(value, country) : validateEmail(value)

  useEffect(() => {
    if (!dropOpen) return
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!dropRef.current?.contains(event.target as Node)) setDropOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDropOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [dropOpen])

  const handleNext = async () => {
    if (busy) return
    if (!isValid()) {
      setError(isPhone
        ? country.code === 'OTHER' ? 'Enter a complete international number, starting with + and the country code.' : `Enter a valid phone number for ${country.name}.`
        : 'Enter a valid email address.')
      return
    }
    if (!isSignIn && !name.trim()) { setError('Please enter your name.'); return }
    setError('')
    setAccountMissing(false)
    setBusy(true)
    try {
      const identifier = getIdentifier()
      const res = await fetch('/api/v1/auth/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, intent: isSignIn ? 'sign_in' : 'sign_up' }),
      })
      const result = await res.json().catch(() => null) as {
        _dev_code?: string
        detail?: string | { code?: string; message?: string }
      } | null
      if (!res.ok) {
        setAccountMissing(typeof result?.detail === 'object' && result.detail.code === 'ACCOUNT_NOT_FOUND')
        const detail = typeof result?.detail === 'string' ? result.detail : result?.detail?.message
        const message = res.status === 502 || res.status === 503
          ? 'Verification is temporarily unavailable. In local development, start the Pockiva API and database, then try again.'
          : detail ?? `Could not send code (HTTP ${res.status}).`
        throw new Error(message)
      }
      if (!result) throw new Error('The verification service returned an unexpected response.')
      navigate('/verify', {
        state: { identifier, name: name.trim(), isSignIn, devCode: result._dev_code ?? '' },
      })
    } catch (e) {
      setError(e instanceof TypeError
        ? 'Could not connect to the verification service. Check your connection and try again.'
        : e instanceof Error ? e.message : 'Could not send verification code.')
    } finally { setBusy(false) }
  }

  const switchMode = (m: InputMode) => { setMode(m); setValue(''); setError(''); setAccountMissing(false) }
  const selectCountry = (c: Country) => { setCountry(c); setDropOpen(false); setValue(''); setError(''); setAccountMissing(false) }

  return (
    <div className="auth-page">
      <div className="auth-card">

        {/* Logo */}
        <div
          className="auth-logo"
          onClick={() => navigate('/', { replace: true })}
          role="button" tabIndex={0}
          onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && navigate('/', { replace: true })}
        >
          <img src="/icon.svg" alt="Pockiva" className="auth-icon" />
          <span className="auth-wordmark"><BrandWordmark /></span>
        </div>
        <p className="auth-tagline">Give your money a place.</p>

        {/* Name field — sign-up only */}
        {!isSignIn && (
          <div className="auth-field">
            <label className="auth-label" htmlFor="name-input">Your name</label>
            <input
              id="name-input"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g. Amina Wanjiku"
              autoComplete="name"
              className="auth-input"
              onKeyDown={e => e.key === 'Enter' && handleNext()}
            />
          </div>
        )}

        {/* Phone / Email toggle */}
        <div className="auth-toggle">
          <button
            className={`auth-toggle__btn${isPhone ? ' auth-toggle__btn--active' : ''}`}
            onClick={() => switchMode('phone')}
          >Phone</button>
          <button
            className={`auth-toggle__btn${!isPhone ? ' auth-toggle__btn--active' : ''}`}
            onClick={() => switchMode('email')}
          >Email</button>
        </div>

        {/* Phone input with country picker */}
        {isPhone ? (
          <div className="auth-field">
            <label className="auth-label" htmlFor="phone-input">Phone number</label>
            <div className="auth-input-wrap auth-input-wrap--phone">
              <div className="auth-country-wrap" ref={dropRef}>
                <button
                  type="button"
                  className="auth-country-btn"
                  aria-label={`Country code: ${country.name} ${country.dial}`}
                  aria-haspopup="listbox"
                  aria-expanded={dropOpen}
                  aria-controls="country-picker-options"
                  onClick={() => setDropOpen(o => !o)}
                >
                  <span className="auth-country-flag">{country.flag}</span>
                  <span className="auth-country-dial">{country.dial}</span>
                  <span className="auth-country-caret" aria-hidden="true">▾</span>
                </button>
                {dropOpen && (
                  <div id="country-picker-options" className="auth-country-drop" role="listbox" aria-label="Select country">
                    {COUNTRIES.map(c => (
                      <button
                        type="button"
                        key={c.code}
                        className={`auth-country-opt${c.code === country.code ? ' auth-country-opt--active' : ''}`}
                        role="option"
                        aria-selected={c.code === country.code}
                        onClick={() => selectCountry(c)}
                      >
                        <span className="auth-country-opt-flag" aria-hidden="true">{c.flag}</span>
                        <span className="auth-country-opt-name">{c.name}</span>
                        <span className="auth-country-opt-dial">{c.dial}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <input
                id="phone-input"
                value={value}
                onChange={e => { setValue(e.target.value); setError(''); setAccountMissing(false) }}
                type="tel"
                autoComplete="tel-national"
                inputMode="numeric"
                placeholder={country.code === 'OTHER' ? '+ country code and number' : country.code === 'ZW' ? '77 123 4567' : '712 345 678'}
                className="auth-input"
                onKeyDown={e => e.key === 'Enter' && handleNext()}
              />
            </div>
          </div>
        ) : (
          <div className="auth-field">
            <label className="auth-label" htmlFor="email-input">Email address</label>
            <input
              id="email-input"
              value={value}
              onChange={e => { setValue(e.target.value); setError(''); setAccountMissing(false) }}
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder="you@example.com"
              className="auth-input"
              onKeyDown={e => e.key === 'Enter' && handleNext()}
            />
          </div>
        )}

        {isPhone && country.code === 'OTHER' && <p className="auth-hint">Include + and your country calling code.</p>}
        {error && <p className="auth-error" role="alert">{error}</p>}
        {accountMissing && (
          <button type="button" className="auth-link" onClick={() => { setSearchParams({ signin: '0' }); setError(''); setAccountMissing(false) }}>
            Go to sign up
          </button>
        )}

        <button
          className="auth-btn-primary"
          onClick={handleNext}
          disabled={busy || !value.trim()}
        >
          {busy ? 'Sending code…' : 'Send my code'}
        </button>

        <p className="auth-hint">
          {isPhone ? 'We send a 6-digit code by SMS. No password to remember.' : 'We send a 6-digit code by email. No password to remember.'}
        </p>

        <p className="auth-switch">
          {isSignIn ? (
            <>Don&apos;t have an account?{' '}
              <button onClick={() => { setSearchParams({ signin: '0' }); setError(''); setAccountMissing(false) }} className="auth-link">Sign up</button>
            </>
          ) : (
            <>Already have an account?{' '}
              <button onClick={() => { setSearchParams({ signin: '1' }); setError(''); setAccountMissing(false) }} className="auth-link">Sign in</button>
            </>
          )}
        </p>
      </div>
    </div>
  )
}
