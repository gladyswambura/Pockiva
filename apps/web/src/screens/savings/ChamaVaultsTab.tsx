import { useState } from 'react'
import { Plus, Flame } from 'lucide-react'
import { SvBar, SvToggle } from './SavingsOverview'

type Mode = 'shared' | 'rosca'

const MOCK_GROUP = {
  name: 'Chama Trip Fund',
  total: 2500, target: 10000, pct: 25,
  myContrib: 800, myPledge: 3333,
  nextDate: '1 Feb 2026',
  members: [
    { initial: 'A', name: 'Amina',  color: '#9B59B6', pct: 12, streak: true,  onTime: true },
    { initial: 'G', name: 'Gladys', color: '#E67E22', pct: 8,  streak: true,  onTime: true },
    { initial: 'K', name: 'Ken',    color: '#5D7A8A', pct: 20, streak: false, onTime: false },
  ],
}

const ROSCA_SCHEDULE = [
  { month: 'Jan 2026', member: 'Amina',  amount: 9000, paid: true },
  { month: 'Feb 2026', member: 'Gladys', amount: 9000, paid: false },
  { month: 'Mar 2026', member: 'Ken',    amount: 9000, paid: false },
]

export function ChamaVaultsTab() {
  const [mode, setMode] = useState<Mode>('shared')
  const [privacy, setPrivacy] = useState(false)
  const [creating, setCreating] = useState(false)

  return (
    <div className="sv-tab-workspace">
      <div className="sv-workspace-head">
        <div>
          <h2 className="sv-workspace-title">Group / Chama Vaults</h2>
          <p className="sv-workspace-sub">Save together. Achieve more together.</p>
        </div>
        <div className="sv-workspace-head__actions">
          <button className="sv-primary-btn" onClick={() => setCreating(v => !v)}>
            <Plus size={15} /> Create Chama
          </button>
          <button className="sv-outline-btn">Join a Group</button>
        </div>
      </div>

      {creating && (
        <div className="sv-create-form">
          <div className="sv-create-form__head">
            <h3>New Chama</h3>
            <button className="sv-icon-close" onClick={() => setCreating(false)}>✕</button>
          </div>
          <div className="sv-form-grid">
            <div className="sv-field"><label>Group Name</label><input className="sv-input" placeholder="e.g. Chama Trip Fund" /></div>
            <div className="sv-field"><label>Target Amount (KES)</label><input className="sv-input" type="number" /></div>
            <div className="sv-field"><label>Contribution Frequency</label>
              <select className="sv-input"><option>Weekly</option><option>Monthly</option></select>
            </div>
            <div className="sv-field"><label>Member Limit (2–50)</label><input className="sv-input" type="number" min={2} max={50} defaultValue={5} /></div>
            <div className="sv-field"><label>Withdrawal Approvals Required</label>
              <select className="sv-input"><option>1-of-3</option><option>2-of-3</option><option>3-of-3</option></select>
            </div>
          </div>
          <button className="sv-primary-btn sv-primary-btn--block">Create Group</button>
          <p className="sv-create-form__note">A WhatsApp invite link will be generated after creation.</p>
        </div>
      )}

      {/* Mode selector */}
      <div className="sv-mode-selector">
        <button className={`sv-mode-btn${mode === 'shared' ? ' sv-mode-btn--active' : ''}`} onClick={() => setMode('shared')}>
          Shared Target
        </button>
        <button className={`sv-mode-btn${mode === 'rosca' ? ' sv-mode-btn--active' : ''}`} onClick={() => setMode('rosca')}>
          Merry-Go-Round (ROSCA)
        </button>
      </div>

      {/* Group dashboard */}
      <div className="sv-chama-dashboard">
        <div className="sv-chama-dashboard__head">
          <strong className="sv-chama-name">{MOCK_GROUP.name}</strong>
          <div className="sv-chama-privacy">
            <span>Privacy</span>
            <button className="sv-toggle-btn" onClick={() => setPrivacy(v => !v)} aria-pressed={privacy}>
              <SvToggle on={privacy} />
            </button>
          </div>
        </div>

        <div className="sv-chama-stats">
          <div className="sv-stat"><span>Total Saved</span><strong>KES {MOCK_GROUP.total.toLocaleString()}</strong></div>
          <div className="sv-stat"><span>My Contribution</span><strong>KES {MOCK_GROUP.myContrib.toLocaleString()}</strong></div>
          <div className="sv-stat"><span>My Pledge</span><strong>KES {MOCK_GROUP.myPledge.toLocaleString()}</strong></div>
          <div className="sv-stat"><span>Next Date</span><strong>{MOCK_GROUP.nextDate}</strong></div>
        </div>

        <SvBar pct={MOCK_GROUP.pct} />
        <p className="sv-chama-meta">
          KES {MOCK_GROUP.total.toLocaleString()} of KES {MOCK_GROUP.target.toLocaleString()} ({MOCK_GROUP.pct}%) · KES {(MOCK_GROUP.target - MOCK_GROUP.total).toLocaleString()} to go
        </p>

        {mode === 'rosca' && (
          <div className="sv-rosca">
            <h4 className="sv-section-title">Payout Schedule</h4>
            <div className="sv-rosca-list">
              {ROSCA_SCHEDULE.map(r => (
                <div key={r.month} className={`sv-rosca-row${r.paid ? ' sv-rosca-row--paid' : ''}`}>
                  <span className="sv-rosca-row__month">{r.month}</span>
                  <span className="sv-rosca-row__member">{r.member}</span>
                  <span className="sv-rosca-row__amount">KES {r.amount.toLocaleString()}</span>
                  <span className={`sv-rosca-row__status${r.paid ? ' sv-rosca-row__status--paid' : ''}`}>
                    {r.paid ? '✓ Paid' : 'Pending'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Members leaderboard */}
        <h4 className="sv-section-title">Members</h4>
        <div className="sv-members-list">
          {MOCK_GROUP.members.map((m, i) => (
            <div key={m.name} className="sv-member-row">
              <span className="sv-member-row__rank">#{i + 1}</span>
              <div className="sv-member__avatar" style={{ background: m.color }}>{m.initial}</div>
              <span className="sv-member-row__name">{m.name}</span>
              {m.streak && <Flame size={13} className="sv-flame" />}
              <span className="sv-member-row__pct">{m.pct}%</span>
              <span className={`sv-member-row__status${m.onTime ? ' sv-member-row__status--ok' : ' sv-member-row__status--late'}`}>
                {m.onTime ? 'On time' : 'Late'}
              </span>
            </div>
          ))}
        </div>

        {/* Admin governance */}
        <div className="sv-admin-panel">
          <h4 className="sv-section-title">Admin Governance · 2-of-3 Approval</h4>
          <p className="sv-admin-panel__note">Withdrawals require 2 of 3 admin approvals before release.</p>
          <button className="sv-outline-btn sv-outline-btn--sm">Request Withdrawal</button>
        </div>
      </div>
    </div>
  )
}
