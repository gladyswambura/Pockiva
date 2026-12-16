import { NavLink, useNavigate } from 'react-router-dom'
import { Home, Layers, MoreHorizontal, Plus, LogOut, PiggyBank, CreditCard, BookOpen, ClipboardList, Star, ArrowDownLeft, ArrowUpRight, ArrowLeftRight, Mail, HandCoins, ArrowRight, User, Settings } from 'lucide-react'
import { useT } from '@/i18n/useT'
import { BottomSheet } from './BottomSheet'
import { clearTokens } from '@/lib/api'
import { useStore } from '@/store'

// Seven primary modules; secondary tools live under Plan & History or More.
const NAV = [
  { to: '/app/',           icon: Home,           key: 'home' as const },
  { to: '/app/envelopes',  icon: Layers,         key: 'envelopes' as const },
  { to: '/app/savings',    icon: PiggyBank,      key: 'savings' as const },
  { to: '/app/loans',      icon: CreditCard,     key: 'loans' as const },
  { to: '/app/routine',    icon: ClipboardList,  key: 'routine' as const },
  { to: '/app/journal',    icon: BookOpen,       key: 'journal' as const },
  { to: '/app/plan',       icon: Star,           key: 'plan' as const },
]

// Mobile bottom bar (<768px): four daily modules, quick action, and More.
const MOBILE_NAV = [
  { to: '/app/',           icon: Home,           key: 'home' as const },
  { to: '/app/envelopes',  icon: Layers,         key: 'envelopes' as const },
  { to: '/app/savings',    icon: PiggyBank,      key: 'savings' as const },
  { to: '/app/journal',    icon: BookOpen,       key: 'journal' as const },
  { to: '/app/more',       icon: MoreHorizontal, key: 'more' as const },
]

export function BottomNav({ onPlus }: { onPlus: () => void }) {
  const t = useT()

  return (
    <>
      {/* Desktop sidebar ≥1024px: seven primary modules with labels */}
      <nav className="nav-desktop" aria-label="Main navigation">
        <div className="nav-brand">
          <img src="/logo-reversed.svg" alt="Pockiva" />
        </div>
        {NAV.map(n => <NavItem key={n.key} to={n.to} icon={n.icon} label={t.nav[n.key]} />)}
        <LogoutButton />
      </nav>

      {/* Tablet icon rail 768–1023px: seven primary modules */}
      <nav className="nav-tablet" aria-label="Main navigation">
        {NAV.map(n => <NavItem key={n.key} to={n.to} icon={n.icon} label={t.nav[n.key]} />)}
      </nav>

      {/* Mobile bottom bar <768px */}
      <nav className="nav-mobile" aria-label="Main navigation">
        {MOBILE_NAV.map(n => (
          <NavItem
            key={n.key} to={n.to} icon={n.icon}
            label={n.key === 'savings' ? t.nav.savingsShort : t.nav[n.key]}
            ariaLabel={n.key === 'savings' ? t.nav.savings : undefined}
          />
        ))}
      </nav>
      <button onClick={onPlus} aria-label="Quick actions" className="nav-create-button nav-floating-create">
        <Plus size={24} strokeWidth={2.5} />
      </button>
    </>
  )
}

function LogoutButton() {
  const navigate = useNavigate()
  const clearAuth = useStore(s => s.clearAuth)
  const handleLogout = () => {
    clearTokens()
    clearAuth()
    navigate('/', { replace: true })
  }
  return (
    <div className="nav-logout">
      <NavLink to="/app/settings" className={({ isActive }) => `nav-item${isActive ? ' nav-item--active' : ''}`} aria-label="Profile">
        <User size={22} />
        <span>Profile</span>
      </NavLink>
      <NavLink to="/app/settings" className={({ isActive }) => `nav-item${isActive ? ' nav-item--active' : ''}`} aria-label="Settings">
        <Settings size={22} />
        <span>Settings</span>
      </NavLink>
      <button onClick={handleLogout} aria-label="Sign out" className="nav-item nav-signout">
        <LogOut size={22} />
        <span>Sign out</span>
      </button>
    </div>
  )
}

function NavItem({ to, icon: Icon, label, ariaLabel }: { to: string; icon: typeof Home; label: string; ariaLabel?: string }) {
  return (
    <NavLink
      to={to}
      aria-label={ariaLabel}
      end={to === '/app/'}
      className={({ isActive }) => `nav-item${isActive ? ' nav-item--active' : ''}`}
    >
      <Icon size={22} />
      <span>{label}</span>
    </NavLink>
  )
}

// ── Quick-action sheet (centre + button) ──────────────────────

export function QuickActionSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate()

  const actions = [
    { label: 'Add income',    icon: ArrowDownLeft, color: '#16833B', bg: '#E2F1E6', to: '/app/?action=deposit' },
    { label: 'Spend',         icon: ArrowUpRight, color: '#D97706', bg: '#FBE8DC', to: '/app/?action=spend' },
    { label: 'Move money',    icon: ArrowLeftRight, color: '#2563EB', bg: '#EFF6FF', to: '/app/?action=move' },
    { label: 'New savings goal', icon: PiggyBank, color: '#16833B', bg: '#E2F1E6', to: '/app/savings?action=new-goal' },
    { label: 'New envelope',  icon: Mail,          color: '#7C3AED', bg: '#F0E9FD', to: '/app/envelopes?action=new' },
    { label: 'Record a loan', icon: HandCoins,     color: '#DB2777', bg: '#FCE7F1', to: '/app/loans?action=new' },
  ]

  return (
    <BottomSheet open={open} onClose={onClose} title="What do you want to do?">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {actions.map(a => (
          <button
            key={a.label}
            onClick={() => { navigate(a.to); onClose() }}
            className="qa-action"
          >
            <span className="qa-action__icon" style={{ background: a.bg, color: a.color }}>
              <a.icon size={20} strokeWidth={2.2} />
            </span>
            <span className="qa-action__label">{a.label}</span>
            <ArrowRight size={18} className="qa-action__arrow" />
          </button>
        ))}
      </div>
    </BottomSheet>
  )
}