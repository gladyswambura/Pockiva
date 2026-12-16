import { useState } from 'react'
import { Plus, Clock, Lock, Share2, ChevronRight } from 'lucide-react'
import { ProgressRing, SvBar } from './SavingsOverview'

type Filter = 'all' | 'locked' | 'target' | 'completed'

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all',       label: 'All' },
  { id: 'locked',    label: 'Time-Locked 🔒' },
  { id: 'target',    label: 'Target-Locked 🎯' },
  { id: 'completed', label: 'Completed 🏆' },
]

const MOCK_GOALS = [
  {
    id: '1', name: 'Emergency Fund', pct: 68, saved: 68000, target: 100000,
    lockType: 'none', unlockDate: '', pace: 'KES 350/day',
    projectedDate: 'Mar 2026', interest: 0, filter: 'all' as Filter,
  },
  {
    id: '2', name: 'Mombasa Trip', pct: 45, saved: 22500, target: 50000,
    lockType: 'time', unlockDate: 'Dec 2026', pace: 'KES 500/week',
    projectedDate: 'Nov 2026', interest: 0, filter: 'locked' as Filter,
  },
  {
    id: '3', name: 'December Holiday', pct: 20, saved: 10000, target: 50000,
    lockType: 'target', unlockDate: '', pace: 'KES 1,250/week',
    projectedDate: 'Dec 2025', interest: 0, filter: 'target' as Filter,
  },
]

export function PersonalGoalsTab() {
  const [filter, setFilter] = useState<Filter>('all')
  const [creating, setCreating] = useState(false)

  const visible = MOCK_GOALS.filter(g =>
    filter === 'all' ? true :
    filter === 'locked' ? g.lockType === 'time' :
    filter === 'target' ? g.lockType === 'target' :
    filter === 'completed' ? g.pct >= 100 : true
  )

  return (
    <div className="sv-tab-workspace">
      <div className="sv-workspace-head">
        <div>
          <h2 className="sv-workspace-title">Personal Goals</h2>
          <p className="sv-workspace-sub">Turn your plans into achievable savings milestones.</p>
        </div>
        <button className="sv-primary-btn" onClick={() => setCreating(true)}>
          <Plus size={15} /> Create Goal
        </button>
      </div>

      <div className="sv-filter-pills">
        {FILTERS.map(f => (
          <button key={f.id}
            className={`sv-filter-pill${filter === f.id ? ' sv-filter-pill--active' : ''}`}
            onClick={() => setFilter(f.id)}>
            {f.label}
          </button>
        ))}
      </div>

      {creating && (
        <div className="sv-create-form">
          <div className="sv-create-form__head">
            <h3>New Goal</h3>
            <button className="sv-icon-close" onClick={() => setCreating(false)}>✕</button>
          </div>
          <p className="sv-create-form__note">
            Fill in the details below. Required savings pace is calculated automatically.
          </p>
          <div className="sv-form-grid">
            <div className="sv-field"><label>Goal Name</label><input className="sv-input" placeholder="e.g. Emergency Fund" /></div>
            <div className="sv-field"><label>Target Amount (KES)</label><input className="sv-input" type="number" placeholder="100000" /></div>
            <div className="sv-field"><label>Target Date</label><input className="sv-input" type="date" /></div>
            <div className="sv-field">
              <label>Lock Type</label>
              <select className="sv-input">
                <option value="none">No Lock</option>
                <option value="time">Time-Locked</option>
                <option value="target">Target-Locked</option>
                <option value="cooloff">48-Hour Cool-Off</option>
              </select>
            </div>
          </div>
          <button className="sv-primary-btn sv-primary-btn--block">Save Goal</button>
        </div>
      )}

      <div className="sv-goals-list">
        {visible.length === 0 && (
          <div className="sv-empty-state">No goals match this filter.</div>
        )}
        {visible.map(g => (
          <div key={g.id} className="sv-goal-card">
            <div className="sv-goal-card__left">
              <ProgressRing pct={g.pct} size={64} />
            </div>
            <div className="sv-goal-card__body">
              <div className="sv-goal-card__top">
                <strong className="sv-goal-card__name">{g.name}</strong>
                {g.lockType === 'time' && (
                  <span className="sv-badge sv-badge--lock"><Clock size={10} /> Time-Locked ({g.unlockDate})</span>
                )}
                {g.lockType === 'target' && (
                  <span className="sv-badge sv-badge--target"><Lock size={10} /> Target-Locked</span>
                )}
              </div>
              <div className="sv-goal-card__amounts">
                <span className="sv-goal-card__saved">KES {g.saved.toLocaleString()}</span>
                <span className="sv-goal-card__sep">/</span>
                <span className="sv-goal-card__target">KES {g.target.toLocaleString()}</span>
                <span className="sv-goal-card__pct">{g.pct}% Completed</span>
              </div>
              <SvBar pct={g.pct} />
              <div className="sv-goal-card__meta">
                <span>📅 Save {g.pace} to hit your target on time</span>
                <span>Projected: {g.projectedDate}</span>
              </div>
              <div className="sv-goal-card__actions">
                <button className="sv-outline-btn sv-outline-btn--sm">+ Deposit</button>
                <button className="sv-outline-btn sv-outline-btn--sm"><Share2 size={12} /> Share Card</button>
                <button className="sv-outline-btn sv-outline-btn--sm"><ChevronRight size={12} /> Details</button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
