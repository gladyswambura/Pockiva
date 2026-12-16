import { useEffect, useState } from 'react'
import { BottomSheet } from '@/components/BottomSheet'
import { showToast } from '@/components/Toast'
import { envelopeGroupDefaults } from '@/components/EnvelopeIdentityPicker'
import { apiFetch, getToken, newKey, refreshAccessToken } from '@/lib/api'
import { decryptText, encryptText } from '@/lib/crypto'
import { formatMoney, minorUnitsToInput } from '@/lib/money'
import { mapSummary, type SummaryApi } from '@/lib/summary'
import {
  normalizedEnvelopeName, parseTemplateAmount, PRESETS, STARTER_ITEMS, starterAmounts,
  type Preset, type StarterId,
} from '@/lib/starterTemplate'
import { useStore } from '@/store'

interface ExistingEnvelope {
  id: string
  nameEnc: string
  name: string
}

interface TemplateRow {
  id: string
  preset: StarterId | null
  name: string
  group: string
  icon: string
  selected: boolean
  amount: string
}

interface TemplateItem {
  preset: StarterId | null
  existing_id?: string
  expected_name_enc?: string
  name_enc?: string
  group_code: string
  color: string
  icon: string
  amount_cents: number
}

interface PendingTemplate {
  key: string
  body: { assign_funds: boolean; items: TemplateItem[] }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isPendingTemplate(value: unknown): value is PendingTemplate {
  if (!isRecord(value) || typeof value.key !== 'string' || !value.key || !isRecord(value.body)
    || typeof value.body.assign_funds !== 'boolean' || !Array.isArray(value.body.items)
    || value.body.items.length < 1 || value.body.items.length > 30) return false
  return value.body.items.every((item: unknown) => isRecord(item)
    && (item.preset === null || STARTER_ITEMS.some(preset => preset.id === item.preset))
    && typeof item.group_code === 'string' && typeof item.color === 'string'
    && typeof item.icon === 'string' && typeof item.amount_cents === 'number'
    && Number.isSafeInteger(item.amount_cents) && item.amount_cents >= 0
    && ((typeof item.existing_id === 'string' && typeof item.expected_name_enc === 'string')
      || typeof item.name_enc === 'string'))
}

function errorMessage(failure: unknown, fallback: string): string {
  if (failure instanceof Error) return failure.message
  if (isRecord(failure)) {
    if (typeof failure.detail === 'string') return failure.detail
    if (isRecord(failure.detail) && typeof failure.detail.message === 'string') return failure.detail.message
  }
  return fallback
}

function amountInput(amount: number, currency: string): string {
  return amount === 0 ? '0' : minorUnitsToInput(amount, currency)
}

function snapshotKey(items: ExistingEnvelope[]): string {
  return JSON.stringify(items.map(item => [item.id, item.nameEnc]).sort((a, b) => a[0].localeCompare(b[0])))
}

export function StarterTemplateSheet({ open, onClose, onDone }: {
  open: boolean
  onClose: () => void
  onDone: () => Promise<void>
}) {
  const { dek, userId, currency, currencyMinorUnitDigits: digits, setSummary } = useStore()
  const [preset, setPreset] = useState<Preset>('balanced')
  const [wallet, setWallet] = useState<number | null>(null)
  const [planning, setPlanning] = useState('')
  const [existing, setExisting] = useState<ExistingEnvelope[]>([])
  const [rows, setRows] = useState<TemplateRow[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<PendingTemplate | null>(null)
  const storageKey = `pockiva-starter-pending:${userId ?? ''}`

  const loadSnapshot = async () => {
    if (!dek) throw new Error('Unlock Pockiva with your PIN before using the template.')
    const [summary, raw] = await Promise.all([
      apiFetch<SummaryApi>('/summary'),
      apiFetch<{ id: string; name_enc: string | null }[]>('/envelopes'),
    ])
    const names = await Promise.all(raw.map(async item => {
      if (!item.name_enc) throw new Error('An existing envelope has no readable name. Review it before using the template.')
      try {
        return { id: item.id, nameEnc: item.name_enc, name: await decryptText(item.name_enc, dek) }
      } catch {
        throw new Error('An envelope name could not be decrypted. Unlock with the correct recovery key first.')
      }
    }))
    return { summary, names }
  }

  useEffect(() => {
    if (!open) return
    let active = true
    setError('')
    setLoading(true)
    setPreset('balanced')
    setPlanning('')
    setRows([])
    setWallet(null)
    setPending(null)
    try {
      if (!userId) throw new Error('Sign in before using the template.')
      const saved = sessionStorage.getItem(storageKey)
      if (saved) {
        const request: unknown = JSON.parse(saved)
        if (!isPendingTemplate(request)) throw new Error('The previous template request is invalid. Contact support before continuing.')
        setPending(request)
      }
    } catch (failure) {
      setError(errorMessage(failure, 'Could not read the previous template request. Check browser storage before continuing.'))
      setLoading(false)
      return
    }
    void loadSnapshot().then(({ summary, names }) => {
      if (!active) return
      setWallet(summary.wallet_cents)
      setSummary(mapSummary(summary))
      setExisting(names)
      const amounts = starterAmounts(Math.max(0, summary.wallet_cents), digits, 'balanced')
      setRows(STARTER_ITEMS.map((item, index) => ({
        ...item, preset: item.id, selected: true, amount: amountInput(amounts[index], currency),
      })))
    }).catch((failure: unknown) => {
      if (active) setError(errorMessage(failure, 'Could not load your balance. Check your connection and try again.'))
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [open, dek, userId, currency, digits])

  const resetAmounts = (nextPreset: Preset, amount: number) => {
    const amounts = starterAmounts(amount, digits, nextPreset)
    setRows(current => current.map(row => {
      const index = STARTER_ITEMS.findIndex(item => item.id === row.preset)
      return index < 0 ? row : { ...row, amount: amountInput(amounts[index], currency) }
    }))
  }

  const updateRow = (id: string, changes: Partial<TemplateRow>) =>
    setRows(current => current.map(row => row.id === id ? { ...row, ...changes } : row))

  const matches = (name: string) =>
    existing.filter(item => normalizedEnvelopeName(item.name) === normalizedEnvelopeName(name))

  const selected = rows.filter(row => row.selected)
  const amounts = selected.map(row => parseTemplateAmount(row.amount, digits))
  const sum = amounts.every(amount => amount !== null)
    ? amounts.reduce<number>((total, amount) => total + (amount ?? 0), 0)
    : null
  const names = selected.map(row => normalizedEnvelopeName(row.name))
  const duplicateNames = names.some((name, index) => name && names.indexOf(name) !== index)
  const ambiguous = selected.some(row => row.name.trim() && matches(row.name).length > 1)
  const planningInvalid = wallet !== null && wallet <= 0
    && planning.trim() !== '' && parseTemplateAmount(planning, digits) === null
  const overBudget = wallet !== null && wallet > 0 && sum !== null && sum > wallet
  const invalid = selected.length === 0 || names.some(name => !name) || duplicateNames || ambiguous
    || sum === null || !Number.isSafeInteger(sum) || planningInvalid

  const finish = async (request: PendingTemplate) => {
    setBusy(true)
    setError('')
    try {
      const send = () => fetch('/api/v1/envelopes/apply-starter-template', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${getToken() ?? ''}`,
          'Idempotency-Key': request.key,
        },
        body: JSON.stringify(request.body),
      })
      let response = await send()
      if (response.status === 401 && await refreshAccessToken()) response = await send()
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null)
        const detail = body && typeof body === 'object' && 'detail' in body ? body.detail : null
        const message = typeof detail === 'string' ? detail
          : detail && typeof detail === 'object' && 'message' in detail && typeof detail.message === 'string'
            ? detail.message : 'Could not apply the Starter template.'
        const planLimit = isRecord(detail) && detail.code === 'PLAN_LIMIT_REACHED'
        if (response.status === 400 || response.status === 409 || response.status === 422 || planLimit) {
          sessionStorage.removeItem(storageKey)
          setPending(null)
          setError(message + ' Refresh the preview before trying again.')
        } else {
          setError(response.status === 401
            ? 'Sign in again, then retry the previous request safely.'
            : `${message} The result could not be confirmed; retry the same request safely.`)
        }
        return
      }
      sessionStorage.removeItem(storageKey)
      setPending(null)
      try {
        await onDone()
        setSummary(mapSummary(await apiFetch<SummaryApi>('/summary')))
        showToast(request.body.assign_funds ? 'Template applied and funds assigned.' : 'Draft envelopes created without assigning funds.')
      } catch {
        showToast('Template applied, but the display could not refresh. Refresh the page.')
      }
      onClose()
    } catch {
      setError('The result could not be confirmed. Reconnect and retry the same request safely.')
    } finally {
      setBusy(false)
    }
  }

  const apply = async () => {
    if (!dek || wallet === null || invalid || pending || busy) return
    setBusy(true)
    setError('')
    try {
      const latest = await loadSnapshot()
      if (latest.summary.wallet_cents !== wallet || snapshotKey(latest.names) !== snapshotKey(existing)) {
        setWallet(latest.summary.wallet_cents)
        setSummary(mapSummary(latest.summary))
        setExisting(latest.names)
        setError('Your balance or envelopes changed. Review the updated preview before applying.')
        return
      }
      const items: TemplateItem[] = await Promise.all(selected.map(async (row, index) => {
        const match = matches(row.name)[0]
        const defaults = envelopeGroupDefaults(row.group)
        return {
          preset: row.preset,
          ...(match
            ? { existing_id: match.id, expected_name_enc: match.nameEnc }
            : { name_enc: await encryptText(row.name.trim(), dek) }),
          group_code: row.group,
          color: defaults.color,
          icon: row.icon,
          amount_cents: amounts[index] ?? 0,
        }
      }))
      const request: PendingTemplate = { key: newKey(), body: { assign_funds: wallet > 0 && !overBudget, items } }
      sessionStorage.setItem(storageKey, JSON.stringify(request))
      setPending(request)
      await finish(request)
    } catch (failure) {
      setError(errorMessage(failure, 'Could not prepare the template. Check your connection and browser storage, then try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet open={open} onClose={() => { if (!busy) onClose() }} title="Starter template">
      {loading ? <p>Loading your available balance...</p> : pending ? (
        <div>
          <p>A previous request may have completed. Retry it safely before making another change.</p>
          {error && <p role="alert" className="template-error">{error}</p>}
          <button className="btn btn--primary" disabled={busy} onClick={() => void finish(pending)}>
            {busy ? 'Checking...' : 'Retry previous request'}
          </button>
        </div>
      ) : wallet === null ? (
        <p role="alert" className="template-error">{error || 'Could not load the template.'}</p>
      ) : (
        <div className="starter-template">
          <p><strong>Ready to assign: {formatMoney(wallet, currency)}</strong></p>
          {wallet <= 0 && (
            <label className="starter-planning">
              Planning income ({currency}, optional)
              <input className="field__input" inputMode="decimal" value={planning} placeholder="0"
                onChange={event => {
                  const value = event.target.value
                  setPlanning(value)
                  const parsed = value === '' ? 0 : parseTemplateAmount(value, digits)
                  if (parsed !== null) resetAmounts(preset, parsed)
                }} />
              <span>There is no fixed template amount. Enter an estimate to preview monthly targets, or leave it empty for zero-target envelopes. No money is assigned.</span>
            </label>
          )}
          <label className="starter-planning">
            Budget style
            <select className="field__input" value={preset} onChange={event => {
              const next = event.target.value as Preset
              setPreset(next)
              const amount = wallet > 0 ? wallet : parseTemplateAmount(planning || '0', digits)
              if (amount !== null) resetAmounts(next, amount)
            }}>
              {Object.entries(PRESETS).map(([key, value]) => (
                <option key={key} value={key}>{value.label} ({value.shares.join('/')})</option>
              ))}
            </select>
            <span>Essentials / lifestyle / savings and debt. Changing the style recalculates suggestions.</span>
          </label>
          <p className="starter-note">Edit amounts or uncheck anything you do not need. Matching names use your existing envelopes; existing monthly targets stay unchanged.</p>
          <div className="starter-rows">
            {rows.map(row => {
              const matched = row.name.trim() ? matches(row.name) : []
              return (
                <div className="starter-row" key={row.id}>
                  <label className="starter-row__check">
                    <input type="checkbox" checked={row.selected}
                      onChange={event => updateRow(row.id, { selected: event.target.checked })}
                      aria-label={`Include ${row.name || 'custom envelope'}`} />
                    {row.preset
                      ? <strong>{row.name}</strong>
                      : <input className="field__input" value={row.name} placeholder="Envelope name"
                          aria-label="Custom envelope name" onChange={event => updateRow(row.id, { name: event.target.value })} />}
                  </label>
                  <input className="field__input starter-row__amount" inputMode="decimal" value={row.amount}
                    disabled={!row.selected} aria-label={`${row.name || 'Custom envelope'} amount in ${currency}`}
                    onChange={event => updateRow(row.id, { amount: event.target.value })} />
                  <span className="starter-row__hint">{matched.length > 1 ? 'Multiple matches: rename duplicates first'
                    : matched.length === 1 ? 'Existing envelope; target unchanged' : 'New envelope'}</span>
                </div>
              )
            })}
          </div>
          <button type="button" className="btn btn--ghost" disabled={rows.length >= 30}
            onClick={() => setRows(current => [...current, {
              id: newKey(), preset: null, name: '', group: 'other', icon: 'wallet', selected: true, amount: '0',
            }])}>+ Add an envelope</button>
          <div className="starter-total">
            <strong>{wallet > 0 ? 'To assign' : 'Draft targets'}: {sum !== null && Number.isSafeInteger(sum) ? formatMoney(sum, currency) : 'Check amounts'}</strong>
            {wallet > 0 && sum !== null && !overBudget && <span>Remaining: {formatMoney(wallet - sum, currency)}</span>}
          </div>
          {duplicateNames && <p role="alert" className="template-error">Each selected envelope needs a different name.</p>}
          {ambiguous && <p role="alert" className="template-error">Some existing names match more than one envelope. Rename duplicates first.</p>}
          {planningInvalid && <p role="alert" className="template-error">Enter a valid planning amount for this currency.</p>}
          {sum === null && <p role="alert" className="template-error">Enter valid non-negative amounts using this currency's decimal places.</p>}
          {overBudget && <p role="alert" className="template-error">The total exceeds Ready to Assign. Envelopes will be created with these targets but no funds will be assigned.</p>}
          {error && <p role="alert" className="template-error">{error}</p>}
          <p className="starter-note">This updates your Pockiva plan only; it does not transfer money between financial institutions.</p>
          <button className="btn btn--primary btn--block" disabled={busy || invalid}
            onClick={() => void apply()}>
            {busy ? 'Applying...' : overBudget ? 'Apply anyway — targets only, no funds assigned' : wallet > 0 ? 'Apply & assign funds' : 'Create draft envelopes'}
          </button>
          <button type="button" className="btn btn--ghost btn--block" disabled={busy} onClick={onClose}>
            Continue without template
          </button>
        </div>
      )}
    </BottomSheet>
  )
}
