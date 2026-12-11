import { useT } from '@/i18n/useT'
import { LoansPanel } from '@/components/panels/LoansPanel'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

export function LoansScreen() {
  const t = useT()
  const [showNew, setShowNew] = useState(false)
  const [searchParams, setSearchParams] = useSearchParams()

  // Quick action: ?action=new opens the record-loan sheet
  useEffect(() => {
    if (searchParams.get('action') === 'new') {
      setShowNew(true)
      setSearchParams({}, { replace: true })
    }
  }, [searchParams, setSearchParams])

  return (
    <div className="screen-page loans-screen">
      <header className="screen-heading">
        <div>
          <h1>{t.loans.title}</h1>
          <p>Track what you owe and pay it down steadily.</p>
        </div>
        <button
          onClick={() => setShowNew(true)}
          style={{ background: 'var(--color-primary)', color: 'var(--color-on-primary)', border: 'none', borderRadius: 12, padding: '10px 14px', fontWeight: 700, cursor: 'pointer', fontSize: 14 }}
        >
          + Record loan
        </button>
      </header>
      <LoansPanel openNewLoan={showNew} onNewLoanOpenChange={setShowNew} />
    </div>
  )
}