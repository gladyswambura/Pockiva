import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowDownToLine, ArrowLeftRight, ArrowUpRight, Banknote, Bell, BarChart3,
  Check, ChevronRight, CircleHelp, House, Layers, Plus, Search, ShoppingCart,
  Undo2, Wallet, X,
} from 'lucide-react'
import { MoneyText } from '@/components/MoneyText'
import { ProgressBar } from '@/components/ProgressBar'
import { BrandWordmark } from '@/components/BrandWordmark'
import { envelopeColors } from '@/lib/tokens'

interface DemoEnvelope {
  id: string
  name: string
  group: string
  color: string
  icon: typeof House
  plan: number
  balance: number
}

interface DemoEntry {
  id: string
  label: string
  amount: number
  direction: 'in' | 'out' | 'move'
  envelopeId?: string
  note: string
  time: string
}

type DemoTab = 'home' | 'envelopes' | 'history' | 'money' | 'more'
type DemoAction = 'spend' | 'income' | 'move' | 'fill' | null
type DemoStep = 'spend' | 'move' | 'income' | 'history' | 'plus' | 'balance'
type PlusFeature = 'Goals' | 'Reports' | 'Reminders'

const INITIAL_ENVELOPES: DemoEnvelope[] = [
  { id: 'rent', name: 'Rent', group: 'Essentials', color: envelopeColors[0], icon: House, plan: 1_400_000, balance: 1_400_000 },
  { id: 'food', name: 'Food', group: 'Essentials', color: envelopeColors[7], icon: ShoppingCart, plan: 900_000, balance: 765_000 },
  { id: 'transport', name: 'Transport', group: 'Essentials', color: envelopeColors[5], icon: ArrowLeftRight, plan: 450_000, balance: 400_000 },
  { id: 'utilities', name: 'Utilities', group: 'Essentials', color: envelopeColors[2], icon: Banknote, plan: 300_000, balance: 300_000 },
  { id: 'school', name: 'School fees', group: 'Family', color: envelopeColors[11], icon: Layers, plan: 400_000, balance: 400_000 },
  { id: 'savings', name: 'Savings', group: 'Goals', color: envelopeColors[4], icon: Wallet, plan: 500_000, balance: 500_000 },
  { id: 'family', name: 'Family', group: 'Family', color: envelopeColors[3], icon: House, plan: 300_000, balance: 300_000 },
  { id: 'phone', name: 'Phone and airtime', group: 'Personal', color: envelopeColors[6], icon: CircleHelp, plan: 150_000, balance: 120_000 },
  { id: 'personal', name: 'Personal', group: 'Personal', color: envelopeColors[8], icon: ShoppingCart, plan: 300_000, balance: 300_000 },
  { id: 'emergency', name: 'Emergencies', group: 'Savings', color: envelopeColors[9], icon: Banknote, plan: 300_000, balance: 300_000 },
]

const INITIAL_ENTRIES: DemoEntry[] = [
  { id: 'seed-food', label: 'Spend', amount: 135_000, direction: 'out', envelopeId: 'food', note: 'Vegetables, market', time: 'Today' },
  { id: 'seed-transport', label: 'Spend', amount: 50_000, direction: 'out', envelopeId: 'transport', note: 'Matatu fare', time: 'Today' },
  { id: 'seed-airtime', label: 'Spend', amount: 30_000, direction: 'out', envelopeId: 'phone', note: 'Airtime', time: 'Today' },
  { id: 'seed-income', label: 'Income', amount: 5_000_000, direction: 'in', note: 'Monthly income', time: 'Today' },
]

const STEP_COPY: Record<DemoStep, string> = {
  spend: 'Spend KES 500 from Food',
  move: 'Move money between envelopes',
  income: 'Add income, then fill your envelopes',
  history: 'Search History for “airtime”',
  plus: 'Open a Plus feature preview',
  balance: 'Check your bank balance',
}

function formatKes(cents: number) {
  return `KES ${(Math.abs(cents) / 100).toLocaleString('en-KE', { maximumFractionDigits: 0 })}`
}

function formatSignedKes(cents: number) {
  return `${cents > 0 ? '+' : cents < 0 ? '−' : ''}${formatKes(cents)}`
}

function inputToCents(value: string) {
  const amount = Number(value)
  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) : 0
}

function makeEntry(label: string, amount: number, direction: DemoEntry['direction'], note: string, envelopeId?: string): DemoEntry {
  return {
    id: crypto.randomUUID(),
    label,
    amount,
    direction,
    note,
    envelopeId,
    time: new Date().toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' }),
  }
}

export function DemoScreen() {
  const navigate = useNavigate()
  const [tab, setTab] = useState<DemoTab>('home')
  const [envelopes, setEnvelopes] = useState(INITIAL_ENVELOPES)
  const [walletCents, setWalletCents] = useState(0)
  const [entries, setEntries] = useState(INITIAL_ENTRIES)
  const [activeEnvelopeId, setActiveEnvelopeId] = useState<string | null>(null)
  const [action, setAction] = useState<DemoAction>(null)
  const [amount, setAmount] = useState('500')
  const [note, setNote] = useState('')
  const [fromEnvelopeId, setFromEnvelopeId] = useState('food')
  const [toEnvelopeId, setToEnvelopeId] = useState('transport')
  const [actionError, setActionError] = useState('')
  const [search, setSearch] = useState('')
  const [bankInput, setBankInput] = useState('')
  const [balanceChecked, setBalanceChecked] = useState(false)
  const [balanceError, setBalanceError] = useState('')
  const [selectedFeature, setSelectedFeature] = useState<PlusFeature | null>(null)
  const [completedSteps, setCompletedSteps] = useState<DemoStep[]>([])
  const [conversionOpen, setConversionOpen] = useState(false)
  const [conversionDismissed, setConversionDismissed] = useState(false)
  const [toast, setToast] = useState<{ message: string; action?: 'undo' | 'fill' } | null>(null)
  const [undoEntry, setUndoEntry] = useState<{ entryId: string; envelopeId: string; amount: number } | null>(null)
  const toastTimer = useRef<number | undefined>(undefined)

  const allocatedCents = useMemo(
    () => envelopes.reduce((sum, envelope) => sum + envelope.balance, 0),
    [envelopes],
  )
  const totalCents = allocatedCents + walletCents
  const activeEnvelope = envelopes.find(envelope => envelope.id === activeEnvelopeId) ?? null
  const fillPreview = useMemo(() => {
    let remaining = walletCents
    return envelopes.map(envelope => {
      const need = Math.max(0, envelope.plan - envelope.balance)
      const fill = Math.min(need, remaining)
      remaining -= fill
      return { id: envelope.id, name: envelope.name, fill, need: need - fill }
    })
  }, [envelopes, walletCents])

  const matchingEntries = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return entries
    return entries.filter(entry => {
      const envelopeName = envelopes.find(envelope => envelope.id === entry.envelopeId)?.name ?? ''
      return `${entry.label} ${entry.note} ${envelopeName}`.toLowerCase().includes(term)
    })
  }, [entries, envelopes, search])

  const searchedSpendCents = matchingEntries
    .filter(entry => entry.direction === 'out')
    .reduce((sum, entry) => sum + entry.amount, 0)

  useEffect(() => {
    if (completedSteps.length >= 3 && !conversionDismissed) setConversionOpen(true)
  }, [completedSteps.length, conversionDismissed])

  useEffect(() => () => window.clearTimeout(toastTimer.current), [])

  const markStep = (step: DemoStep) => {
    setCompletedSteps(previous => previous.includes(step) ? previous : [...previous, step])
  }

  const showToast = (message: string, nextAction?: 'undo' | 'fill') => {
    window.clearTimeout(toastTimer.current)
    setToast({ message, action: nextAction })
    toastTimer.current = window.setTimeout(() => setToast(null), 4200)
  }

  const openAction = (nextAction: Exclude<DemoAction, null>) => {
    setAction(nextAction)
    setActionError('')
    setNote('')
    setAmount(nextAction === 'income' ? '5000' : nextAction === 'fill' ? '' : '500')
    if (nextAction === 'move') {
      const source = activeEnvelopeId ?? 'food'
      setFromEnvelopeId(source)
      setToEnvelopeId(source === 'transport' ? 'food' : 'transport')
    }
  }

  const openSuggestedStep = (step: DemoStep) => {
    if (step === 'spend') {
      setTab('envelopes')
      setActiveEnvelopeId('food')
    } else if (step === 'move') {
      openAction('move')
    } else if (step === 'income') {
      setTab('money')
      openAction('income')
    } else if (step === 'history') {
      setTab('history')
    } else if (step === 'plus') {
      setTab('more')
      setSelectedFeature(null)
    } else {
      setTab('money')
    }
  }

  const updateHistorySearch = (value: string) => {
    setSearch(value)
    const term = value.trim().toLowerCase()
    if (term && entries.some(entry => {
      const envelopeName = envelopes.find(envelope => envelope.id === entry.envelopeId)?.name ?? ''
      return `${entry.label} ${entry.note} ${envelopeName}`.toLowerCase().includes(term)
    })) markStep('history')
  }

  const saveAction = () => {
    const cents = inputToCents(amount)
    if (cents <= 0) {
      setActionError('Enter an amount greater than zero.')
      return
    }

    if (action === 'income') {
      const entry = makeEntry('Income', cents, 'in', note.trim() || 'Added income')
      setWalletCents(value => value + cents)
      setEntries(previous => [entry, ...previous])
      setAction(null)
      showToast(`${formatKes(cents)} added to Unallocated.`, 'fill')
      return
    }

    if (action === 'spend') {
      const target = envelopes.find(envelope => envelope.id === activeEnvelopeId)
      if (!target) {
        setActionError('Choose an envelope first.')
        return
      }
      if (cents > target.balance) {
        setActionError(`Only ${formatKes(target.balance)} left in ${target.name}. Nothing was saved.`)
        return
      }
      if (!note.trim()) {
        setActionError('Add a short note so you can remember what this was for.')
        return
      }
      const entry = makeEntry('Spend', cents, 'out', note.trim(), target.id)
      setEnvelopes(previous => previous.map(envelope =>
        envelope.id === target.id ? { ...envelope, balance: envelope.balance - cents } : envelope,
      ))
      setEntries(previous => [entry, ...previous])
      setUndoEntry({ entryId: entry.id, envelopeId: target.id, amount: cents })
      markStep('spend')
      setAction(null)
      showToast(`${formatKes(cents)} spent from ${target.name}.`, 'undo')
      return
    }

    if (action === 'move') {
      const source = envelopes.find(envelope => envelope.id === fromEnvelopeId)
      const destination = envelopes.find(envelope => envelope.id === toEnvelopeId)
      if (!source || !destination || source.id === destination.id) {
        setActionError('Choose two different envelopes.')
        return
      }
      if (cents > source.balance) {
        setActionError(`Only ${formatKes(source.balance)} left in ${source.name}. Nothing was moved.`)
        return
      }
      setEnvelopes(previous => previous.map(envelope => {
        if (envelope.id === source.id) return { ...envelope, balance: envelope.balance - cents }
        if (envelope.id === destination.id) return { ...envelope, balance: envelope.balance + cents }
        return envelope
      }))
      const entry = makeEntry('Move', cents, 'move', note.trim() || `${source.name} to ${destination.name}`, destination.id)
      setEntries(previous => [entry, ...previous])
      markStep('move')
      setAction(null)
      showToast(`${formatKes(cents)} moved to ${destination.name}.`)
    }
  }

  const applyFill = () => {
    const totalFilled = fillPreview.reduce((sum, item) => sum + item.fill, 0)
    if (!totalFilled) {
      setActionError(walletCents > 0 ? 'Your envelopes already match their plan.' : 'Add income before filling your envelopes.')
      return
    }
    setEnvelopes(previous => previous.map(envelope => {
      const allocation = fillPreview.find(item => item.id === envelope.id)?.fill ?? 0
      return allocation ? { ...envelope, balance: envelope.balance + allocation } : envelope
    }))
    setWalletCents(value => value - totalFilled)
    const entry = makeEntry('Filled envelopes', totalFilled, 'move', 'Plan allocation')
    setEntries(previous => [entry, ...previous])
    markStep('income')
    setAction(null)
    showToast(`${formatKes(totalFilled)} added to your envelopes.`)
  }

  const undoLastSpend = () => {
    if (!undoEntry) return
    setEnvelopes(previous => previous.map(envelope =>
      envelope.id === undoEntry.envelopeId ? { ...envelope, balance: envelope.balance + undoEntry.amount } : envelope,
    ))
    setEntries(previous => previous.filter(entry => entry.id !== undoEntry.entryId))
    setUndoEntry(null)
    setToast(null)
    window.clearTimeout(toastTimer.current)
  }

  const openFeature = (feature: PlusFeature) => {
    setSelectedFeature(feature)
    markStep('plus')
  }

  const steps: DemoStep[] = ['spend', 'move', 'income', 'history', 'plus', 'balance']
  const nextStep = steps.find(step => !completedSteps.includes(step))

  const startFree = () => navigate('/welcome')
  const exitDemo = () => navigate('/')
  const tabs: { id: DemoTab; label: string; icon: typeof House }[] = [
    { id: 'home', label: 'Home', icon: House },
    { id: 'envelopes', label: 'Envelopes', icon: Layers },
    { id: 'history', label: 'History', icon: ArrowLeftRight },
    { id: 'money', label: 'Money', icon: Wallet },
    { id: 'more', label: 'More', icon: CircleHelp },
  ]

  return (
    <main className="demo-app">
      <div className="demo-banner">
        <p><strong>You&apos;re trying a demo.</strong> Nothing is saved.</p>
        <div>
          <button className="demo-banner-start" onClick={startFree}>Get started, 7 days free</button>
          <button className="demo-banner-exit" onClick={exitDemo}>Exit demo</button>
        </div>
      </div>

      <header className="demo-topbar">
        <button className="demo-back" onClick={exitDemo} aria-label="Exit demo and return to Pockiva landing">
          <ArrowLeftRight size={17} /> <span>Exit demo</span>
        </button>
        <BrandWordmark className="demo-wordmark" />
        <button className="demo-cta" onClick={startFree}>Get started, 7 days free <ChevronRight size={16} /></button>
      </header>

      <nav className="demo-nav" aria-label="Demo navigation">
        <div className="demo-nav-brand">Pockiva Preview</div>
        {tabs.map(item => {
          const Icon = item.icon
          return (
            <button
              key={item.id}
              className={tab === item.id ? 'active' : ''}
              aria-current={tab === item.id ? 'page' : undefined}
              onClick={() => { setTab(item.id); setActiveEnvelopeId(null) }}
            >
              <Icon size={20} /><span>{item.label}</span>
            </button>
          )
        })}
        <button className="demo-nav-plus" onClick={() => openAction('income')} aria-label="Add income">
          <Plus size={23} /><span className="demo-nav-plus-label">Add income</span>
        </button>
      </nav>

      <div className="demo-main">
        <section className="demo-welcome">
          <div>
            <span className="demo-eyebrow">AMINA&apos;S SAMPLE PLAN</span>
            <h1>{tab === 'home' ? 'Your money, with a plan.' : tab === 'envelopes' ? 'Every shilling has a place.' : tab === 'history' ? 'See where it went.' : tab === 'money' ? 'Your money at a glance.' : 'Plan a little further.'}</h1>
            <p>This sample stays in your browser. Refresh to start over.</p>
          </div>
        </section>

        <section className="demo-summary" aria-label="Amina's sample plan summary">
          <article className="demo-total"><span>Pockiva balance</span><MoneyText cents={totalCents} size="xl" /><small>Unallocated + envelopes</small></article>
          <article><span>Monthly income</span><MoneyText cents={5_000_000} size="lg" /></article>
          <article><span>Unallocated</span><MoneyText cents={walletCents} size="lg" /></article>
          <article><span>In envelopes</span><MoneyText cents={allocatedCents} size="lg" /></article>
        </section>

        <div className="demo-content-layout">
          <section className="demo-primary-column">
            {tab === 'home' && (
              <div className="demo-home-content">
                <article className="demo-greeting-card">
                  <span className="demo-eyebrow">GOOD MORNING</span>
                  <h2>Hi, Amina</h2>
                  <p>Your KES 50,000 income has a place in your plan.</p>
                  <button onClick={() => openAction('income')}><Plus size={16} /> Add income</button>
                </article>
                <div className="demo-home-panels">
                  <article className="demo-feature-card">
                    <div className="demo-card-heading"><Layers size={18} /><strong>School fees goal</strong></div>
                    <p>KES 40,000 of KES 50,000</p>
                    <ProgressBar value={80} color="#C99A45" />
                    <small>80% of the way there</small>
                  </article>
                  <article className="demo-feature-card">
                    <div className="demo-card-heading"><Banknote size={18} /><strong>Family loan</strong></div>
                    <p>KES 12,000 left to repay</p>
                    <small>Sample loan · nothing is connected</small>
                  </article>
                </div>
                <div className="demo-section-heading">
                  <div><span className="demo-eyebrow">YOUR PLAN</span><h2>Starter envelopes</h2></div>
                  <button className="demo-text-button" onClick={() => setTab('envelopes')}>See all 10 <ChevronRight size={15} /></button>
                </div>
                <div className="demo-home-envelope-list">
                  {envelopes.slice(0, 4).map(envelope => (
                    <button className="demo-home-envelope" key={envelope.id} onClick={() => { setActiveEnvelopeId(envelope.id); setTab('envelopes') }}>
                      <span className="demo-home-envelope-dot" style={{ backgroundColor: envelope.color }} />
                      <span>{envelope.name}</span>
                      <strong>{formatKes(envelope.balance)}</strong>
                      <ChevronRight size={16} />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {tab === 'envelopes' && (
              <div className="demo-envelope-section">
                {activeEnvelope ? (
                  <div className="demo-envelope-detail">
                    <button className="demo-text-button" onClick={() => setActiveEnvelopeId(null)}><ArrowLeftRight size={15} /> All envelopes</button>
                    <div className="demo-detail-heading">
                      <span className="demo-detail-icon" style={{ color: activeEnvelope.color, background: `color-mix(in srgb, ${activeEnvelope.color} 14%, white)` }}>
                        {(() => { const Icon = activeEnvelope.icon; return <Icon size={22} /> })()}
                      </span>
                      <div><span className="demo-eyebrow">{activeEnvelope.group}</span><h2>{activeEnvelope.name}</h2></div>
                      <strong>{formatKes(activeEnvelope.balance)}</strong>
                    </div>
                    <p className="demo-detail-plan">KES {(activeEnvelope.plan / 100).toLocaleString('en-KE')} planned this month</p>
                    <ProgressBar value={Math.min(100, activeEnvelope.balance / activeEnvelope.plan * 100)} color={activeEnvelope.color} />
                    <div className="demo-detail-actions">
                      <button className="demo-button-primary" onClick={() => openAction('spend')}><ShoppingCart size={17} /> Spend</button>
                      <button className="demo-button-secondary" onClick={() => { setFromEnvelopeId(activeEnvelope.id); openAction('move') }}><ArrowLeftRight size={17} /> Move money</button>
                    </div>
                    <h3>Activity</h3>
                    <DemoEntryList entries={entries.filter(entry => entry.envelopeId === activeEnvelope.id)} envelopes={envelopes} />
                  </div>
                ) : (
                  <>
                    <div className="demo-section-heading"><div><span className="demo-eyebrow">KES 50,000 PLANNED</span><h2>10 Starter envelopes</h2></div></div>
                    <div className="demo-envelope-grid">
                      {envelopes.map(envelope => {
                        const Icon = envelope.icon
                        const progress = envelope.plan ? envelope.balance / envelope.plan * 100 : 0
                        return (
                          <article className="demo-envelope-card" key={envelope.id} style={{ borderLeftColor: envelope.color }}>
                            <div className="demo-envelope-icon" style={{ color: envelope.color, background: `color-mix(in srgb, ${envelope.color} 14%, white)` }}><Icon size={20} /></div>
                            <div className="demo-envelope-info">
                              <strong>{envelope.name}</strong>
                              <small>{formatKes(envelope.balance)} left · {formatKes(envelope.plan)} planned</small>
                              <ProgressBar value={progress} color={envelope.color} />
                            </div>
                            <button className="demo-envelope-open" onClick={() => setActiveEnvelopeId(envelope.id)} aria-label={`Open ${envelope.name}`}>Open</button>
                            <button className="demo-envelope-spend" onClick={() => { setActiveEnvelopeId(envelope.id); openAction('spend') }}>Spend</button>
                          </article>
                        )
                      })}
                    </div>
                  </>
                )}
              </div>
            )}

            {tab === 'history' && (
              <section className="demo-history">
                <div className="demo-section-heading"><div><span className="demo-eyebrow">SAMPLE ACTIVITY</span><h2>History</h2></div></div>
                <label className="demo-search">
                  <Search size={18} />
                  <input value={search} onChange={event => updateHistorySearch(event.target.value)} placeholder="Search a note, e.g. airtime" aria-label="Search transaction notes" />
                  {search && <button onClick={() => setSearch('')} aria-label="Clear search"><X size={16} /></button>}
                </label>
                {search.trim() && <p className="demo-search-total">Matching spends: <strong>{formatKes(searchedSpendCents)}</strong></p>}
                <DemoEntryList entries={matchingEntries} envelopes={envelopes} />
                {!matchingEntries.length && <p className="demo-empty">No sample activity matches that search.</p>}
              </section>
            )}

            {tab === 'money' && (
              <section className="demo-money-page">
                <div className="demo-section-heading"><div><span className="demo-eyebrow">INCOME AND BALANCE</span><h2>Money</h2></div></div>
                <article className="demo-money-card">
                  <div className="demo-card-heading"><Wallet size={19} /><strong>Unallocated</strong></div>
                  <MoneyText cents={walletCents} size="xl" />
                  <p>Income waits here until you give it a place.</p>
                  <div className="demo-detail-actions">
                    <button className="demo-button-primary" onClick={() => openAction('income')}><Plus size={17} /> Add income</button>
                    <button className="demo-button-secondary" onClick={() => openAction('fill')}>Fill my envelopes</button>
                  </div>
                </article>
                <article className="demo-money-card demo-check-balance">
                  <div className="demo-card-heading"><Banknote size={19} /><strong>Check my balance</strong></div>
                  <p>Compare what your bank shows with the money in this plan.</p>
                  <label>Bank balance in KES
                    <input type="number" min="0" step="0.01" value={bankInput} onChange={event => { setBankInput(event.target.value); setBalanceChecked(false); setBalanceError('') }} placeholder="e.g. 47,850" />
                  </label>
                  <button className="demo-button-primary" onClick={() => {
                    if (!bankInput.trim() || !Number.isFinite(Number(bankInput)) || Number(bankInput) < 0) {
                      setBalanceError('Enter the balance shown by your bank.')
                      return
                    }
                    setBalanceChecked(true)
                    markStep('balance')
                  }}>Compare balances</button>
                  {balanceError && <p className="demo-action-error" role="alert">{balanceError}</p>}
                  {balanceChecked && (
                    <p className="demo-balance-result">
                      Difference: <strong>{formatSignedKes(inputToCents(bankInput) - totalCents)}</strong>
                      {inputToCents(bankInput) === totalCents ? ' — your balances match.' : ' — compare your recent activity.'}
                    </p>
                  )}
                </article>
                <article className="demo-money-card">
                  <div className="demo-card-heading"><Banknote size={19} /><strong>Sample family loan</strong></div>
                  <p>KES 12,000 left to repay</p>
                  <small>Preview only. No payment is made.</small>
                </article>
              </section>
            )}

            {tab === 'more' && (
              <section className="demo-plus-page">
                {selectedFeature ? (
                  <div className="demo-plus-preview">
                    <button className="demo-text-button" onClick={() => setSelectedFeature(null)}><ArrowLeftRight size={15} /> Plus previews</button>
                    <span className="demo-plus-tag">PLUS</span>
                    <h2>{selectedFeature}</h2>
                    <p>This sample preview shows how {selectedFeature.toLowerCase()} can help you plan further.</p>
                    {selectedFeature === 'Goals' && <article className="demo-feature-card"><strong>School fees</strong><p>KES 40,000 of KES 50,000</p><ProgressBar value={80} color="#C99A45" /><small>80% complete</small></article>}
                    {selectedFeature === 'Reports' && <article className="demo-feature-card"><strong>Planned vs spent</strong><p>Food · KES 9,000 planned · KES 1,350 spent</p><ProgressBar value={15} color="#176B45" /></article>}
                    {selectedFeature === 'Reminders' && <article className="demo-feature-card"><strong>Monthly planning reminder</strong><p>Choose when you want a gentle reminder to review your plan.</p></article>}
                    <div className="demo-plus-cta"><p>Included in Plus. Try it free for 7 days.</p><button className="demo-button-primary" onClick={startFree}>Get started, 7 days free <ArrowUpRight size={16} /></button></div>
                  </div>
                ) : (
                  <>
                    <div className="demo-section-heading"><div><span className="demo-eyebrow">ON YOUR SIDE</span><h2>Plan a little further</h2></div></div>
                    <p className="demo-more-intro">Explore sample previews. They won&apos;t change or save your demo plan.</p>
                    <div className="demo-plus-grid">
                      <button className="demo-plus-feature" onClick={() => openFeature('Goals')}><Layers size={22} /><span><strong>Goals</strong><small>See progress toward what matters.</small></span><span className="demo-plus-tag">PLUS</span></button>
                      <button className="demo-plus-feature" onClick={() => openFeature('Reports')}><BarChart3 size={22} /><span><strong>Reports</strong><small>Compare planned and spent.</small></span><span className="demo-plus-tag">PLUS</span></button>
                      <button className="demo-plus-feature" onClick={() => openFeature('Reminders')}><Bell size={22} /><span><strong>Reminders</strong><small>Make room for regular check-ins.</small></span><span className="demo-plus-tag">PLUS</span></button>
                    </div>
                  </>
                )}
              </section>
            )}
          </section>

          <aside className="demo-try-panel">
            <div className="demo-try-heading"><span className="demo-try-icon"><Check size={18} /></span><div><span className="demo-eyebrow">TRY THIS</span><strong>{nextStep ? STEP_COPY[nextStep] : 'You explored the essentials.'}</strong></div></div>
            <p>{nextStep ? 'You can try the steps in any order. Your sample changes stay on this page.' : 'Explore any screen, or make this plan yours.'}</p>
            {nextStep && <button className="demo-button-primary" onClick={() => openSuggestedStep(nextStep)}>Show me <ChevronRight size={16} /></button>}
            <div className="demo-step-list">
              {steps.map(step => (
                <div className={completedSteps.includes(step) ? 'demo-step demo-step--done' : 'demo-step'} key={step}>
                  <span>{completedSteps.includes(step) ? <Check size={13} /> : <span />}</span>{STEP_COPY[step]}
                </div>
              ))}
            </div>
            <button className="demo-try-start" onClick={startFree}>Make it yours · 7 days free</button>
          </aside>
        </div>
      </div>

      <div className="demo-footer-note">Today, you record things yourself. Demo data is temporary and never saved.</div>

      {action && (
        <div className="demo-modal-scrim" role="presentation" onClick={() => setAction(null)}>
          <section className="demo-action-panel" role="dialog" aria-modal="true" aria-labelledby="demo-action-title" onClick={event => event.stopPropagation()}>
            <button className="demo-close" onClick={() => setAction(null)} aria-label="Close"><X size={20} /></button>
            <h2 id="demo-action-title">{action === 'spend' ? `Spend from ${activeEnvelope?.name ?? 'an envelope'}` : action === 'income' ? 'Add income' : action === 'move' ? 'Move money' : 'Fill my envelopes'}</h2>
            <p>Changes stay in this browser demo only.</p>
            {action === 'fill' ? (
              <>
                <div className="demo-fill-preview">
                  {fillPreview.map(item => (
                    <div key={item.id}>
                      <span>{item.name}</span>
                      <strong>{item.fill ? `+${formatKes(item.fill)}` : item.need ? `Needs ${formatKes(item.need)}` : 'On plan'}</strong>
                    </div>
                  ))}
                  <div className="demo-fill-total"><span>Unallocated left</span><strong>{formatKes(walletCents - fillPreview.reduce((sum, item) => sum + item.fill, 0))}</strong></div>
                </div>
                {actionError && <p className="demo-action-error" role="alert">{actionError}</p>}
                <button className="demo-button-primary demo-action-submit" onClick={applyFill}>Apply fill</button>
              </>
            ) : (
              <>
                {action === 'move' && (
                  <div className="demo-move-fields">
                    <label>From<select value={fromEnvelopeId} onChange={event => setFromEnvelopeId(event.target.value)}>{envelopes.map(envelope => <option key={envelope.id} value={envelope.id}>{envelope.name} · {formatKes(envelope.balance)}</option>)}</select></label>
                    <label>To<select value={toEnvelopeId} onChange={event => setToEnvelopeId(event.target.value)}>{envelopes.map(envelope => <option key={envelope.id} value={envelope.id}>{envelope.name}</option>)}</select></label>
                  </div>
                )}
                <label className="demo-action-label">Amount in KES<input type="number" min="0.01" step="0.01" value={amount} onChange={event => setAmount(event.target.value)} autoFocus /></label>
                {action !== 'income' && <label className="demo-action-label">Note<input value={note} onChange={event => setNote(event.target.value)} placeholder={action === 'spend' ? 'e.g. Vegetables, market' : 'Optional note'} /></label>}
                {actionError && <p className="demo-action-error" role="alert">{actionError}</p>}
                <button className="demo-button-primary demo-action-submit" onClick={saveAction}>{action === 'income' ? 'Add income' : action === 'spend' ? 'Save spend' : 'Move money'}</button>
              </>
            )}
          </section>
        </div>
      )}

      {toast && (
        <div className="demo-toast" role="status">
          <span>{toast.message}</span>
          {toast.action === 'undo' && <button onClick={undoLastSpend}><Undo2 size={15} /> Undo</button>}
          {toast.action === 'fill' && <button onClick={() => openAction('fill')}>Fill my envelopes <ChevronRight size={15} /></button>}
        </div>
      )}

      {conversionOpen && (
        <div className="demo-modal-scrim demo-conversion-scrim" role="presentation">
          <section className="demo-conversion-card" role="dialog" aria-modal="true" aria-labelledby="demo-conversion-title">
            <button className="demo-close" onClick={() => { setConversionOpen(false); setConversionDismissed(true) }} aria-label="Keep exploring"><X size={20} /></button>
            <span className="demo-eyebrow">YOU&apos;RE GETTING THE HANG OF IT</span>
            <h2 id="demo-conversion-title">Like it? Make it yours.</h2>
            <p>Start your own private plan. No demo data carries over.</p>
            <div className="demo-conversion-actions">
              <button className="demo-button-primary" onClick={startFree}>Get started, 7 days free</button>
              <button className="demo-button-secondary" onClick={() => { setConversionOpen(false); setConversionDismissed(true) }}>Keep exploring</button>
            </div>
          </section>
        </div>
      )}
    </main>
  )
}

function DemoEntryList({ entries, envelopes }: { entries: DemoEntry[]; envelopes: DemoEnvelope[] }) {
  if (!entries.length) return <p className="demo-empty">No activity yet. Try spending from an envelope.</p>
  return (
    <div className="demo-entry-list">
      {entries.map(entry => {
        const envelopeName = envelopes.find(envelope => envelope.id === entry.envelopeId)?.name
        return (
          <article className="demo-entry" key={entry.id}>
            <span className={`demo-entry-icon demo-entry-icon--${entry.direction}`}>
              {entry.direction === 'in' ? <ArrowDownToLine size={17} /> : entry.direction === 'out' ? <ShoppingCart size={17} /> : <ArrowLeftRight size={17} />}
            </span>
            <div><strong>{entry.note || entry.label}</strong><small>{entry.label}{envelopeName ? ` · ${envelopeName}` : ''} · {entry.time}</small></div>
            <b className={`demo-entry-amount demo-entry-amount--${entry.direction}`}>{entry.direction === 'in' ? '+' : entry.direction === 'out' ? '−' : ''}{formatKes(entry.amount)}</b>
          </article>
        )
      })}
    </div>
  )
}
