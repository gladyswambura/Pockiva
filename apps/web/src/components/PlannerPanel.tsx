import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Printer } from 'lucide-react'
import { useStore } from '@/store'
import {
  HABITS, MOODS, QUOTES, VISION_COLORS, dayKey, emptyBudget, emptyReflection, emptyVision, loadPlanner,
  monthKey, num, savePlanner, shiftKey, weekKey,
  type MonthlyBudget, type Pages, type Reflection, type VisionBoard,
} from '@/lib/planner'

type Kind = 'day' | 'week' | 'month' | 'year'
export type PlannerTab = 'yearly' | 'monthly' | 'budget' | 'daily' | 'weekly' | 'review'

export const PLANNER_TABS: { id: PlannerTab; label: string }[] = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'review', label: 'Monthly review' },
  { id: 'budget', label: 'Monthly budget' },
  { id: 'monthly', label: 'Monthly vision' },
  { id: 'yearly', label: 'Year vision' },
]

const TAB_KIND: Record<PlannerTab, Kind> = { daily: 'day', weekly: 'week', review: 'month', budget: 'month', monthly: 'month', yearly: 'year' }

function periodLabel(kind: Kind, d: Date): string {
  if (kind === 'day') return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  if (kind === 'week') return `Week ${weekKey(d).split('-W')[1]}, ${weekKey(d).split('-W')[0]}`
  if (kind === 'month') return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  return String(d.getFullYear())
}

function pageKey(tab: PlannerTab, d: Date): string {
  switch (tab) {
    case 'daily': return `day:${dayKey(d)}`
    case 'weekly': return `week:${weekKey(d)}`
    case 'review': return `month:${monthKey(d)}`
    case 'budget': return `budget:${monthKey(d)}`
    case 'monthly': return `vision:${monthKey(d)}`
    case 'yearly': return `vision:${d.getFullYear()}`
  }
}

export function PlannerPanel({ tab }: { tab: PlannerTab }) {
  const { userId, dek } = useStore()
  const [pages, setPages] = useState<Pages | null>(null)
  const [date, setDate] = useState(() => new Date())
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(true)
  const latest = useRef<Pages>({})
  const timer = useRef<number | undefined>(undefined)
  const kind = TAB_KIND[tab]

  useEffect(() => {
    let active = true
    setPages(null)
    setError('')
    if (!userId || !dek) { setError('Unlock your account to use your planners.'); return }
    loadPlanner(userId, dek)
      .then(p => { if (active) { latest.current = p; setPages(p) } })
      .catch(() => { if (active) setError('Could not unlock your planners. Nothing has been changed.') })
    return () => { active = false }
  }, [userId, dek])

  const dirty = useRef(false)
  const flush = async () => {
    if (!userId || !dek) return
    dirty.current = false
    try { await savePlanner(userId, dek, latest.current); setSaved(true) }
    catch { dirty.current = true; setError('Could not save. Your previous planner data has not been changed.') }
  }
  useEffect(() => () => {
    window.clearTimeout(timer.current)
    if (dirty.current && userId && dek) void savePlanner(userId, dek, latest.current).catch(() => undefined)
  }, [userId, dek])

  const update = <T,>(key: string, value: T) => {
    latest.current = { ...latest.current, [key]: value }
    dirty.current = true
    setPages(latest.current)
    setSaved(false)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => { void flush() }, 600)
  }

  const key = pageKey(tab, date)
  const step = (delta: number) => { void flush(); setDate(shiftKey(kind, date, delta)) }

  return (
    <div className="planner" data-testid={`planner-${tab}`}>
      <div className="planner-nav">
        <button type="button" className="icon-button" aria-label="Previous" onClick={() => step(-1)}><ChevronLeft size={18} /></button>
        <strong>{periodLabel(kind, date)}</strong>
        <button type="button" className="icon-button" aria-label="Next" onClick={() => step(1)}><ChevronRight size={18} /></button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDate(new Date())}>Today</button>
        <span className="planner-saved" role="status">{saved ? 'Saved on this device' : 'Saving…'}</span>
        <button type="button" className="btn btn-ghost btn-sm planner-print" onClick={() => window.print()}><Printer size={14} /> Print</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!pages && !error && <p>Loading planner…</p>}
      {pages && (tab === 'yearly' || tab === 'monthly') && (
        <VisionPage
          key={key}
          board={(pages[key] as VisionBoard | undefined) ?? emptyVision(QUOTES[tab === 'yearly' ? 1 : 0])}
          banner={tab === 'yearly' ? `${date.getFullYear()} Vision Board` : `${date.toLocaleDateString(undefined, { month: 'long' })} Monthly Vision Board`}
          onChange={b => update(key, b)}
        />
      )}
      {pages && (tab === 'daily' || tab === 'weekly' || tab === 'review') && (
        <ReflectionPage
          key={key}
          kind={kind}
          data={{ ...emptyReflection(), ...(pages[key] as Reflection | undefined) }}
          onChange={r => update(key, r)}
        />
      )}
      {pages && tab === 'budget' && (
        <BudgetPage key={key} data={{ ...emptyBudget(), ...(pages[key] as MonthlyBudget | undefined) }} onChange={b => update(key, b)} />
      )}
    </div>
  )
}

function VisionPage({ board, banner, onChange }: { board: VisionBoard; banner: string; onChange: (b: VisionBoard) => void }) {
  const setCard = (i: number, patch: Partial<VisionBoard['cards'][number]>) =>
    onChange({ ...board, cards: board.cards.map((c, n) => n === i ? { ...c, ...patch } : c) })
  return (
    <div className="vision">
      <div className="planner-banner">{banner}</div>
      <input className="planner-quote" aria-label="Quote or scripture" value={board.quote} onChange={e => onChange({ ...board, quote: e.target.value })} />
      <div className="vision-grid">
        {board.cards.map((card, i) => (
          <div key={i} className="vision-card" style={{ background: VISION_COLORS[i % VISION_COLORS.length] }}>
            <input className="vision-title" aria-label={`Card ${i + 1} title`} value={card.title} onChange={e => setCard(i, { title: e.target.value })} />
            {card.items.map((item, n) => (
              <label key={n} className="vision-item">
                <input type="checkbox" aria-label="Done" checked={item.startsWith('✔ ')}
                  onChange={e => setCard(i, { items: card.items.map((x, k) => k === n ? (e.target.checked ? `✔ ${x.replace(/^✔ /, '')}` : x.replace(/^✔ /, '')) : x) })} />
                <input value={item.replace(/^✔ /, '')} placeholder="…"
                  onChange={e => setCard(i, { items: card.items.map((x, k) => k === n ? (x.startsWith('✔ ') ? `✔ ${e.target.value}` : e.target.value) : x) })} />
              </label>
            ))}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCard(i, { items: [...card.items, ''] })}>+ line</button>
          </div>
        ))}
      </div>
    </div>
  )
}

const REFLECT_COPY: Record<'day' | 'week' | 'month', { intent: string; wins: string; lessons: string }> = {
  day: { intent: 'Today I will focus on…', wins: 'Today’s wins', lessons: 'Notes & reflections' },
  week: { intent: 'This week’s focus…', wins: 'This week’s wins', lessons: 'What I learned & what I’ll change' },
  month: { intent: 'Theme for the month…', wins: 'Month’s wins', lessons: 'Money lessons & next month’s plan' },
}

function ReflectionPage({ kind, data, onChange }: { kind: Kind; data: Reflection; onChange: (r: Reflection) => void }) {
  const copy = REFLECT_COPY[kind === 'year' ? 'month' : kind]
  const setList = (field: 'grateful' | 'wins', i: number, value: string) =>
    onChange({ ...data, [field]: data[field].map((x, n) => n === i ? value : x) })
  return (
    <div className="reflect">
      <div className="planner-banner">{kind === 'day' ? 'My Day' : kind === 'week' ? 'My Week' : 'Monthly Review'}</div>
      <div className="reflect-mood" role="group" aria-label="Mood">
        {MOODS.map(m => (
          <button key={m} type="button" aria-pressed={data.mood === m} className={data.mood === m ? 'mood active' : 'mood'}
            onClick={() => onChange({ ...data, mood: data.mood === m ? '' : m })}>{m}</button>
        ))}
      </div>
      <label className="reflect-field">{copy.intent}
        <input value={data.intention} onChange={e => onChange({ ...data, intention: e.target.value })} />
      </label>
      <section className="reflect-card gratitude">
        <h3>I am grateful for</h3>
        {data.grateful.map((g, i) => <input key={i} aria-label={`Grateful ${i + 1}`} value={g} placeholder={`${i + 1}.`} onChange={e => setList('grateful', i, e.target.value)} />)}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange({ ...data, grateful: [...data.grateful, ''] })}>+ line</button>
      </section>
      <section className="reflect-card">
        <h3>{copy.wins}</h3>
        {data.wins.map((g, i) => <input key={i} aria-label={`Win ${i + 1}`} value={g} placeholder={`${i + 1}.`} onChange={e => setList('wins', i, e.target.value)} />)}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange({ ...data, wins: [...data.wins, ''] })}>+ line</button>
      </section>
      {kind === 'day' && (
        <section className="reflect-card">
          <h3>Habits</h3>
          <div className="habits">
            {HABITS.map(h => (
              <label key={h}><input type="checkbox" checked={!!data.habits[h]} onChange={e => onChange({ ...data, habits: { ...data.habits, [h]: e.target.checked } })} /> {h}</label>
            ))}
          </div>
        </section>
      )}
      <label className="reflect-field">{copy.lessons}
        <textarea rows={5} value={data.lessons} onChange={e => onChange({ ...data, lessons: e.target.value })} />
      </label>
    </div>
  )
}

function BudgetPage({ data, onChange }: { data: MonthlyBudget; onChange: (b: MonthlyBudget) => void }) {
  const setBill = (i: number, patch: Partial<MonthlyBudget['bills'][number]>) =>
    onChange({ ...data, bills: data.bills.map((b, n) => n === i ? { ...b, ...patch } : b) })
  const setGoal = (i: number, patch: Partial<MonthlyBudget['goals'][number]>) =>
    onChange({ ...data, goals: data.goals.map((g, n) => n === i ? { ...g, ...patch } : g) })
  const field = (label: string, key: 'mainSource' | 'otherSource' | 'savingsStart' | 'savingsEnd' | 'debtStart' | 'debtEnd') => (
    <label className="budget-field">{label}
      <input inputMode="decimal" value={data[key]} onChange={e => onChange({ ...data, [key]: e.target.value })} />
    </label>
  )
  const income = num(data.mainSource) + num(data.otherSource)
  const budgeted = data.bills.reduce((s, b) => s + num(b.budget), 0)
  const spent = data.bills.reduce((s, b) => s + num(b.spent), 0)
  return (
    <div className="budget">
      <div className="planner-banner">Monthly Budget</div>
      <h3 className="budget-heading">Income</h3>
      <div className="budget-row">{field('Main source', 'mainSource')}{field('Other source', 'otherSource')}</div>
      <h3 className="budget-heading">Bills</h3>
      <div className="budget-table" role="table">
        <div className="budget-head" role="row"><span>Due</span><span>Paid</span><span>Which bill</span><span>Budget</span><span>Spent</span></div>
        {data.bills.map((b, i) => (
          <div className="budget-line" role="row" key={i}>
            <input aria-label="Date due" value={b.due} onChange={e => setBill(i, { due: e.target.value })} />
            <input type="checkbox" aria-label="Paid" checked={b.paid} onChange={e => setBill(i, { paid: e.target.checked })} />
            <input aria-label="Bill" value={b.bill} onChange={e => setBill(i, { bill: e.target.value })} />
            <input aria-label="Budget" inputMode="decimal" value={b.budget} onChange={e => setBill(i, { budget: e.target.value })} />
            <input aria-label="Spent" inputMode="decimal" value={b.spent} onChange={e => setBill(i, { spent: e.target.value })} />
          </div>
        ))}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange({ ...data, bills: [...data.bills, { due: '', paid: false, bill: '', budget: '', spent: '' }] })}>+ bill</button>
      </div>
      <p className="budget-summary">
        Income {income.toLocaleString()} · Budgeted {budgeted.toLocaleString()} · Spent {spent.toLocaleString()} · Left to budget <strong>{(income - budgeted).toLocaleString()}</strong>
      </p>
      <div className="budget-two">
        <div><h3 className="budget-heading">Savings</h3>{field('Starting balance', 'savingsStart')}{field('Ending balance', 'savingsEnd')}
          <h3 className="budget-heading">Debt</h3>{field('Starting debt', 'debtStart')}{field('Ending debt', 'debtEnd')}</div>
        <div>
          <h3 className="budget-heading">Goals</h3>
          {data.goals.map((g, i) => {
            const left = Math.max(0, num(g.total) - num(g.saved))
            return (
              <div className="goal-block" key={i}>
                <input aria-label="By when" placeholder="By when" value={g.byWhen} onChange={e => setGoal(i, { byWhen: e.target.value })} />
                <input aria-label="Saving for what" placeholder="Saving for what?" value={g.what} onChange={e => setGoal(i, { what: e.target.value })} />
                <input aria-label="Monthly goal" placeholder="Monthly goal" inputMode="decimal" value={g.monthly} onChange={e => setGoal(i, { monthly: e.target.value })} />
                <input aria-label="Total needed" placeholder="Total needed" inputMode="decimal" value={g.total} onChange={e => setGoal(i, { total: e.target.value })} />
                <input aria-label="Actual saved" placeholder="Actual saved" inputMode="decimal" value={g.saved} onChange={e => setGoal(i, { saved: e.target.value })} />
                <small>Left until goal: {left.toLocaleString()}</small>
              </div>
            )
          })}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange({ ...data, goals: [...data.goals, { byWhen: '', what: '', monthly: '', total: '', saved: '' }] })}>+ goal</button>
        </div>
      </div>
    </div>
  )
}
