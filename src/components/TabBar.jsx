import { NavLink, useLocation } from 'react-router-dom'
import Icon from './Icon'

// The family's bottom tabs, as drawn on the design canvas.
// Switching tabs replaces the page instead of stacking it, like a phone app:
// Back then leaves the inner page you came from, not every tab you tapped.
// The doctor-visit summary lives under Health (and on Home), next to her profile.
const TABS = [
  { to: '/family', icon: 'home', label: 'Home' },
  { to: '/medicines', icon: 'pill', label: 'Medicines' },
  { to: '/supplies', icon: 'box', label: 'Supplies' },
  { to: '/calendar', icon: 'calendar', label: 'Visits' },
  { to: '/health', icon: 'pulse', label: 'Health', also: ['/visit'] },
]

export default function TabBar() {
  const { pathname } = useLocation()
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map((tab) => {
        const active = pathname === tab.to || tab.also?.includes(pathname)
        return (
          <NavLink key={tab.to} to={tab.to} replace className={`tab${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined}>
            <Icon name={tab.icon} size={23} stroke={active ? 2.3 : 1.9} />
            <span>{tab.label}</span>
          </NavLink>
        )
      })}
    </nav>
  )
}
