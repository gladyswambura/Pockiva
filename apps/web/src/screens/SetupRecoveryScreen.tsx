import { useEffect, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { BrandWordmark } from '@/components/BrandWordmark'
import { showToast } from '@/components/Toast'
import { apiFetch } from '@/lib/api'
import { Shield } from 'lucide-react'

export function SetupRecoveryScreen() {
  const navigate = useNavigate()
  const location = useLocation()
  const state = location.state as { recoveryCode: string; name?: string } | null
  const [saved, setSaved] = useState(false)
  const [emailAvailable, setEmailAvailable] = useState<boolean | null>(null)
  const [privateRecovery, setPrivateRecovery] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    apiFetch<{ email_available: boolean }>('/auth/recovery-code/status')
      .then(result => { if (active) setEmailAvailable(result.email_available) })
      .catch(() => { if (active) setError('Could not check email recovery. Check your connection and refresh this page.') })
    return () => { active = false }
  }, [])

  if (!state?.recoveryCode) {
    navigate('/welcome', { replace: true })
    return null
  }

  const { recoveryCode } = state
  const continueToPlan = () => navigate('/setup/plan', { replace: true, state: { name: state.name } })

  const handleContinue = async () => {
    if (busy || ((privateRecovery || emailAvailable === false) && !saved) || emailAvailable === null) return
    setError('')
    if (privateRecovery || emailAvailable === false) {
      continueToPlan()
      return
    }

    setBusy(true)
    try {
      await apiFetch('/auth/recovery-code/backup', {
        method: 'PUT',
        body: { recovery_code: recoveryCode, consent: true },
      })
      showToast('Email recovery enabled.')
      continueToPlan()
    } catch (failure) {
      const body = failure && typeof failure === 'object' ? failure as { detail?: unknown } : null
      setError(typeof body?.detail === 'string' ? body.detail : 'Could not enable email recovery. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const handleCopy = () => {
    navigator.clipboard.writeText(recoveryCode)
      .then(() => { showToast('Recovery code copied.'); setSaved(true) })
      .catch(() => showToast('Copy failed — select and copy the code manually.'))
  }

  const handleDownload = () => {
    const blob = new Blob([`Pockiva recovery code\n\n${recoveryCode}\n\nKeep this somewhere safe and private.`], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'pockiva-recovery-code.txt'
    a.click()
    URL.revokeObjectURL(url)
    setSaved(true)
  }

  return (
    <div className="auth-page">
      <button className="auth-back-btn" onClick={() => navigate(-1)} aria-label="Back">← Back</button>
      <div className="auth-card">
        <div className="auth-logo">
          <img src="/icon.svg" alt="Pockiva" className="auth-icon" />
          <span className="auth-wordmark"><BrandWordmark /></span>
        </div>

        <div className="auth-icon-badge">
          <Shield size={22} strokeWidth={2} />
        </div>

        <h2 className="auth-heading">Keep your account recoverable</h2>
        {emailAvailable === null ? (
          <p className="auth-sub">Checking your recovery options...</p>
        ) : emailAvailable === false ? (
          <p className="auth-sub">This account has no verified email. Save a recovery code to unlock your encrypted names on a new device.</p>
        ) : (
          <p className="auth-sub">
            Recover access with an email verification code if you lose your device or forget your PIN.
            Pockiva stores an encrypted recovery key that its server can decrypt, so this is not zero-knowledge.
          </p>
        )}

        {emailAvailable !== null && (
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginTop: 18, fontSize: 13 }}>
            <input type="checkbox" checked={privateRecovery || !emailAvailable} disabled={!emailAvailable}
              onChange={event => setPrivateRecovery(event.target.checked)} />
            <span>Advanced privacy: keep my own recovery code instead of using email recovery.</span>
          </label>
        )}
        {(privateRecovery || emailAvailable === false) && (
          <>
            <p className="auth-sub" style={{ marginTop: 12 }}>Save this code somewhere private. Without it, your encrypted names cannot be recovered on a new device.</p>
            <div className="auth-recovery-code" style={{ userSelect: 'all' }}>{recoveryCode}</div>
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button className="auth-btn-ghost" onClick={handleCopy} style={{ flex: 1 }}>Copy</button>
              <button className="auth-btn-ghost" onClick={handleDownload} style={{ flex: 1 }}>Download</button>
            </div>
          </>
        )}

        {error && <p role="alert" style={{ color: 'var(--color-danger)', fontSize: 13, marginTop: 12 }}>{error}</p>}

        <button
          className="auth-btn-primary"
          onClick={handleContinue}
          disabled={busy || emailAvailable === null || ((privateRecovery || emailAvailable === false) && !saved)}
          style={{ marginTop: 16 }}
        >
          {busy ? 'Enabling…' : privateRecovery || emailAvailable === false ? 'Continue with recovery code' : 'Enable email recovery & continue'}
        </button>
        {(privateRecovery || emailAvailable === false) && !saved && (
          <p className="auth-hint">Copy or download the code first to continue.</p>
        )}
      </div>
    </div>
  )
}
