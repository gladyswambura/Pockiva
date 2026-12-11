import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { apiFetch } from '@/lib/api'
import { importDekFromRecoveryCode } from '@/lib/crypto'
import { KeyRound } from 'lucide-react'

interface RecoveryRequestResponse {
  detail: string
  _dev_code?: string
}

export function RecoveryCodeScreen() {
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [requestBusy, setRequestBusy] = useState(false)
  const [requestMessage, setRequestMessage] = useState('')
  const [requestError, setRequestError] = useState('')
  const [developmentCode, setDevelopmentCode] = useState('')
  const [emailCode, setEmailCode] = useState('')
  const [requested, setRequested] = useState(false)
  const [manual, setManual] = useState(false)

  // Base64 recovery codes are case-sensitive; only remove display separators.
  const normalise = (raw: string) => raw.replace(/[\s\-]/g, '')

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError('')
    setCode(e.target.value)
  }

  const handleContinue = async () => {
    const clean = normalise(code)
    if (!clean) { setError('Paste or type your recovery code.'); return }
    setBusy(true)
    setError('')
    try {
      // Validate the code can actually import a DEK — catches malformed codes early
      const dek = await importDekFromRecoveryCode(clean)
      // Pass the validated DEK (as the raw code) to the reset-PIN screen
      navigate('/reset-pin', { state: { recoveryCode: clean, dek } })
    } catch {
      setError('That recovery code is not valid. Check it and try again.')
    } finally { setBusy(false) }
  }

  const handleRequestCode = async () => {
    setRequestBusy(true)
    setRequestMessage('')
    setRequestError('')
    setDevelopmentCode('')
    try {
      const response = await apiFetch<RecoveryRequestResponse>('/auth/recovery-code/email/request', {
        method: 'POST',
        body: {},
      })
      if (response._dev_code) {
        setDevelopmentCode(response._dev_code)
      }
      setRequested(true)
      setRequestMessage(response._dev_code
        ? 'Development mode: no email was sent. Use the test code below.'
        : response.detail)
    } catch (requestFailure) {
      const body = requestFailure && typeof requestFailure === 'object'
        ? requestFailure as { detail?: unknown }
        : null
      const detail = body?.detail
      setRequestError(
        typeof detail === 'string'
          ? detail
          : detail && typeof detail === 'object' && 'message' in detail && typeof detail.message === 'string'
            ? detail.message
            : 'Could not request your recovery code. Try again.'
      )
    } finally {
      setRequestBusy(false)
    }
  }

  const handleEmailRecovery = async () => {
    if (!/^\d{6}$/.test(emailCode) || busy) return
    setBusy(true)
    setRequestError('')
    try {
      const result = await apiFetch<{ recovery_code: string }>('/auth/recovery-code/email/verify', {
        method: 'POST', body: { code: emailCode },
      })
      await importDekFromRecoveryCode(result.recovery_code)
      navigate('/reset-pin', { state: { recoveryCode: result.recovery_code } })
    } catch (failure) {
      const body = failure && typeof failure === 'object' && 'detail' in failure ? failure.detail : null
      setRequestError(typeof body === 'string' ? body : 'Could not verify the code. Sign in again or try another code.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="lock-page lock-page--new-device">
      <div className="lock-page__top">
        <div className="new-device__lock-tile">
          <KeyRound size={28} strokeWidth={2} />
        </div>
        <h1 className="lock-page__heading" style={{ fontSize: 20 }}>Recover your account</h1>
        <p className="lock-page__sub" style={{ maxWidth: 280 }}>
          {manual ? 'Enter the recovery code you saved to unlock your encrypted names.'
            : 'Verify your email to restore your encrypted names and set a new PIN.'}
        </p>

        {manual ? <input
          className="auth-input"
          value={code}
          onChange={handleChange}
          placeholder="Paste your recovery code"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          style={{ width: '100%', maxWidth: 320, fontFamily: 'ui-monospace, monospace', fontSize: 14, letterSpacing: '0.05em' }}
        /> : requested && <input className="auth-input" value={emailCode} inputMode="numeric"
          autoComplete="one-time-code" maxLength={6} aria-label="Email verification code"
          placeholder="6-digit email code" onChange={event => setEmailCode(event.target.value.replace(/\D/g, ''))}
          style={{ width: '100%', maxWidth: 320 }} />}

        {error && <p className="lock-page__error" role="alert" style={{ marginTop: 8 }}>{error}</p>}
        {!manual && <button
          className="new-device__link"
          onClick={handleRequestCode}
          disabled={requestBusy}
          style={{ marginTop: 14 }}
        >
          {requestBusy ? 'Sending…' : requested ? 'Send another email code' : 'Send email verification code'}
        </button>}
        {requestMessage && <p className="lock-page__sub" role="status" style={{ marginTop: 10 }}>{requestMessage}</p>}
        {requestError && <p className="lock-page__error" role="alert" style={{ marginTop: 10 }}>{requestError}</p>}
        {requestError && <button className="new-device__link" onClick={() => navigate('/welcome?signin=1')}>
          Sign in with email
        </button>}
        {developmentCode && (
          <div className="auth-recovery-code" style={{ userSelect: 'all', marginTop: 10 }}>
            {developmentCode}
          </div>
        )}
        <button className="new-device__link" style={{ marginTop: 14 }}
          onClick={() => { setManual(!manual); setError(''); setRequestError('') }}>
          {manual ? 'Use email recovery' : 'Use my saved recovery code instead'}
        </button>
      </div>

      <div className="lock-page__keypad-panel">
        <button
          className="lock-keypad__submit"
          onClick={manual ? handleContinue : handleEmailRecovery}
          disabled={busy || (manual ? !code.trim() : !/^\d{6}$/.test(emailCode))}
          style={{ width: '100%', maxWidth: 320 }}
        >
          {busy ? 'Checking…' : manual ? 'Continue' : 'Verify and set PIN'}
        </button>
        <button
          className="new-device__link"
          onClick={() => navigate(-1)}
          style={{ marginTop: 12 }}
        >
          ← Back to PIN
        </button>
      </div>
    </div>
  )
}
