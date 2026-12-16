import { useState } from 'react'
import { Plus, Flame } from 'lucide-react'
import { SvBar } from './SavingsOverview'

const MARKETPLACE = [
  { id: '52w',      name: '52-Week Challenge',         desc: 'Save increasing amounts each week of the year.' },
  { id: '100d',     name: '100-Day Mia Kwa Mia',       desc: 'Save KES 100 every day for 100 days.' },
  { id: 'daily',    name: 'Daily Savings Challenge',   desc: 'Pick a daily amount and stick to it.' },
  { id: 'nospend',  name: 'No-Spend Weekend',          desc: 'Spend nothing on weekends for a month.' },
  { id: 'emergency',name: 'Emergency Fund Challenge',  desc: 'Build 3 months of expenses in 6 months.' },
  { id: 'holiday',  name: 'Holiday Savings Challenge', desc: 'Save for December by October.' },
  { id: 'custom',   name: 'Custom Savings Challenge',  desc: 'Set your own amount, schedule and goal.' },
  { id: 'reverse',  name: 'Reverse Savings Challenge', desc: 'Save more on payday, less at month-end.' },
]

const BADGES = [
  { label: 'First Deposit', earned: true },
  { label: '7-Day Streak',  earned: true },
  { label: '14-Day Streak', earned: true },
  { label: '30-Day Streak', earned: false },
  { label: '50% Done',      earned: false },
  { label: 'Completed',     earned: false },
]

export function ChallengesTab() {
  const [joined, setJoined] = useState<string[]>([])
  const cols52 = 21
  const pct52  = 42

  return (
    <div className="sv-tab-workspace">
      <div className="sv-workspace-head">
        <div>
          <h2 className="sv-workspace-title">Savings Challenges</h2>
          <p className="sv-workspace-sub">Make saving a habit. Celebrate every milestone.</p>
        </div>
        <button className="sv-primary-btn"><Plus size={15} /> Explore Challenges</button>
      </div>

      {/* Active challenge */}
      <section className="sv-section">
        <h3 className="sv-section-title">Active Challenge</h3>
        <div className="sv-challenge-card">
          <div className="sv-challenge-card__head">
            <div>
              <strong>52-Week Savings Challenge</strong>
              <p>Week-by-week tracker · {pct52}% completed</p>
            </div>
            <span className="sv-streak-pill"><Flame size={13} /> 14 Days 🔥</span>
          </div>
          <div className="sv-challenge-grid">
            <div className="sv-challenge-nums">
              {Array.from({ length: cols52 }, (_, i) => <span key={i}>{i + 1}</span>)}
            </div>
            <div className="sv-challenge-row">
              {Array.from({ length: cols52 }, (_, i) => (
                <span key={i} className="sv-check sv-check--done">✓</span>
              ))}
            </div>
            <div className="sv-challenge-row">
              {Array.from({ length: cols52 }, (_, i) => (
                <span key={i} className="sv-check sv-check--outlined">✓</span>
              ))}
            </div>
          </div>
          <SvBar pct={pct52} />
          <p className="sv-challenge-pct">{pct52}% completed · KES 23,100 saved</p>
          <button className="sv-outline-btn"><Plus size={13} /> Record Deposit</button>
        </div>
      </section>

      {/* Badges */}
      <section className="sv-section">
        <h3 className="sv-section-title">Milestone Badges</h3>
        <div className="sv-badges-row">
          {BADGES.map(b => (
            <div key={b.label} className={`sv-badge-tile${b.earned ? ' sv-badge-tile--earned' : ''}`}>
              <span className="sv-badge-tile__icon">{b.earned ? '🏅' : '⬜'}</span>
              <span className="sv-badge-tile__label">{b.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Marketplace */}
      <section className="sv-section">
        <h3 className="sv-section-title">Explore Challenges</h3>
        <div className="sv-marketplace-grid">
          {MARKETPLACE.map(c => (
            <div key={c.id} className="sv-market-card">
              <strong className="sv-market-card__name">{c.name}</strong>
              <p className="sv-market-card__desc">{c.desc}</p>
              <button
                className={`sv-outline-btn sv-outline-btn--sm${joined.includes(c.id) ? ' sv-outline-btn--joined' : ''}`}
                onClick={() => setJoined(j => j.includes(c.id) ? j.filter(x => x !== c.id) : [...j, c.id])}
              >
                {joined.includes(c.id) ? '✓ Joined' : 'Join Challenge'}
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
