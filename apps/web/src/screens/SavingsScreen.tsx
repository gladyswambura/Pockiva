import { useT } from '@/i18n/useT'
import { SavingsPanel } from '@/components/panels/SavingsPanel'
import { GoalsScreen } from '@/screens/GoalsScreen'
import { GroupSavingsPanel } from '@/components/GroupSavingsPanel'
import { useSearchParams } from 'react-router-dom'

export function SavingsScreen() {
  const t = useT()
  const [searchParams, setSearchParams] = useSearchParams()
  const activeTab = searchParams.get('tab') === 'goals' ? 'goals' : searchParams.get('tab') === 'group' ? 'group' : 'savings'

  const selectTab = (tab: 'savings' | 'goals' | 'group') => {
    setSearchParams(tab === 'savings' ? {} : { tab })
  }

  return (
    <div className="screen-page savings-screen">
      <header className="screen-heading">
        <div>
          <h1>{t.savings.title}</h1>
          <p>Track ledger-funded savings and personal goals in one place.</p>
        </div>
      </header>
      <div className="filter-pills" role="tablist" aria-label="Savings and goals">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'savings'}
          className={`filter-pill${activeTab === 'savings' ? ' filter-pill--active' : ''}`}
          onClick={() => selectTab('savings')}
        >
          Savings
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'goals'}
          className={`filter-pill${activeTab === 'goals' ? ' filter-pill--active' : ''}`}
          onClick={() => selectTab('goals')}
        >
          Personal goals
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'group'}
          className={`filter-pill${activeTab === 'group' ? ' filter-pill--active' : ''}`}
          onClick={() => selectTab('group')}
        >
          Group savings
        </button>
      </div>
      {activeTab === 'savings' ? <SavingsPanel /> : activeTab === 'goals' ? <GoalsScreen embedded /> : <GroupSavingsPanel />}
    </div>
  )
}