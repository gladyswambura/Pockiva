import { useState } from 'react'
import { ChevronRight, Share2, Clock, Flame, Lock, Plus } from 'lucide-react'

export function ProgressRing({ pct, size = 52 }: { pct: number; size?: number }) {
  const r = (size - 8) / 2
  const circ = 2 * Math.PI * r
  const dash = (pct / 100) * circ
  return (
    <svg width={size} height={size} className="sv-ring" aria-hidden="true">
      <circle cx={size/2} cy={size/2} r={r} className="sv-ring__track" />
      <circle cx={size/2} cy={size/2} r={r} className="sv-ring__arc"
        strokeDasharray={`${dash} ${circ}`}
        transform={`rotate(-90 ${size/2} ${size/2})`} />
      <text x={size/2} y={size/2+4} textAnchor="middle" className="sv-ring__label">{pct}%</text>
    </svg>
  )
}

export function SvBar({ pct }: { pct: number }) {
  return (
    <div className="sv-bar"><div className="sv-bar__fill" style={{ width: `${pct}%` }} /></div>
  )
}

export function SvToggle({ on }: { on: boolean }) {
  return (
    <span className={`sv-toggle${on ? ' sv-toggle--on' : ''}`}>
      <span className="sv-toggle__knob" />
    </span>
  )
}

function PersonalGoalsCard({ onViewAll }: { onViewAll: () => void }) {
  const goals = [
    { name: 'Emergency Fund', pct: 68, saved: 68000, target: 100000, locked: false, lockLabel: '' },
    { name: 'Mombasa Trip',   pct: 45, saved: 22500, target: 50000,  locked: true,  lockLabel: 'Time-Locked (Dec 2026)' },
  ]
  return (
    <article className="sv-card">
      <div className="sv-card__head">
        <h3 className="sv-card__title">Personal Goals</h3>
        <button className="sv-view-all" onClick={onViewAll}>View All →</button>
      </div>
      <div className="sv-goal-list">
        {goals.map(g => (
          <div key={g.name} className="sv-goal-row">
            <ProgressRing pct={g.pct} />
            <div className="sv-goal-row__body">
              <strong>{g.name}</strong>
              <span>KES {g.saved.toLocaleString()} of KES {g.target.toLocaleString()}</span>
              {g.locked && <span className="sv-badge sv-badge--lock"><Clock size={10} /> {g.lockLabel}</span>}
            </div>
            <ChevronRight size={15} className="sv-goal-row__chevron" />
          </div>
        ))}
      </div>
      <button className="sv-outline-btn sv-share-btn"><Share2 size={13} /> Share Card</button>
    </article>
  )
}

function ChallengesCard({ onViewAll }: { onViewAll: () => void }) {
  const cols = 21
  const pct  = 42
  return (
    <article className="sv-card">
      <div className="sv-card__head">
        <h3 className="sv-card__title">Challenges</h3>
        <button className="sv-view-all" onClick={onViewAll}>View All →</button>
      </div>
      <p className="sv-card__sub">52-Week &amp; 100-Day Mia Kwa Mia Challenge</p>
      <div className="sv-challenge-grid">
        <div className="sv-challenge-nums">
          {Array.from({ length: cols }, (_, i) => <span key={i}>{i + 1}</span>)}
        </div>
        <div className="sv-challenge-row">
          {Array.from({ length: cols }, (_, i) => <span key={i} className="sv-check sv-check--done">✓</span>)}
        </div>
        <div className="sv-challenge-row">
          {Array.from({ length: cols }, (_, i) => <span key={i} className="sv-check sv-check--outlined">✓</span>)}
        </div>
      </div>
      <div className="sv-challenge-footer">
        <span className="sv-challenge-pct">{pct}% completed</span>
        <span className="sv-streak-pill"><Flame size={11} /> 14 Days 🔥</span>
      </div>
      <SvBar pct={pct} />
      <button className="sv-outline-btn"><Plus size={13} /> Deposit</button>
    </article>
  )
}

function ChamaCard({ onViewAll }: { onViewAll: () => void }) {
  const members = [
    { initial: 'A', name: 'Amina',  color: '#9B59B6', rank: '1st' },
    { initial: 'G', name: 'Gladys', color: '#E67E22', rank: '2nd' },
    { initial: 'K', name: 'Ken',    color: '#5D7A8A', rank: '3rd' },
  ]
  return (
    <article className="sv-card">
      <div className="sv-card__head">
        <h3 className="sv-card__title">Group / Chama Vaults</h3>
        <button className="sv-view-all" onClick={onViewAll}>View All →</button>
      </div>
      <strong className="sv-chama-name">Chama Trip Fund</strong>
      <SvBar pct={25} />
      <p className="sv-chama-meta">KES 2,500 of KES 10,000 (25%) · KES 7,500 to go</p>
      <div className="sv-members">
        {members.map(m => (
          <div key={m.name} className="sv-member">
            <div className="sv-member__avatar" style={{ background: m.color }}>{m.initial}</div>
            <span className="sv-member__name">{m.name}</span>
            <span className="sv-member__rank">{m.rank}</span>
          </div>
        ))}
      </div>
      <div className="sv-admin-lock"><Lock size={12} /> 2-of-3 Admin Lock</div>
    </article>
  )
}

function AutoRulesCard({ onViewAll }: { onViewAll: () => void }) {
  const [rules, setRules] = useState([
    { label: 'Round-Up to Nearest KES 50',    on: true },
    { label: 'Guilty-Pleasure Dining Trigger', on: true },
    { label: 'Safe-Autosave Floor: KES 3,000', on: true },
  ])
  const toggle = (i: number) =>
    setRules(r => r.map((x, j) => j === i ? { ...x, on: !x.on } : x))
  return (
    <article className="sv-card">
      <div className="sv-card__head">
        <h3 className="sv-card__title">Auto-Save Rules</h3>
        <button className="sv-view-all" onClick={onViewAll}>View All →</button>
      </div>
      <div className="sv-rules-list">
        {rules.map((r, i) => (
          <div key={r.label} className="sv-rule-row">
            <span>{r.label}</span>
            <button className="sv-toggle-btn" onClick={() => toggle(i)} aria-pressed={r.on}>
              <SvToggle on={r.on} />
            </button>
          </div>
        ))}
      </div>
    </article>
  )
}

export function SavingsOverview({ onTab }: { onTab: (t: string) => void }) {
  return (
    <div className="sv-overview-grid">
      <PersonalGoalsCard onViewAll={() => onTab('personal')} />
      <ChallengesCard    onViewAll={() => onTab('challenges')} />
      <ChamaCard         onViewAll={() => onTab('group')} />
      <AutoRulesCard     onViewAll={() => onTab('rules')} />
    </div>
  )
}
