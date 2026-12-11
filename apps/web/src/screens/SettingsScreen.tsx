import { useEffect, useState } from 'react'
import { useStore } from '@/store'
import { apiFetch, clearTokens } from '@/lib/api'
import { clearLocalData, clearLocalUserData, getMeta } from '@/lib/db'
import { decryptText, exportDekAsRecoveryCode, unwrapDek, type WrappedDek } from '@/lib/crypto'
import { transactionCsv } from '@/lib/transactionCsv'
import { ConfirmDialog } from '@/components/Shared'
import { showToast } from '@/components/Toast'
import { formatMoney } from '@/lib/money'
import { currencyCodes, currencyDisplayName, timeZoneNames } from '@/lib/currencies'
import { BottomSheet } from '@/components/BottomSheet'
import { deleteJournal } from '@/lib/journal'
import { deletePlanner } from '@/lib/planner'

interface ExportData {
  user: { base_currency: string; currency_minor_unit_digits: number }
  accounts: { id: string; kind: string; name_enc: string | null }[]
  ledger_entries: {
    created_at: string
    kind: string
    from_account_id: string | null
    to_account_id: string | null
    amount_cents: number
  }[]
}

export function SettingsScreen() {
  const {
    locale, currency, country, timezone, theme, faithContent, setPrefs, clearAuth, summary, envelopes, dek, userId,
    setSummary, setEnvelopes, setLoans, setIsNewUser,
  } = useStore()
  const [countryDraft, setCountryDraft] = useState(country)
  const [timezoneDraft, setTimezoneDraft] = useState(timezone)
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteText, setDeleteText] = useState('')
  const [deletePin, setDeletePin] = useState('')
  const [deleteError, setDeleteError] = useState('')
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [accountDeleted, setAccountDeleted] = useState(false)
  const [clearConfirm, setClearConfirm] = useState(false)
  const [clearText, setClearText] = useState('')
  const [clearPin, setClearPin] = useState('')
  const [clearError, setClearError] = useState('')
  const [clearBusy, setClearBusy] = useState(false)
  const [resetSheet, setResetSheet] = useState(false)
  const [recoveryBackupEnabled, setRecoveryBackupEnabled] = useState<boolean | null>(null)
  const [recoveryEmailAvailable, setRecoveryEmailAvailable] = useState<boolean | null>(null)
  const [recoveryStatusError, setRecoveryStatusError] = useState('')
  const [recoveryConsent, setRecoveryConsent] = useState(false)
  const [recoveryBusy, setRecoveryBusy] = useState(false)
  const [revokeRecoveryConfirm, setRevokeRecoveryConfirm] = useState(false)

  useEffect(() => setCountryDraft(country), [country])
  useEffect(() => setTimezoneDraft(timezone), [timezone])

  useEffect(() => {
    let active = true
    apiFetch<{ enabled: boolean; email_available: boolean }>('/auth/recovery-code/status')
      .then(status => {
        if (!active) return
        setRecoveryBackupEnabled(status.enabled)
        setRecoveryEmailAvailable(status.email_available)
      })
      .catch(() => {
        if (active) setRecoveryStatusError('Could not check the email recovery setting. Try refreshing this page.')
      })
    return () => { active = false }
  }, [])

  const saveProfile = async (changes: {
    country?: string
    locale?: string
    base_currency?: string
    timezone?: string
  }) => {
    try {
      const profile = await apiFetch<{
        country: string
        locale: string
        base_currency: string
        currency_minor_unit_digits: number
        timezone: string
      }>('/auth/me', { method: 'PATCH', body: changes })
      setPrefs({
        country: profile.country,
        locale: profile.locale,
        currency: profile.base_currency,
        currencyMinorUnitDigits: profile.currency_minor_unit_digits,
        timezone: profile.timezone,
      })
    } catch (failure) {
      if (changes.country !== undefined) setCountryDraft(country)
      if (changes.timezone !== undefined) setTimezoneDraft(timezone)
      showToast(apiErrorMessage(failure, 'Could not save your localization settings.'))
    }
  }

  const handleExport = async (format: 'csv' | 'json') => {
    try {
      const data = await apiFetch<ExportData>('/auth/me/export')
      let blob: Blob
      if (format === 'csv') {
        if (!dek) throw new Error('Unlock Pockiva with your PIN before exporting transactions.')
        const decryptName = async (name: string) => {
          try {
            return await decryptText(name, dek)
          } catch {
            throw new Error('Could not decrypt an account name. Check your recovery key and try again.')
          }
        }
        const accountNames = new Map(await Promise.all(data.accounts.map(async account => [
          account.id,
          account.name_enc ? await decryptName(account.name_enc) : account.kind,
        ] as const)))
        const rows = await Promise.all(data.ledger_entries.map(async entry => ({
          createdAt: entry.created_at,
          kind: entry.kind,
          from: entry.from_account_id ? accountNames.get(entry.from_account_id) ?? entry.from_account_id : '',
          to: entry.to_account_id ? accountNames.get(entry.to_account_id) ?? entry.to_account_id : '',
          amountMinor: entry.amount_cents,
        })))
        blob = new Blob(
          [transactionCsv(rows, data.user.base_currency, data.user.currency_minor_unit_digits)],
          { type: 'text/csv;charset=utf-8' },
        )
      } else {
        blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      }
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `pockiva-${format === 'csv' ? 'transactions' : 'records'}-${new Date().toISOString().slice(0, 10)}.${format}`
      a.click()
      URL.revokeObjectURL(url)
    } catch (failure) {
      showToast(failure instanceof Error ? failure.message : apiErrorMessage(failure, 'Could not export data.'))
    }
  }

  const handleDelete = async () => {
    if ((!accountDeleted && (deleteText !== 'DELETE' || deletePin.length !== 4)) || deleteBusy) return
    setDeleteError('')
    setDeleteBusy(true)
    let serverDeleted = accountDeleted
    try {
      if (!userId) throw new Error('Your account could not be identified. Sign in again before deleting it.')
      if (!accountDeleted) {
        const pinError = await verifyDevicePin(deletePin)
        if (pinError) {
          setDeletePin(pinError === 'That PIN is incorrect. Try again.' ? '' : deletePin)
          setDeleteError(pinError)
          return
        }

        await apiFetch<void>('/auth/me', { method: 'DELETE' })
        serverDeleted = true
        setAccountDeleted(true)
      }
      deleteJournal(userId)
      deletePlanner(userId)
      sessionStorage.removeItem(`pockiva-starter-pending:${userId}`)
      await clearLocalData()
      clearTokens()
      clearAuth()
      localStorage.removeItem('pockiva-store')
      window.location.replace('/welcome')
    } catch (failure) {
      if (serverDeleted) {
        setDeleteError('Your account was deleted, but this device could not finish removing local data. Retry cleanup; do not share this device until it succeeds.')
      } else {
        setDeleteError(failure instanceof Error ? failure.message : apiErrorMessage(failure, 'Could not confirm account deletion. Check your connection before trying again.'))
      }
    } finally {
      setDeleteBusy(false)
    }
  }

  const handleClearAllData = async () => {
    if (clearText !== 'CLEAR' || clearPin.length !== 4 || clearBusy) return
    setClearError('')
    setClearBusy(true)
    try {
      const pinError = await verifyDevicePin(clearPin)
      if (pinError) {
        setClearPin(pinError === 'That PIN is incorrect. Try again.' ? '' : clearPin)
        setClearError(pinError)
        return
      }

      await apiFetch('/auth/reset-account', { method: 'DELETE' })
      sessionStorage.removeItem(`pockiva-starter-pending:${userId ?? ''}`)
      await clearLocalUserData()
      setSummary({
        bankBalanceCents: 0,
        walletCents: 0,
        envelopesTotalCents: 0,
        savingsCents: 0,
        totalOwedCents: 0,
        netPositionCents: 0,
        monthlyPlanCents: 0,
        stillToFundCents: 0,
        monthlyIncomeCents: 0,
        monthlyExpensesCents: 0,
        safeToSpendCents: null,
        upcomingBillsCents: 0,
        billEnvelopeCoveredCents: 0,
        upcomingBillsCount: 0,
        currency,
      })
      setEnvelopes([])
      setLoans([])
      setIsNewUser(true)
      setClearConfirm(false)
      setClearText('')
      setClearPin('')
      showToast('Financial data cleared. Your account, subscription, preferences, and recovery remain.')
    } catch (failure) {
      setClearError(apiErrorMessage(failure, 'Could not confirm data clearing. Refresh to check before trying again.'))
    } finally {
      setClearBusy(false)
    }
  }

  const closeDeleteConfirm = () => {
    if (deleteBusy || accountDeleted) return
    setDeleteConfirm(false)
    setDeleteText('')
    setDeletePin('')
    setDeleteError('')
  }

  const closeClearConfirm = () => {
    if (clearBusy) return
    setClearConfirm(false)
    setClearText('')
    setClearPin('')
    setClearError('')
  }

  const handleSaveRecoveryBackup = async () => {
    if (!dek || !recoveryConsent || recoveryBusy) return
    setRecoveryBusy(true)
    setRecoveryStatusError('')
    try {
      const recoveryCode = await exportDekAsRecoveryCode(dek)
      await apiFetch('/auth/recovery-code/backup', {
        method: 'PUT',
        body: { recovery_code: recoveryCode, consent: true },
      })
      setRecoveryBackupEnabled(true)
      setRecoveryConsent(false)
      showToast('Email recovery backup saved.')
    } catch (failure) {
      setRecoveryStatusError(apiErrorMessage(failure, 'Could not save your recovery backup.'))
    } finally {
      setRecoveryBusy(false)
    }
  }

  const handleRevokeRecoveryBackup = async () => {
    if (recoveryBusy) return
    setRecoveryBusy(true)
    try {
      await apiFetch<void>('/auth/recovery-code/backup', { method: 'DELETE' })
      setRecoveryBackupEnabled(false)
      setRecoveryConsent(false)
      setRevokeRecoveryConfirm(false)
      showToast('Email recovery backup removed.')
    } catch (failure) {
      showToast(apiErrorMessage(failure, 'Could not remove your recovery backup.'))
    } finally {
      setRecoveryBusy(false)
    }
  }

  return (
    <div className="screen-page">
      <div className="screen-heading"><div><h1>Settings</h1><p>Make Pockiva feel right for you.</p></div></div>

      <Section title="Preferences">
        <Row label="Language">
          <select value={locale} onChange={e => void saveProfile({ locale: e.target.value })} style={selectStyle}>
            <option value="en">English</option>
            <option value="sw">Kiswahili</option>
          </select>
        </Row>
        <Row label="Base currency">
          <select value={currency} onChange={e => void saveProfile({ base_currency: e.target.value })} style={selectStyle}>
            {[...new Set([...currencyCodes, currency])].sort().map(code => <option key={code} value={code}>{code} — {currencyDisplayName(code)}</option>)}
          </select>
        </Row>
        <p style={{ fontSize: 12, color: 'var(--color-text-muted)', lineHeight: 1.5, margin: '0 0 8px' }}>
          Amounts use this currency’s ISO minor units. Pockiva does not convert balances; changing currency is blocked once financial records exist.
        </p>
        <Row label="Country code">
          <input
            value={countryDraft}
            onChange={event => setCountryDraft(event.target.value.toUpperCase())}
            onBlur={() => { if (countryDraft !== country) void saveProfile({ country: countryDraft }) }}
            maxLength={2}
            placeholder="e.g. KE"
            autoCapitalize="characters"
            aria-label="Country code, ISO 3166-1 alpha-2"
            style={{ ...selectStyle, width: 64, textTransform: 'uppercase' }}
          />
        </Row>
        <Row label="Time zone">
          <>
            <input
              list="pockiva-timezones"
              value={timezoneDraft}
              onChange={event => setTimezoneDraft(event.target.value)}
              onBlur={() => { if (timezoneDraft !== timezone) void saveProfile({ timezone: timezoneDraft }) }}
              aria-label="IANA time zone"
              style={{ ...selectStyle, width: 200 }}
            />
            <datalist id="pockiva-timezones">
              {timeZoneNames.map(zone => <option key={zone} value={zone} />)}
            </datalist>
          </>
        </Row>
        <Row label="Theme">
          <select value={theme} onChange={e => setPrefs({ theme: e.target.value as 'system' | 'light' | 'dark' })} style={selectStyle}>
            <option value="system">Follow system</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </Row>
        <Row label="Faith & Scripture content">
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
            <input type="checkbox" checked={faithContent} onChange={e => setPrefs({ faithContent: e.target.checked })}
              style={{ width: 20, height: 20, accentColor: 'var(--color-primary)' }} />
            <span style={{ fontSize: 14 }}>Include Scripture in encouragement</span>
          </label>
        </Row>
      </Section>

      <Section title="Data">
        <button onClick={() => void handleExport('csv')} style={btnStyle}>
          Download transactions (CSV)
        </button>
        <p style={{ fontSize: 12, color: 'var(--color-text-muted)', margin: '6px 0 12px', lineHeight: 1.5 }}>
          Spreadsheet-ready history saved on the server, including decrypted account names.
          Keep the downloaded file private; notes and pending offline entries are not included.
        </p>
        <button onClick={() => void handleExport('json')} style={{ ...btnStyle, background: 'none', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}>
          Download records (JSON)
        </button>
        <p style={{ fontSize: 12, color: 'var(--color-text-muted)', marginTop: 6 }}>
          JSON contains your profile, accounts and ledger entries; it is not a complete account backup.
          Export and deletion are always free, on every plan.
        </p>
      </Section>

      <Section title="Email recovery">
        <p style={{ fontSize: 13, lineHeight: 1.6, color: 'var(--color-text-muted)', marginTop: 0 }}>
          {recoveryBackupEnabled
            ? 'An encrypted copy of your recovery key is saved. When you request it, Pockiva decrypts it and sends it to your account email.'
            : 'Save an encrypted copy of your recovery key so you can request it by email if you lose your recovery code.'}
        </p>
        {recoveryEmailAvailable === false && (
          <p style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>
            Add and verify an email address before enabling email recovery.
          </p>
        )}
        {recoveryBackupEnabled !== true && (
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, margin: '12px 0', fontSize: 13, lineHeight: 1.5 }}>
            <input
              type="checkbox"
              checked={recoveryConsent}
              onChange={event => setRecoveryConsent(event.target.checked)}
              style={{ marginTop: 3, accentColor: 'var(--color-primary)' }}
            />
            <span>
              I understand Pockiva can decrypt this backup to email my recovery code, and that anyone with access to my email and code can read my encrypted names and notes.
            </span>
          </label>
        )}
        {recoveryStatusError && (
          <p role="alert" style={{ fontSize: 13, color: 'var(--color-danger)' }}>{recoveryStatusError}</p>
        )}
        {recoveryBackupEnabled !== true && (
          <button
            onClick={handleSaveRecoveryBackup}
            disabled={!dek || !recoveryConsent || recoveryBusy || recoveryEmailAvailable === false}
            style={{ ...btnStyle, opacity: !dek || !recoveryConsent || recoveryBusy || recoveryEmailAvailable === false ? 0.55 : 1 }}
          >
            {recoveryBusy ? 'Saving…' : 'Enable email recovery'}
          </button>
        )}
        {recoveryBackupEnabled && (
          <button
            onClick={() => setRevokeRecoveryConfirm(true)}
            disabled={recoveryBusy}
            style={{ ...btnStyle, marginTop: 8, background: 'none', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
          >
            Remove recovery backup
          </button>
        )}
      </Section>

      <Section title="Privacy promise">
        <div style={{ background: 'var(--color-info-soft)', borderRadius: 10, padding: 14, fontSize: 13, lineHeight: 1.6, color: 'var(--color-text)' }}>
          Pockiva does not read your M-Pesa, SMS or bank. Envelope names are encrypted on your device.
          Some transaction notes may currently be stored without device encryption, so avoid adding sensitive details.
          If you enable email recovery, Pockiva stores an encrypted key backup that it can decrypt to send to your verified email.
        </div>
      </Section>

      <Section title="Balance & Data Management">
        <button onClick={() => setResetSheet(true)} style={btnStyle}>
          Reset tracking period
        </button>
        <p style={{ fontSize: 12, color: 'var(--color-text-muted)', marginTop: 4, marginBottom: 8, lineHeight: 1.5 }}>
          Archive your current records and start a fresh tracking period. Your history is preserved.
        </p>
      </Section>

      <Section title="Danger zone">
        <button
          onClick={() => setClearConfirm(true)}
          style={{ ...btnStyle, background: 'transparent', border: '1px solid var(--color-danger)', color: 'var(--color-danger)' }}
        >
          Clear financial data
        </button>
        <p style={{ fontSize: 12, color: 'var(--color-text-muted)', margin: '6px 0 14px', lineHeight: 1.5 }}>
          Removes tracked money data. Keeps your account, sign-in details, subscription, preferences and recovery setup.
        </p>
        <button
          onClick={() => setDeleteConfirm(true)}
          style={{ ...btnStyle, background: 'var(--color-danger)', border: '1px solid var(--color-danger)', color: '#fff' }}
        >
          Delete account and all data
        </button>
      </Section>

      <ConfirmDialog
        open={clearConfirm}
        title="Clear financial data?"
        message="This removes your recorded balances, envelopes, transactions, upcoming bills, loans, goals and routine entries. Your account, sign-in, subscription, preferences and recovery setup remain. This cannot be undone."
        confirmLabel={clearBusy ? 'Clearing…' : 'Clear financial data'}
        danger
        confirmDisabled={clearText !== 'CLEAR' || clearPin.length !== 4 || clearBusy}
        onConfirm={handleClearAllData}
        onCancel={closeClearConfirm}
      >
        <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 12 }}>
          Type CLEAR to confirm
          <input
            data-dialog-autofocus
            autoComplete="off"
            value={clearText}
            onChange={event => setClearText(event.target.value)}
            style={{ ...selectStyle, display: 'block', boxSizing: 'border-box', width: '100%', marginTop: 6 }}
          />
        </label>
        <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 14 }}>
          Enter your 4-digit PIN
          <input
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            value={clearPin}
            onChange={event => setClearPin(event.target.value.replace(/\D/g, '').slice(0, 4))}
            style={{ ...selectStyle, display: 'block', boxSizing: 'border-box', width: '100%', marginTop: 6, letterSpacing: '.35em' }}
          />
        </label>
        {clearError && <p role="alert" style={{ color: 'var(--color-danger)', fontSize: 13, margin: '0 0 14px' }}>{clearError}</p>}
      </ConfirmDialog>

      <ConfirmDialog
        open={deleteConfirm}
        title="Delete account?"
        message="This deletes your account and its records, including this account’s journal on this device. Journals on other devices and older unassigned journal data are not removed. Handle older data in Journal before deleting. Downloads do not include Journal entries. This cannot be undone."
        confirmLabel={deleteBusy ? 'Deleting…' : accountDeleted ? 'Retry device cleanup' : 'Delete everything'}
        danger
        confirmDisabled={deleteBusy || (!accountDeleted && (deleteText !== 'DELETE' || deletePin.length !== 4))}
        onConfirm={handleDelete}
        onCancel={closeDeleteConfirm}
      >
        <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 12 }}>
          Type DELETE to confirm
          <input
            data-dialog-autofocus
            autoComplete="off"
            value={deleteText}
            onChange={event => setDeleteText(event.target.value)}
            style={{ ...selectStyle, display: 'block', boxSizing: 'border-box', width: '100%', marginTop: 6 }}
          />
        </label>
        <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 14 }}>
          Enter your 4-digit PIN
          <input
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            value={deletePin}
            onChange={event => setDeletePin(event.target.value.replace(/\D/g, '').slice(0, 4))}
            style={{ ...selectStyle, display: 'block', boxSizing: 'border-box', width: '100%', marginTop: 6, letterSpacing: '.35em' }}
          />
        </label>
        {deleteError && <p role="alert" style={{ color: 'var(--color-danger)', fontSize: 13, margin: '0 0 14px' }}>{deleteError}</p>}
      </ConfirmDialog>

      <ConfirmDialog
        open={revokeRecoveryConfirm}
        title="Remove email recovery?"
        message="This permanently removes Pockiva's encrypted recovery backup. You can enable it again from a device where your names are unlocked."
        confirmLabel={recoveryBusy ? 'Removing…' : 'Remove backup'}
        danger
        confirmDisabled={recoveryBusy}
        onConfirm={handleRevokeRecoveryBackup}
        onCancel={() => { if (!recoveryBusy) setRevokeRecoveryConfirm(false) }}
      />

      <ResetSheet
        open={resetSheet}
        onClose={() => setResetSheet(false)}
        bankBalance={summary?.bankBalanceCents ?? 0}
        envelopeCount={envelopes.length}
      />
    </div>
  )
}

function apiErrorMessage(error: unknown, fallback: string): string {
  if (!error || typeof error !== 'object' || !('detail' in error)) return fallback
  const detail = error.detail
  if (typeof detail === 'string') return detail
  if (detail && typeof detail === 'object' && 'message' in detail && typeof detail.message === 'string') {
    return detail.message
  }
  return fallback
}

async function verifyDevicePin(pin: string): Promise<string | null> {
  const wrapped = await getMeta<WrappedDek>('wrapped_dek')
  if (!wrapped) return 'This device cannot verify your PIN. Unlock Pockiva with your PIN and try again.'
  try {
    await unwrapDek(wrapped, pin)
    return null
  } catch {
    return 'That PIN is incorrect. Try again.'
  }
}

function ResetSheet({ open, onClose, bankBalance, envelopeCount }: {
  open: boolean
  onClose: () => void
  bankBalance: number
  envelopeCount: number
}) {
  const { setSummary, setEnvelopes } = useStore()
  const [step, setStep] = useState<'explain' | 'confirm'>('explain')
  const [busy, setBusy] = useState(false)

  const handleReset = async () => {
    setBusy(true)
    try {
      await apiFetch('/ledger/reset-period', { method: 'POST', body: {} })
      const s = await apiFetch<Parameters<typeof setSummary>[0]>('/summary')
      setSummary(s!)
      const envs = await apiFetch<Parameters<typeof setEnvelopes>[0]>('/envelopes')
      setEnvelopes(envs ?? [])
      showToast('Tracking period reset. Your history has been archived.')
      onClose()
    } catch {
      showToast('Could not reset. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const handleClose = () => { setStep('explain'); onClose() }

  return (
    <BottomSheet open={open} onClose={handleClose} title="Reset tracking period">
      {step === 'explain' ? (
        <>
          <p style={{ fontSize: 14, lineHeight: 1.65, color: 'var(--color-text)', marginBottom: 14 }}>
            This will archive your current records and start a fresh period.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 18 }}>
            {[
              { label: 'What is preserved', value: 'All transaction history, archived for your records' },
              { label: 'What is reset', value: `Wallet balance (${formatMoney(bankBalance)}), all ${envelopeCount} envelope balances → zeroed` },
              { label: 'Your envelopes', value: 'Kept — only their balances are cleared, not deleted' },
            ].map(row => (
              <div key={row.label} style={{ padding: '10px 14px', borderRadius: 10, background: 'var(--color-bg)', fontSize: 13 }}>
                <div style={{ fontWeight: 700, color: 'var(--color-text-muted)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 3 }}>{row.label}</div>
                <div style={{ color: 'var(--color-text)', lineHeight: 1.5 }}>{row.value}</div>
              </div>
            ))}
          </div>
          <p style={{ fontSize: 12, color: 'var(--color-text-muted)', marginBottom: 16, lineHeight: 1.5 }}>
            This is different from deleting your account. Your data stays — it is just archived so you can start fresh.
          </p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn--ghost" style={{ flex: 1 }} onClick={handleClose}>Cancel</button>
            <button
              className="btn"
              style={{ flex: 1, background: 'var(--color-warning, #B45309)', color: '#fff', border: 'none', borderRadius: 12, fontWeight: 700, cursor: 'pointer', minHeight: 48 }}
              onClick={() => setStep('confirm')}
            >
              Continue
            </button>
          </div>
        </>
      ) : (
        <>
          <p style={{ fontSize: 15, fontWeight: 700, color: 'var(--color-text)', marginBottom: 8 }}>
            Are you sure you want to reset?
          </p>
          <p style={{ fontSize: 13, color: 'var(--color-text-muted)', lineHeight: 1.6, marginBottom: 20 }}>
            Your wallet and all envelope balances will be zeroed. This period's transactions will be archived. This cannot be undone.
          </p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn--ghost" style={{ flex: 1 }} onClick={() => setStep('explain')}>Back</button>
            <button
              className="btn"
              style={{ flex: 1, background: 'var(--color-danger)', color: '#fff', border: 'none', borderRadius: 12, fontWeight: 700, cursor: busy ? 'not-allowed' : 'pointer', minHeight: 48, opacity: busy ? 0.6 : 1 }}
              onClick={handleReset}
              disabled={busy}
            >
              {busy ? 'Resetting…' : 'Yes, reset now'}
            </button>
          </div>
        </>
      )}
    </BottomSheet>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 'var(--space-6)' }}>
      <h2 style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: .6, marginBottom: 12 }}>{title}</h2>
      <div style={{ background: 'var(--color-surface)', borderRadius: 'var(--radius-card)', padding: '4px 16px', boxShadow: 'var(--shadow-card)' }}>
        {children}
      </div>
    </div>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 0', borderBottom: '1px solid var(--color-border)' }}>
      <span style={{ fontSize: 15, fontWeight: 500 }}>{label}</span>
      {children}
    </div>
  )
}

const selectStyle: React.CSSProperties = {
  padding: '6px 10px', borderRadius: 8, border: '1px solid var(--color-border)',
  fontSize: 14, fontFamily: 'inherit', background: 'var(--color-bg)', color: 'var(--color-text)',
}

const btnStyle: React.CSSProperties = {
  width: '100%', padding: '12px', borderRadius: 10, border: 'none',
  background: 'var(--color-bg)', color: 'var(--color-text)',
  fontSize: 15, fontWeight: 600, cursor: 'pointer', textAlign: 'left',
  margin: '8px 0',
}
