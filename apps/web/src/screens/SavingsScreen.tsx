import { useEffect, useState } from 'react'
import { Eye, EyeOff, Plus } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { SavingsPanel } from '@/components/panels/SavingsPanel'
import { GoalsScreen } from '@/screens/GoalsScreen'
import { GroupSavingsPanel } from '@/components/GroupSavingsPanel'
import { apiFetch } from '@/lib/api'
import { formatMoney } from '@/lib/money'
import { mapSummary, type SummaryApi } from '@/lib/summary'
import { useStore } from '@/store'

type SavingsTab = 'personal' | 'challenges' | 'group' | 'rules'

const tabs: { id: SavingsTab; label: string }[] = [
  { id: 'personal', label: 'Personal goals' },
  { id: 'challenges', label: 'Challenges' },
  { id: 'group', label: 'Group / Chama vaults' },
  { id: 'rules', label: 'Auto-rules' },
]

export function SavingsScreen() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { summary, setSummary } = useStore()
  const [summaryStatus, setSummaryStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [hidden, setHidden] = useState(false)
  const [newGoalRequest, setNewGoalRequest] = useState(0)
  const requestedTab = searchParams.get('tab')
  const activeTab: SavingsTab = requestedTab === 'challenges' || requestedTab === 'group' || requestedTab === 'rules'
    ? requestedTab : 'personal'

  useEffect(() => {
    let active = true
    apiFetch<SummaryApi>('/summary')
      .then(raw => { if (active) { setSummary(mapSummary(raw)); setSummaryStatus('ready') } })
      .catch(() => { if (active) setSummaryStatus('error') })
    return () => { active = false }
  }, [setSummary])

  useEffect(() => {
    if (searchParams.get('action') !== 'new-goal') return
    setHidden(false)
    setNewGoalRequest(value => value + 1)
    setSearchParams({}, { replace: true })
  }, [searchParams, setSearchParams])

  const selectTab = (tab: SavingsTab) => setSearchParams(tab === 'personal' ? {} : { tab })
  const createGoal = () => {
    setHidden(false)
    selectTab('personal')
    setNewGoalRequest(value => value + 1)
  }

  return (
    <div className="screen-page savings-screen">
      <header className="screen-heading savings-dashboard-heading">
        <div>
          <h1>Savings &amp; Goals</h1>
          <p>Make progress at your own pace.</p>
        </div>
        <button type="button" className="savings-action savings-action--primary" onClick={createGoal}>
          <Plus size={16} /> New goal
        </button>
      </header>

      <section className="savings-hero" aria-label="Savings overview">
        <div className="savings-hero__top">
          <div>
            <span>Recorded savings balance</span>
            <strong>{hidden ? '••••••' : summaryStatus === 'loading' ? 'Loading…' : summaryStatus === 'error' || !summary ? 'Unavailable' : formatMoney(summary.savingsCents)}</strong>
          </div>
          <button type="button" className="savings-hero__privacy" aria-label={hidden ? 'Show balances' : 'Hide balances'} aria-pressed={hidden} onClick={() => setHidden(value => !value)}>
            {hidden ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
        </div>
        <p>Recorded in Pockiva, excluding goal envelopes. This is not a live bank balance.</p>
        {summaryStatus === 'error' && <p role="alert">Could not load the savings overview. Reopen this page to try again.</p>}
        <div className="savings-hero__details">
          <span>Partner vault: not connected</span>
          <span>Pending sweep: unavailable</span>
          <span>Yield &amp; projections: unavailable</span>
        </div>
      </section>

      <div className="savings-dashboard-tabs" role="tablist" aria-label="Savings and goals">
        {tabs.map(tab => (
          <button key={tab.id} type="button" role="tab" aria-selected={activeTab === tab.id}
            className={activeTab === tab.id ? 'is-active' : ''} onClick={() => selectTab(tab.id)}>
            {tab.label}
          </button>
        ))}
      </div>

      {hidden ? (
        <div className="savings-dashboard-notice">Savings details are hidden. Use the eye button to show them.</div>
      ) : activeTab === 'personal' ? (
        <>
          <SavingsPanel newGoalRequest={newGoalRequest} onNewGoalHandled={() => setNewGoalRequest(0)} />
          <GoalsScreen embedded />
        </>
      ) : activeTab === 'group' ? (
        <GroupSavingsPanel />
      ) : activeTab === 'challenges' ? (
        <section className="savings-dashboard-notice">
          <h2>Savings challenges</h2>
          <p>52-Week, 100-Day Mia Kwa Mia and No-Spend Weekend challenges are not available yet. Challenge progress and streaks are not tracked.</p>
        </section>
      ) : (
        <section className="savings-dashboard-notice">
          <h2>Automatic savings rules</h2>
          <p>Round-ups, spending triggers, payday splits and safe-autosave are not connected. Pockiva will not move money automatically.</p>
        </section>
      )}
    </div>
  )
}
