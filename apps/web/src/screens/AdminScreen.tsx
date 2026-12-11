import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Activity, ArrowDownToLine, ArrowUpRight, BadgeDollarSign, BarChart3, Check,
  ChevronDown, ChevronLeft, ChevronRight, CircleAlert, ClipboardList, CreditCard,
  LogOut, Mail, Menu, Search, ShieldCheck, ShieldUser, Users, X,
} from 'lucide-react'
import './AdminScreen.css'

type AdminSection = 'overview' | 'users' | 'billing' | 'audit' | 'team'
type AdminRole = 'super_admin' | 'support_admin' | 'finance_admin' | 'compliance_admin'
type AdminStatus = 'invited' | 'active' | 'revoked'

interface AdminProfile {
  id: string
  email: string
  display_name: string | null
  role: AdminRole
  role_label: string
  capabilities: AdminSection[]
}

interface Metrics {
  total_users: number
  new_this_week: number
  active_paying: number
  trialing: number
  churned_30d: number
  mrr_cents: number
}

interface AuditItem {
  id: string | number
  actor_type: string
  actor_id: string | null
  action: string
  object_type: string | null
  object_id: string | null
  note: string | null
  at: string
}

interface UserRow {
  id: string
  display_name: string | null
  email: string | null
  phone_e164: string | null
  plan_tier: string
  status: string
  created_at: string
  suspended_at: string | null
  envelope_count: number
  device_count: number
  entry_count: number
}

interface AdminMember {
  id: string
  email: string
  role: AdminRole
  status: AdminStatus
  created_at: string
}

const ACCESS_KEY = 'pockiva_admin_access_token'
const REFRESH_KEY = 'pockiva_admin_refresh_token'
const PAGE_SIZE = 25

const ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: 'Super admin',
  support_admin: 'Support',
  finance_admin: 'Finance',
  compliance_admin: 'Compliance',
}

const ROLE_DESCRIPTIONS: Record<Exclude<AdminRole, 'super_admin'>, string> = {
  support_admin: 'User summaries, account suspension and audit history',
  finance_admin: 'Aggregate subscription metrics and complimentary-month grants',
  compliance_admin: 'Aggregate metrics and read-only audit history',
}

const SECTIONS: {
  id: AdminSection
  label: string
  description: string
  icon: typeof BarChart3
}[] = [
  { id: 'overview', label: 'Overview', description: 'Platform snapshot', icon: BarChart3 },
  { id: 'users', label: 'Users', description: 'Accounts and support actions', icon: Users },
  { id: 'billing', label: 'Billing', description: 'Subscription operations', icon: CreditCard },
  { id: 'audit', label: 'Audit log', description: 'Recorded admin activity', icon: ClipboardList },
  { id: 'team', label: 'Admin team', description: 'Invites and role access', icon: ShieldCheck },
]

class AdminApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
    this.name = 'AdminApiError'
  }
}

function getErrorMessage(body: unknown, fallback: string): string {
  if (!body || typeof body !== 'object') return fallback
  const record = body as Record<string, unknown>
  const detail = record.detail
  if (typeof detail === 'string') return detail
  if (detail && typeof detail === 'object') {
    const message = (detail as Record<string, unknown>).message
    if (typeof message === 'string') return message
  }
  const error = record.error
  if (error && typeof error === 'object') {
    const message = (error as Record<string, unknown>).message
    if (typeof message === 'string') return message
  }
  return fallback
}

function setAdminTokens(access: string, refresh: string) {
  localStorage.setItem(ACCESS_KEY, access)
  localStorage.setItem(REFRESH_KEY, refresh)
}

function clearAdminTokens() {
  localStorage.removeItem(ACCESS_KEY)
  localStorage.removeItem(REFRESH_KEY)
}

let refreshInFlight: Promise<boolean> | null = null

async function refreshAdminTokens(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight
  const refreshToken = localStorage.getItem(REFRESH_KEY)
  if (!refreshToken) return false
  refreshInFlight = (async () => {
    try {
      const response = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      })
      if (!response.ok) return false
      const tokens = await response.json() as { access_token: string; refresh_token: string }
      setAdminTokens(tokens.access_token, tokens.refresh_token)
      return true
    } finally {
      refreshInFlight = null
    }
  })()
  return refreshInFlight
}

async function adminFetch<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const send = () => {
    const token = localStorage.getItem(ACCESS_KEY)
    return fetch(`/admin/v1${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  }

  let response = await send()
  if (response.status === 401 && await refreshAdminTokens()) response = await send()
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    throw new AdminApiError(getErrorMessage(payload, `Request failed (HTTP ${response.status}).`), response.status)
  }
  return response.json() as Promise<T>
}

function kes(cents: number | null | undefined): string {
  if (cents == null) return '—'
  return `KES ${(cents / 100).toLocaleString('en-KE', { maximumFractionDigits: 0 })}`
}

function dateTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('en-KE', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

function initials(value: string): string {
  return value.trim().split(/\s+/).slice(0, 2).map(part => part[0] ?? '').join('').toUpperCase() || 'A'
}

function StateBadge({ value }: { value: string }) {
  const style = value === 'active' ? 'success' : value === 'invited' || value === 'trial' ? 'warning' : 'neutral'
  return <span className={`ad-badge ad-badge--${style}`}>{value.replace(/_/g, ' ')}</span>
}

function MetricCard({
  label, value, note, icon: Icon, tone,
}: {
  label: string
  value: string
  note: string
  icon: typeof Users
  tone: 'navy' | 'gold' | 'green' | 'blue'
}) {
  return (
    <article className="ad-metric-card">
      <div className={`ad-metric-icon ad-metric-icon--${tone}`}><Icon size={18} strokeWidth={2} /></div>
      <span className="ad-metric-label">{label}</span>
      <strong className="ad-metric-value">{value}</strong>
      <span className="ad-metric-note">{note}</span>
    </article>
  )
}

function OverviewPanel({
  metrics, audit, loading, canReadAudit, onRefresh,
}: {
  metrics: Metrics | null
  audit: AuditItem[]
  loading: boolean
  canReadAudit: boolean
  onRefresh: () => void
}) {
  const cards = [
    { label: 'Total customers', value: metrics?.total_users.toLocaleString() ?? '—', note: 'All active accounts', icon: Users, tone: 'navy' as const },
    { label: 'New this week', value: metrics?.new_this_week.toLocaleString() ?? '—', note: 'Last 7 days', icon: ArrowUpRight, tone: 'blue' as const },
    { label: 'Paid subscribers', value: metrics?.active_paying.toLocaleString() ?? '—', note: 'Current subscriptions', icon: CreditCard, tone: 'green' as const },
    { label: 'Trialing', value: metrics?.trialing.toLocaleString() ?? '—', note: 'Active trials', icon: Activity, tone: 'gold' as const },
    { label: 'Monthly revenue', value: kes(metrics?.mrr_cents), note: 'From recorded payments', icon: BadgeDollarSign, tone: 'navy' as const },
    { label: 'Churned', value: metrics?.churned_30d.toLocaleString() ?? '—', note: 'Last 30 days', icon: ArrowDownToLine, tone: 'blue' as const },
  ]

  return (
    <div className="ad-page-stack">
      <section className="ad-metric-grid" aria-label="Platform metrics">
        {cards.map(card => (
          <MetricCard key={card.label} {...card} />
        ))}
      </section>

      <section className="ad-panel ad-snapshot">
        <div className="ad-panel-heading">
          <div>
            <p className="ad-eyebrow">PLATFORM SNAPSHOT</p>
            <h2>At a glance</h2>
          </div>
          <button className="ad-button ad-button--quiet" onClick={onRefresh} disabled={loading}>
            <Activity size={16} /> {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
        <div className="ad-snapshot-grid">
          <div className="ad-snapshot-item">
            <span className="ad-snapshot-dot ad-snapshot-dot--green" />
            <div><strong>Customer data</strong><span>Envelope names are encrypted; transaction notes may not be</span></div>
          </div>
          <div className="ad-snapshot-item">
            <span className="ad-snapshot-dot ad-snapshot-dot--gold" />
            <div><strong>Admin access</strong><span>Invite-only accounts with role-based permissions</span></div>
          </div>
          <div className="ad-snapshot-item">
            <span className="ad-snapshot-dot ad-snapshot-dot--blue" />
            <div><strong>Last 30 days</strong><span>{metrics?.churned_30d ?? '—'} cancellations recorded</span></div>
          </div>
        </div>
      </section>

      {canReadAudit && (
        <section className="ad-panel">
          <div className="ad-panel-heading">
            <div>
              <p className="ad-eyebrow">ACCOUNTABILITY</p>
              <h2>Recent admin activity</h2>
            </div>
            <span className="ad-inline-count">{audit.length} events</span>
          </div>
          <AuditTable items={audit.slice(0, 6)} />
        </section>
      )}
    </div>
  )
}

function AuditTable({ items }: { items: AuditItem[] }) {
  if (items.length === 0) {
    return (
      <div className="ad-empty-state">
        <ClipboardList size={22} />
        <span>No admin actions recorded yet.</span>
      </div>
    )
  }
  return (
    <div className="ad-table-wrap">
      <table className="ad-table">
        <thead><tr><th>Activity</th><th>Administrator</th><th>Target</th><th>Time</th></tr></thead>
        <tbody>
          {items.map(item => (
            <tr key={item.id}>
              <td>
                <span className="ad-activity-name">{item.action.replace(/_/g, ' ')}</span>
                {item.note && <small className="ad-audit-note">{item.note}</small>}
              </td>
              <td>{item.actor_id ? `${item.actor_id.slice(0, 8)}…` : 'System'}</td>
              <td>{item.object_type ? `${item.object_type}${item.object_id ? ` · ${item.object_id.slice(0, 8)}…` : ''}` : '—'}</td>
              <td className="ad-nowrap">{dateTime(item.at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function UsersPanel() {
  const [users, setUsers] = useState<UserRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [actionBusy, setActionBusy] = useState(false)
  const [reasonModal, setReasonModal] = useState<{ user: UserRow; action: 'suspend' | 'reactivate' } | null>(null)
  const [reason, setReason] = useState('')
  const [selected, setSelected] = useState<UserRow | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(0)
      setQuery(search.trim())
    }, 250)
    return () => window.clearTimeout(timer)
  }, [search])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(page * PAGE_SIZE) })
      if (query) params.set('q', query)
      const data = await adminFetch<{ items: UserRow[]; total: number }>(`/users?${params}`)
      setUsers(data.items)
      setTotal(data.total)
      if (selected) setSelected(data.items.find(user => user.id === selected.id) ?? null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load users.')
    } finally {
      setLoading(false)
    }
  }, [page, query, selected])

  useEffect(() => { void load() }, [load])

  const performAction = async () => {
    if (!reasonModal || !reason.trim()) return
    setActionBusy(true)
    setError('')
    try {
      await adminFetch(`/users/${reasonModal.user.id}/${reasonModal.action}`, 'POST', { reason: reason.trim() })
      setReasonModal(null)
      setReason('')
      setSelected(null)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update this account.')
    } finally {
      setActionBusy(false)
    }
  }

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <div className="ad-page-stack">
      {error && <div className="ad-alert ad-alert--error"><CircleAlert size={18} />{error}</div>}
      <section className="ad-panel">
        <div className="ad-panel-heading ad-users-heading">
          <div>
            <p className="ad-eyebrow">CUSTOMER CARE</p>
            <h2>{selected ? 'Customer details' : 'Customer accounts'}</h2>
            <p className="ad-panel-subtitle">Sensitive envelope names, notes and balances are never shown.</p>
          </div>
          {selected
            ? <button className="ad-button ad-button--quiet" onClick={() => setSelected(null)}><ChevronLeft size={16} /> All customers</button>
            : <span className="ad-inline-count">{total.toLocaleString()} accounts</span>
          }
        </div>

        {selected ? (
          <div className="ad-user-detail">
            <div className="ad-profile-header">
              <div className="ad-profile-avatar">{initials(selected.display_name || selected.email || selected.id)}</div>
              <div className="ad-profile-name">
                <h3>{selected.display_name || 'Customer'}</h3>
                <span>{selected.email || selected.phone_e164 || selected.id}</span>
              </div>
              <StateBadge value={selected.status} />
            </div>
            <dl className="ad-detail-grid">
              <div><dt>Plan</dt><dd>{selected.plan_tier}</dd></div>
              <div><dt>Joined</dt><dd>{dateTime(selected.created_at)}</dd></div>
              <div><dt>Envelopes</dt><dd>{selected.envelope_count}</dd></div>
              <div><dt>Devices</dt><dd>{selected.device_count}</dd></div>
              <div><dt>Ledger entries</dt><dd>{selected.entry_count}</dd></div>
              <div><dt>Account ID</dt><dd className="ad-mono">{selected.id}</dd></div>
            </dl>
            <div className="ad-user-actions">
              {selected.status !== 'suspended'
                ? <button className="ad-button ad-button--danger" onClick={() => { setReason(''); setReasonModal({ user: selected, action: 'suspend' }) }}>Suspend account</button>
                : <button className="ad-button ad-button--success" onClick={() => { setReason(''); setReasonModal({ user: selected, action: 'reactivate' }) }}>Reactivate account</button>
              }
            </div>
          </div>
        ) : (
          <>
            <label className="ad-search-field">
              <Search size={17} />
              <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search name, email, phone or user ID" />
              {search && <button aria-label="Clear search" onClick={() => setSearch('')}><X size={15} /></button>}
            </label>
            {loading
              ? <div className="ad-loading"><span className="ad-spinner" /> Loading customer accounts…</div>
              : (
                <>
                  <div className="ad-table-wrap">
                    <table className="ad-table">
                      <thead><tr><th>Customer</th><th>Plan</th><th>Status</th><th>Joined</th><th>Envelopes</th><th>Devices</th><th /></tr></thead>
                      <tbody>
                        {users.map(user => (
                          <tr key={user.id}>
                            <td>
                              <button className="ad-customer-link" onClick={() => setSelected(user)}>
                                <span className="ad-customer-avatar">{initials(user.display_name || user.email || user.id)}</span>
                                <span><strong>{user.display_name || 'Customer'}</strong><small>{user.email || user.phone_e164 || 'No contact on file'}</small></span>
                              </button>
                            </td>
                            <td><span className="ad-plan-tag">{user.plan_tier}</span></td>
                            <td><StateBadge value={user.status} /></td>
                            <td className="ad-nowrap">{new Date(user.created_at).toLocaleDateString('en-KE')}</td>
                            <td>{user.envelope_count}</td>
                            <td>{user.device_count}</td>
                            <td><button className="ad-button ad-button--quiet ad-small-button" onClick={() => setSelected(user)}>View</button></td>
                          </tr>
                        ))}
                        {users.length === 0 && <tr><td colSpan={7}><div className="ad-empty-state"><Search size={20} />No matching customers.</div></td></tr>}
                      </tbody>
                    </table>
                  </div>
                  <div className="ad-pagination">
                    <span>Showing {total === 0 ? 0 : page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of {total}</span>
                    <div>
                      <button aria-label="Previous page" disabled={page === 0} onClick={() => setPage(current => current - 1)}><ChevronLeft size={17} /></button>
                      <span>{page + 1} / {pageCount}</span>
                      <button aria-label="Next page" disabled={page + 1 >= pageCount} onClick={() => setPage(current => current + 1)}><ChevronRight size={17} /></button>
                    </div>
                  </div>
                </>
              )
            }
          </>
        )}
      </section>

      {reasonModal && (
        <div className="ad-modal-backdrop" onMouseDown={event => event.target === event.currentTarget && setReasonModal(null)}>
          <form className="ad-modal" onSubmit={event => { event.preventDefault(); void performAction() }}>
            <div className="ad-modal-icon"><ShieldUser size={22} /></div>
            <h2>{reasonModal.action === 'suspend' ? 'Suspend customer?' : 'Restore customer access?'}</h2>
            <p>This action is recorded in the permanent admin audit log.</p>
            <label className="ad-field-label" htmlFor="admin-action-reason">Reason</label>
            <textarea id="admin-action-reason" value={reason} onChange={event => setReason(event.target.value)} required minLength={3} maxLength={500} placeholder="Explain why this action is needed" />
            <div className="ad-modal-actions">
              <button type="button" className="ad-button ad-button--quiet" onClick={() => setReasonModal(null)}>Cancel</button>
              <button type="submit" className={`ad-button ${reasonModal.action === 'suspend' ? 'ad-button--danger' : 'ad-button--success'}`} disabled={actionBusy || reason.trim().length < 3}>
                {actionBusy ? 'Saving…' : 'Confirm action'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}

function BillingPanel({ onRefresh }: { onRefresh: () => void }) {
  const [userId, setUserId] = useState('')
  const [days, setDays] = useState('31')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      const result = await adminFetch<{ days_granted: number }>('/grant-free-month', 'POST', {
        user_id: userId.trim(),
        days: Number(days),
        reason: reason.trim(),
      })
      setSuccess(`Granted ${result.days_granted} days. The change is in the audit log.`)
      setUserId('')
      setReason('')
      onRefresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not apply the subscription change.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ad-page-stack">
      {error && <div className="ad-alert ad-alert--error"><CircleAlert size={18} />{error}</div>}
      {success && <div className="ad-alert ad-alert--success"><Check size={18} />{success}</div>}
      <section className="ad-panel ad-form-panel">
        <div className="ad-panel-heading">
          <div><p className="ad-eyebrow">SUBSCRIPTION OPERATIONS</p><h2>Grant complimentary access</h2></div>
          <div className="ad-feature-icon"><BadgeDollarSign size={22} /></div>
        </div>
        <p className="ad-panel-subtitle">Extend a customer’s current Plus period or start a complimentary period. Every grant requires a reason and is audited.</p>
        <form className="ad-grant-form" onSubmit={submit}>
          <label className="ad-form-field ad-field-wide">
            <span>Customer user ID</span>
            <input value={userId} onChange={event => setUserId(event.target.value)} required placeholder="Paste the customer UUID" />
          </label>
          <label className="ad-form-field">
            <span>Days to grant</span>
            <input type="number" value={days} onChange={event => setDays(event.target.value)} min="1" max="365" required />
          </label>
          <label className="ad-form-field ad-field-wide">
            <span>Reason for grant</span>
            <textarea value={reason} onChange={event => setReason(event.target.value)} minLength={3} maxLength={500} required placeholder="e.g. Service issue compensation" />
          </label>
          <div className="ad-form-footer">
            <span><ShieldCheck size={15} /> Recorded with your admin identity</span>
            <button type="submit" className="ad-button ad-button--primary" disabled={busy || !userId.trim() || reason.trim().length < 3}>
              {busy ? 'Applying…' : 'Grant access'}
            </button>
          </div>
        </form>
      </section>
      <section className="ad-panel">
        <div className="ad-panel-heading"><div><p className="ad-eyebrow">PAYMENT VISIBILITY</p><h2>Current capabilities</h2></div></div>
        <p className="ad-panel-subtitle">This workspace currently exposes aggregate subscription metrics and audited access grants. Provider payment reconciliation and refunds are not implemented yet.</p>
      </section>
    </div>
  )
}

function TeamPanel() {
  const [members, setMembers] = useState<AdminMember[]>([])
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Exclude<AdminRole, 'super_admin'>>('support_admin')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await adminFetch<{ items: AdminMember[] }>('/admins')
      setMembers(result.items)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the admin team.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const invite = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await adminFetch('/admins', 'POST', { email: email.trim().toLowerCase(), role })
      setNotice(`Invitation created for ${email.trim().toLowerCase()}. They can sign in after receiving an email OTP.`)
      setEmail('')
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not invite this admin.')
    } finally {
      setBusy(false)
    }
  }

  const updateRole = async (member: AdminMember, nextRole: Exclude<AdminRole, 'super_admin'>) => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await adminFetch(`/admins/${member.id}`, 'PATCH', { role: nextRole })
      setNotice(`${member.email} now has the ${ROLE_LABELS[nextRole]} role.`)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update this admin role.')
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (member: AdminMember) => {
    if (!window.confirm(`Revoke admin access for ${member.email}?`)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await adminFetch(`/admins/${member.id}`, 'DELETE')
      setNotice(`Admin access revoked for ${member.email}.`)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not revoke admin access.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ad-page-stack">
      {error && <div className="ad-alert ad-alert--error"><CircleAlert size={18} />{error}</div>}
      {notice && <div className="ad-alert ad-alert--success"><Check size={18} />{notice}</div>}
      <section className="ad-panel ad-invite-panel">
        <div className="ad-panel-heading">
          <div><p className="ad-eyebrow">CONTROLLED ACCESS</p><h2>Invite an administrator</h2></div>
          <div className="ad-feature-icon"><Mail size={21} /></div>
        </div>
        <p className="ad-panel-subtitle">Only invited email addresses can request an admin sign-in code. Admin sign-up is disabled.</p>
        <form className="ad-invite-form" onSubmit={invite}>
          <label className="ad-form-field">
            <span>Work email</span>
            <input type="email" autoComplete="off" value={email} onChange={event => setEmail(event.target.value)} required placeholder="name@company.com" />
          </label>
          <label className="ad-form-field">
            <span>Role</span>
            <span className="ad-select-wrap">
              <select value={role} onChange={event => setRole(event.target.value as Exclude<AdminRole, 'super_admin'>)}>
                <option value="support_admin">Support</option>
                <option value="finance_admin">Finance</option>
                <option value="compliance_admin">Compliance</option>
              </select>
              <ChevronDown size={16} />
            </span>
          </label>
          <p className="ad-role-description">{ROLE_DESCRIPTIONS[role]}</p>
          <button type="submit" className="ad-button ad-button--primary" disabled={busy || !email.trim()}>{busy ? 'Creating invite…' : 'Create invite'}</button>
        </form>
      </section>

      <section className="ad-panel">
        <div className="ad-panel-heading">
          <div><p className="ad-eyebrow">TEAM DIRECTORY</p><h2>Admin access</h2></div>
          <span className="ad-inline-count">{members.length} members</span>
        </div>
        {loading
          ? <div className="ad-loading"><span className="ad-spinner" /> Loading team…</div>
          : (
            <div className="ad-table-wrap">
              <table className="ad-table">
                <thead><tr><th>Administrator</th><th>Role</th><th>Status</th><th>Added</th><th>Manage</th></tr></thead>
                <tbody>
                  {members.map(member => (
                    <tr key={member.id}>
                      <td><span className="ad-team-person"><span className="ad-customer-avatar"><ShieldCheck size={15} /></span><strong>{member.email}</strong></span></td>
                      <td>
                        {member.role === 'super_admin'
                          ? <span className="ad-role-tag ad-role-tag--owner">Super admin</span>
                          : <label className="ad-select-wrap ad-inline-select">
                            <select aria-label={`Role for ${member.email}`} disabled={busy} value={member.role} onChange={event => void updateRole(member, event.target.value as Exclude<AdminRole, 'super_admin'>)}>
                              <option value="support_admin">Support</option>
                              <option value="finance_admin">Finance</option>
                              <option value="compliance_admin">Compliance</option>
                            </select>
                            <ChevronDown size={14} />
                          </label>
                        }
                      </td>
                      <td><StateBadge value={member.status} /></td>
                      <td className="ad-nowrap">{new Date(member.created_at).toLocaleDateString('en-KE')}</td>
                      <td>{member.role === 'super_admin' || member.status === 'revoked'
                        ? <span className="ad-secondary-text">Protected</span>
                        : <button className="ad-button ad-button--quiet ad-revoke-button" disabled={busy} onClick={() => void revoke(member)}>Revoke</button>
                      }</td>
                    </tr>
                  ))}
                  {members.length === 0 && <tr><td colSpan={5}><div className="ad-empty-state">No administrators have been invited.</div></td></tr>}
                </tbody>
              </table>
            </div>
          )
        }
        <div className="ad-role-legend">
          {(Object.keys(ROLE_DESCRIPTIONS) as Exclude<AdminRole, 'super_admin'>[]).map(item => (
            <div key={item}><strong>{ROLE_LABELS[item]}</strong><span>{ROLE_DESCRIPTIONS[item]}</span></div>
          ))}
        </div>
      </section>
    </div>
  )
}

function AuthPanel({ onAuthenticated, initialError }: { onAuthenticated: () => void; initialError: string }) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [devCode, setDevCode] = useState('')
  const [codeRequested, setCodeRequested] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(initialError)

  const requestCode = async (event?: React.FormEvent) => {
    event?.preventDefault()
    setBusy(true)
    setError('')
    setDevCode('')
    setCode('')
    try {
      const response = await fetch('/admin/v1/auth/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: email.trim().toLowerCase() }),
      })
      const result = await response.json().catch(() => null) as { _dev_code?: string } | null
      if (!response.ok) throw new AdminApiError(getErrorMessage(result, `Could not send code (HTTP ${response.status}).`), response.status)
      setDevCode(result?._dev_code ?? '')
      setCodeRequested(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send the sign-in code.')
    } finally {
      setBusy(false)
    }
  }

  const verifyCode = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/admin/v1/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: email.trim().toLowerCase(), code: code.trim() }),
      })
      const result = await response.json().catch(() => null) as {
        access_token?: string
        refresh_token?: string
      } | null
      if (!response.ok || !result?.access_token || !result.refresh_token) {
        throw new AdminApiError(getErrorMessage(result, `Code verification failed (HTTP ${response.status}).`), response.status)
      }
      setAdminTokens(result.access_token, result.refresh_token)
      onAuthenticated()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not verify the sign-in code.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="ad-auth-page">
      <section className="ad-auth-card">
        <div className="ad-auth-brand">
          <img src="/logo-horizontal.svg" alt="Pockiva" />
          <span>ADMIN CONSOLE</span>
        </div>
        <div className="ad-auth-mark"><ShieldCheck size={25} /></div>
        <p className="ad-eyebrow">INVITE ONLY</p>
        <h1>Welcome back</h1>
        <p className="ad-auth-copy">Sign in with the email address invited by the super-admin. A verification code is required every time.</p>
        <form onSubmit={event => codeRequested ? void verifyCode(event) : void requestCode(event)}>
          <label className="ad-form-field">
            <span>Administrator email</span>
            <input type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} required placeholder="you@company.com" />
          </label>
          {codeRequested && (
            <>
              {devCode && <div className="ad-dev-code"><span>Local development code</span><strong>{devCode}</strong></div>}
              <label className="ad-form-field ad-code-field">
                <span>6-digit verification code</span>
                <input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={event => setCode(event.target.value.replace(/[^0-9]/g, '').slice(0, 6))} required placeholder="000000" />
              </label>
            </>
          )}
          {error && <div className="ad-alert ad-alert--error"><CircleAlert size={18} />{error}</div>}
          <button className="ad-button ad-button--primary ad-auth-submit" type="submit" disabled={busy || (codeRequested ? code.length !== 6 : !email.trim())}>
            {busy ? 'Please wait…' : codeRequested ? 'Verify and sign in' : 'Send sign-in code'}
          </button>
          {codeRequested && <button className="ad-resend-link" type="button" disabled={busy} onClick={() => void requestCode()}>{busy ? 'Sending…' : 'Send a new code'}</button>}
        </form>
        <div className="ad-auth-footnote"><ShieldCheck size={15} /><span>No admin self-registration. Contact the super-admin if you need access.</span></div>
      </section>
    </main>
  )
}

export function AdminScreen() {
  const [stage, setStage] = useState<'auth' | 'loading' | 'dashboard'>(
    localStorage.getItem(ACCESS_KEY) ? 'loading' : 'auth',
  )
  const [section, setSection] = useState<AdminSection>('overview')
  const [admin, setAdmin] = useState<AdminProfile | null>(null)
  const [metrics, setMetrics] = useState<Metrics | null>(null)
  const [audit, setAudit] = useState<AuditItem[]>([])
  const [loadingData, setLoadingData] = useState(false)
  const [error, setError] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(false)

  const loadDashboard = useCallback(async () => {
    setLoadingData(true)
    setError('')
    try {
      const profile = await adminFetch<AdminProfile>('/auth/me')
      const [nextMetrics, activity] = await Promise.all([
        adminFetch<Metrics>('/metrics'),
        profile.capabilities.includes('audit')
          ? adminFetch<{ items: AuditItem[] }>('/audit-log?limit=50')
          : Promise.resolve({ items: [] as AuditItem[] }),
      ])
      setAdmin(profile)
      setMetrics(nextMetrics)
      setAudit(activity.items)
      if (!profile.capabilities.includes(section)) setSection('overview')
      setStage('dashboard')
    } catch (e) {
      if (e instanceof AdminApiError && (e.status === 401 || e.status === 403)) clearAdminTokens()
      setStage('auth')
      setError(e instanceof Error ? e.message : 'Could not load your admin account.')
    } finally {
      setLoadingData(false)
    }
  }, [section])

  useEffect(() => {
    if (stage === 'loading') void loadDashboard()
  }, [stage, loadDashboard])

  const visibleSections = useMemo(
    () => SECTIONS.filter(item => admin?.capabilities.includes(item.id)),
    [admin],
  )

  const signOut = () => {
    clearAdminTokens()
    setAdmin(null)
    setMetrics(null)
    setAudit([])
    setError('')
    setStage('auth')
  }

  if (stage === 'auth') return <AuthPanel onAuthenticated={() => setStage('loading')} initialError={error} />

  if (stage === 'loading' || !admin) {
    return (
      <main className="ad-loading-screen">
        <span className="ad-spinner ad-spinner--large" />
        <p>Loading your admin workspace…</p>
        {error && <div className="ad-alert ad-alert--error">{error}</div>}
      </main>
    )
  }

  const currentSection = SECTIONS.find(item => item.id === section)

  return (
    <div className="ad-root">
      {sidebarOpen && <button className="ad-backdrop" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}
      <aside className={`ad-sidebar${sidebarOpen ? ' ad-sidebar--open' : ''}`}>
        <div className="ad-brand">
          <img src="/logo-reversed.svg" alt="Pockiva" />
          <span>ADMIN</span>
        </div>
        <p className="ad-nav-caption">WORKSPACE</p>
        <nav className="ad-nav" aria-label="Admin navigation">
          {visibleSections.map(item => {
            const Icon = item.icon
            return (
              <button key={item.id} className={`ad-nav-item${section === item.id ? ' ad-nav-item--active' : ''}`} onClick={() => { setSection(item.id); setSidebarOpen(false) }}>
                <Icon size={18} strokeWidth={1.8} />
                <span>{item.label}</span>
                {section === item.id && <span className="ad-nav-active-dot" />}
              </button>
            )
          })}
        </nav>
        <div className="ad-sidebar-bottom">
          <div className="ad-privacy-note"><ShieldCheck size={16} /><span>Customer financial details remain private.</span></div>
          <div className="ad-sidebar-user">
            <span className="ad-user-avatar">{initials(admin.display_name || admin.email)}</span>
            <span className="ad-sidebar-user-info"><strong>{admin.display_name || admin.email}</strong><small>{ROLE_LABELS[admin.role]}</small></span>
          </div>
          <button className="ad-signout" onClick={signOut}><LogOut size={16} />Sign out</button>
        </div>
      </aside>

      <div className="ad-main">
        <header className="ad-topbar">
          <button className="ad-menu-toggle" aria-label="Open navigation" onClick={() => setSidebarOpen(true)}><Menu size={20} /></button>
          <div className="ad-page-title">
            <span>{currentSection?.description}</span>
            <h1>{currentSection?.label}</h1>
          </div>
          <div className="ad-topbar-right">
            <span className="ad-role-pill"><ShieldCheck size={14} />{ROLE_LABELS[admin.role]}</span>
            <span className="ad-topbar-avatar">{initials(admin.display_name || admin.email)}</span>
          </div>
        </header>

        <main className="ad-content">
          {error && <div className="ad-alert ad-alert--error"><CircleAlert size={18} />{error}</div>}
          {section === 'overview' && (
            <OverviewPanel
              metrics={metrics}
              audit={audit}
              loading={loadingData}
              canReadAudit={admin.capabilities.includes('audit')}
              onRefresh={() => void loadDashboard()}
            />
          )}
          {section === 'users' && admin.capabilities.includes('users') && <UsersPanel />}
          {section === 'billing' && admin.capabilities.includes('billing') && <BillingPanel onRefresh={() => void loadDashboard()} />}
          {section === 'audit' && admin.capabilities.includes('audit') && (
            <section className="ad-panel">
              <div className="ad-panel-heading"><div><p className="ad-eyebrow">IMMUTABLE RECORD</p><h2>Admin activity</h2></div><span className="ad-inline-count">{audit.length} events</span></div>
              <p className="ad-panel-subtitle">Security-sensitive admin actions are recorded here with the actor, target and timestamp.</p>
              <AuditTable items={audit} />
            </section>
          )}
          {section === 'team' && admin.role === 'super_admin' && <TeamPanel />}
        </main>
      </div>
    </div>
  )
}
