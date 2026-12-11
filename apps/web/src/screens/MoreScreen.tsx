import { useNavigate } from 'react-router-dom'
import { ClipboardList, CreditCard, Clock, Settings, CircleHelp, ChevronRight, BarChart2 } from 'lucide-react'

const ITEMS = [
  { label: 'Loans',             icon: CreditCard,    to: '/app/loans',    color: '#DB2777', bg: '#FCE7F1' },
  { label: 'Income routine',    icon: ClipboardList,  to: '/app/routine',  color: '#2563EB', bg: '#EFF6FF' },
  { label: 'History',           icon: Clock,          to: '/app/history',  color: '#0F9FB5', bg: '#E0F9FC' },
  { label: 'Monthly report',    icon: BarChart2,      to: '/app/report',   color: '#16833B', bg: '#E2F1E6' },
  { label: 'Pockiva plan',      icon: ClipboardList,  to: '/app/plan',     color: '#0B2249', bg: '#E8EDF5' },
  { label: 'Settings',          icon: Settings,       to: '/app/settings', color: '#596781', bg: '#F3F5F8' },
  { label: 'Help & FAQ',        icon: CircleHelp,     to: '/#faq-title',   color: '#596781', bg: '#F3F5F8' },
]

export function MoreScreen() {
  const navigate = useNavigate()

  return (
    <div className="screen-page">
      <div className="screen-heading">
        <h1>More</h1>
      </div>

      <div className="more-list">
        {ITEMS.map(item => (
          <button
            key={item.label}
            className="more-row"
            onClick={() => navigate(item.to)}
          >
            <span className="more-row__icon" style={{ background: item.bg, color: item.color }}>
              <item.icon size={20} strokeWidth={2} />
            </span>
            <span className="more-row__label">{item.label}</span>
            <ChevronRight size={18} className="more-row__chevron" />
          </button>
        ))}

      </div>
    </div>
  )
}
