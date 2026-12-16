import { useState } from 'react'
import { Plus, Edit2 } from 'lucide-react'
import { SvToggle } from './SavingsOverview'

interface Rule {
  id: string
  name: string
  desc: string
  config: string
  on: boolean
  lastTriggered: string
}

const INITIAL_RULES: Rule[] = [
  {
    id: 'roundup',
    name: 'Round-Up to Nearest KES 50',
    desc: 'Automatically round up eligible transactions and save the difference.',
    config: 'Nearest KES 50 → Emergency Fund',
    on: true,
    lastTriggered: 'Today, KES 20 saved',
  },
  {
    id: 'dining',
    name: 'Guilty-Pleasure Dining Trigger',
    desc: 'Every time you spend on Dining/Takeout, save KES 100 automatically.',
    config: 'Dining category → KES 100 → Mombasa Trip',
    on: true,
    lastTriggered: 'Yesterday',
  },
  {
    id: 'payday',
    name: 'Payday Percentage Split',
    desc: 'Automatically direct a percentage of incoming income towards savings.',
    config: '10% of salary → Emergency Fund',
    on: false,
    lastTriggered: 'Not yet triggered',
  },
  {
    id: 'floor',
    name: 'Safe-Autosave Floor: KES 3,000',
    desc: 'Automatic savings pause whenever your balance would fall below your safety floor.',
    config: 'Safety floor: KES 3,000',
    on: true,
    lastTriggered: 'Active protection',
  },
]

export function AutoRulesTab() {
  const [rules, setRules] = useState<Rule[]>(INITIAL_RULES)
  const [editing, setEditing] = useState<string | null>(null)

  const toggle = (id: string) =>
    setRules(r => r.map(x => x.id === id ? { ...x, on: !x.on } : x))

  const activeCount = rules.filter(r => r.on).length

  return (
    <div className="sv-tab-workspace">
      <div className="sv-workspace-head">
        <div>
          <h2 className="sv-workspace-title">Auto-Save Rules</h2>
          <p className="sv-workspace-sub">Make saving happen automatically, without thinking about it.</p>
        </div>
        <button className="sv-primary-btn"><Plus size={15} /> Add Rule</button>
      </div>

      <div className="sv-rules-summary">
        <span className="sv-rules-summary__count">{activeCount} Active Rule{activeCount !== 1 ? 's' : ''}</span>
      </div>

      <div className="sv-rules-cards">
        {rules.map(r => (
          <div key={r.id} className={`sv-rule-card${r.on ? ' sv-rule-card--on' : ''}`}>
            <div className="sv-rule-card__head">
              <div className="sv-rule-card__info">
                <strong className="sv-rule-card__name">{r.name}</strong>
                <p className="sv-rule-card__desc">{r.desc}</p>
              </div>
              <button className="sv-toggle-btn" onClick={() => toggle(r.id)} aria-pressed={r.on}>
                <SvToggle on={r.on} />
              </button>
            </div>
            <div className="sv-rule-card__config">{r.config}</div>
            <div className="sv-rule-card__foot">
              <span className="sv-rule-card__last">Last triggered: {r.lastTriggered}</span>
              <div className="sv-rule-card__actions">
                <button className="sv-text-btn" onClick={() => setEditing(editing === r.id ? null : r.id)}>
                  <Edit2 size={12} /> Edit
                </button>
                <button className="sv-text-btn sv-text-btn--danger">Delete</button>
              </div>
            </div>
            {editing === r.id && (
              <div className="sv-rule-edit">
                <p className="sv-rule-edit__note">Edit configuration for <strong>{r.name}</strong>.</p>
                {r.id === 'roundup' && (
                  <div className="sv-form-grid">
                    <div className="sv-field"><label>Round-up to</label>
                      <select className="sv-input"><option>Nearest KES 50</option><option>Nearest KES 100</option></select>
                    </div>
                    <div className="sv-field"><label>Destination Goal</label>
                      <select className="sv-input"><option>Emergency Fund</option><option>Mombasa Trip</option></select>
                    </div>
                  </div>
                )}
                {r.id === 'dining' && (
                  <div className="sv-form-grid">
                    <div className="sv-field"><label>Trigger Category</label>
                      <select className="sv-input"><option>Dining</option><option>Shopping</option><option>Entertainment</option><option>Transport</option></select>
                    </div>
                    <div className="sv-field"><label>Save Amount (KES)</label>
                      <input className="sv-input" type="number" defaultValue={100} />
                    </div>
                  </div>
                )}
                {r.id === 'payday' && (
                  <div className="sv-form-grid">
                    <div className="sv-field"><label>Percentage of Income</label>
                      <input className="sv-input" type="number" defaultValue={10} min={1} max={100} />
                    </div>
                    <div className="sv-field"><label>Destination Goal</label>
                      <select className="sv-input"><option>Emergency Fund</option><option>Mombasa Trip</option></select>
                    </div>
                  </div>
                )}
                {r.id === 'floor' && (
                  <div className="sv-form-grid">
                    <div className="sv-field"><label>Safety Floor (KES)</label>
                      <input className="sv-input" type="number" defaultValue={3000} />
                    </div>
                  </div>
                )}
                <button className="sv-primary-btn sv-primary-btn--sm" onClick={() => setEditing(null)}>Save Changes</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
