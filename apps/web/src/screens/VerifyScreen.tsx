import { useEffect, useRef, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { BrandWordmark } from '@/components/BrandWordmark'
import { apiFetch, setTokens } from '@/lib/api'
import { getMeta, setMeta } from '@/lib/db'
import { useStore } from '@/store'

export function VerifyScreen() {
  const navigate = useNavigate()
  const location = useLocation()
  const state = location.state as { identifier: string; name?: string; isSignIn?: boolean; devCode?: string } | null
  const { setAuth } = useStore()

  const [digits, setDigits] = useState(['', '', '', '', '', ''])
  const [error, setError] = useState('')
  const [accountAction, setAccountAction] = useState<'sign_in' | 'sign_up' | null>(null)
  const [busy, setBusy] = useState(false)
  const [resendBusy, setResendBusy] = useState(false)
  const [devCode, setDevCode] = useState(state?.devCode ?? '')
  const [resendSecs, setResendSecs] = useState(30)
  const inputs = useRef<(HTMLInputElement | null)[]>([])
  const isPhone = state?.identifier.startsWith('+') ?? false

  useEffect(() => {
    if (!state?.identifier) { navigate('/welcome', { replace: true }); return }
    inputs.current[0]?.focus()
  }, [])

  useEffect(() => {
    if (resendSecs <= 0) return
    const id = setTimeout(() => setResendSecs(s => s - 1), 1000)
    return () => clearTimeout(id)
  }, [resendSecs])

  const handleChange = (i: number, val: string) => {
    // Handle paste of full code
    if (val.length > 1) {
      const clean = val.replace(/\D/g, '').slice(0, 6)
      const next = [...digits]
      for (let j = 0; j < 6; j++) next[j] = clean[j] ?? ''
      setDigits(next)
      inputs.current[Math.min(clean.length, 5)]?.focus()
      if (clean.length === 6) void submit(clean)
      return
    }
    if (!/^\d?$/.test(val)) return
    const next = [...digits]
    next[i] = val
    setDigits(next)
    if (val && i < 5) inputs.current[i + 1]?.focus()
    if (next.every(d => d) && next.join('').length === 6) void submit(next.join(''))
  }

  const handleKeyDown = (i: number, e: React.KeyboardEvent) => {
    if (e.key === 'Backspace' && !digits[i] && i > 0) inputs.current[i - 1]?.focus()
  }

  const submit = async (code: string) => {
    if (busy) return
    setBusy(true)
    setError('')
    setAccountAction(null)
    try {
      const res = await fetch('/api/v1/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: state!.identifier, code, intent: state!.isSignIn ? 'sign_in' : 'sign_up' }),
      })
      const tokens = await res.json().catch(() => null) as {
        access_token?: string
        refresh_token?: string
        detail?: string | { code?: string; message?: string }
      } | null
      if (!res.ok || !tokens?.access_token || !tokens.refresh_token) {
        const code = typeof tokens?.detail === 'object' ? tokens.detail.code : undefined
        if (code === 'ACCOUNT_NOT_FOUND') setAccountAction('sign_up')
        if (code === 'ACCOUNT_EXISTS') setAccountAction('sign_in')
        const detail = typeof tokens?.detail === 'string' ? tokens.detail : tokens?.detail?.message
        throw new Error(res.status === 502 || res.status === 503
          ? 'Verification is temporarily unavailable. Please try again later.'
          : detail ?? 'Invalid code.')
      }
      setTokens(tokens.access_token, tokens.refresh_token)
      const profile = await apiFetch<{
        id: string
        plan_tier: string
        display_name: string | null
        email: string | null
        country: string
        locale: string
        base_currency: string
        currency_minor_unit_digits: number
        timezone: string
      }>('/auth/me')
      setAuth(tokens.access_token, profile.id, profile.plan_tier)
      useStore.getState().setLastActive(Date.now())
      useStore.getState().setLastVerifiedAt(Date.now())
      useStore.getState().setPrefs({
        country: profile.country,
        locale: profile.locale,
        currency: profile.base_currency,
        currencyMinorUnitDigits: profile.currency_minor_unit_digits,
        timezone: profile.timezone,
      })
      await setMeta('user_email', profile.email ?? state!.identifier)
      if (profile.display_name) await setMeta('user_name', profile.display_name)

      // Determine new vs existing by whether the account already has a display_name
      const isExistingUser = !!profile.display_name

      if (isExistingUser) {
        // Existing user — check if this device has a wrapped device key
        const deviceWrapped = await getMeta<string>('device_wrapped_dek')
        if (deviceWrapped) {
          navigate('/app/', { replace: true })
        } else {
          navigate('/unlock/new-device', { replace: true, state: { name: profile.display_name } })
        }
      } else {
        // New user — set name then go to PIN setup
        if (state!.name) {
          await apiFetch('/auth/me', { method: 'PATCH', body: { display_name: state!.name } })
          await setMeta('user_name', state!.name)
        }
        navigate('/setup/pin', { replace: true, state: { name: state!.name } })
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not verify code.')
      setDigits(['', '', '', '', '', ''])
      inputs.current[0]?.focus()
    } finally { setBusy(false) }
  }

  const resend = async () => {
    if (resendSecs > 0 || resendBusy) return
    setError('')
    setAccountAction(null)
    setResendBusy(true)
    try {
      const response = await fetch('/api/v1/auth/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: state!.identifier, intent: state!.isSignIn ? 'sign_in' : 'sign_up' }),
      })
      const result = await response.json().catch(() => null) as {
        _dev_code?: string
        detail?: string | { code?: string; message?: string }
      } | null
      if (!response.ok || !result) {
        const code = typeof result?.detail === 'object' ? result.detail.code : undefined
        if (code === 'ACCOUNT_NOT_FOUND') setAccountAction('sign_up')
        if (code === 'ACCOUNT_EXISTS') setAccountAction('sign_in')
        const detail = typeof result?.detail === 'string' ? result.detail : result?.detail?.message
        throw new Error(response.status === 502 || response.status === 503
          ? 'Verification is temporarily unavailable. Please try again later.'
          : detail ?? `Could not resend code (HTTP ${response.status}).`)
      }
      setDevCode(result._dev_code ?? '')
      setDigits(['', '', '', '', '', ''])
      inputs.current[0]?.focus()
      setResendSecs(30)
    } catch (e) {
      setError(e instanceof TypeError
        ? 'Could not connect to the verification service. Check your connection and try again.'
        : e instanceof Error ? e.message : 'Could not resend verification code.')
    } finally {
      setResendBusy(false)
    }
  }

  return (
    <div className="auth-page">
      <button className="auth-back-btn" onClick={() => navigate(state?.isSignIn ? '/welcome?signin=1' : '/welcome', { state: { identifier: state?.identifier } })} aria-label="Back">← Back</button>
      <div className="auth-card">
        <div className="auth-logo">
          <img src="/icon.svg" alt="Pockiva" className="auth-icon" />
          <span className="auth-wordmark"><BrandWordmark /></span>
        </div>

        <h2 className="auth-heading">{isPhone ? 'Check your phone.' : 'Check your email.'}</h2>
        <p className="auth-sub">
          {devCode
            ? <>Development mode: no message was sent. Use the test code below for <strong>{state?.identifier}</strong>.</>
            : <>We sent a 6-digit code {isPhone ? 'by SMS' : 'by email'} to <strong>{state?.identifier}</strong>.</>}
        </p>

        {devCode && (
          <div className="auth-dev-code">
            <span>Dev code</span>
            <strong>{devCode}</strong>
          </div>
        )}

        <div className="auth-otp-row">
          {digits.map((d, i) => (
            <input
              key={i}
              aria-label={`Verification code digit ${i + 1}`}
              ref={el => { inputs.current[i] = el }}
              value={d}
              onChange={e => handleChange(i, e.target.value)}
              onKeyDown={e => handleKeyDown(i, e)}
              onPaste={e => { e.preventDefault(); handleChange(i, e.clipboardData.getData('text')) }}
              inputMode="numeric"
              maxLength={6}
              className={`auth-otp-box${error ? ' auth-otp-box--error' : ''}`}
            />
          ))}
        </div>

        {error && <p className="auth-error" role="alert">{error}</p>}
        {accountAction && (
          <button className="auth-link" onClick={() => navigate(accountAction === 'sign_in' ? '/welcome?signin=1' : '/welcome', { state: { identifier: state?.identifier } })}>
            {accountAction === 'sign_in' ? 'Go to sign in' : 'Go to sign up'}
          </button>
        )}

        <button
          className="auth-btn-primary"
          onClick={() => submit(digits.join(''))}
          disabled={busy || digits.join('').length < 6}
        >
          {busy ? 'Verifying…' : 'Verify and continue'}
        </button>

        <p className="auth-switch">
          {resendSecs > 0
            ? `Resend in ${resendSecs}s`
            : <button onClick={resend} className="auth-link" disabled={resendBusy}>{resendBusy ? 'Sending…' : 'Resend code'}</button>
          }
        </p>
      </div>
    </div>
  )
}
