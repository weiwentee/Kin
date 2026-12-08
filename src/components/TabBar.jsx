import { NavLink } from 'react-router-dom'
import Icon from './Icon'

// The family's bottom tabs, as drawn on the design canvas.
// Switching tabs replaces the page instead of stacking it, like a phone app:
// Back then leaves the inner page you came from, not every tab you tapped.
const TABS = [
  { to: '/family', icon: 'home', label: 'Home' },
  { to: '/medicines', icon: 'pill', label: 'Medicines' },
  { to: '/calendar', icon: 'calendar', label: 'Visits' },
  { to: '/visit', icon: 'clipboard', label: 'Doctor' },
]

export default function TabBar() {
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map((tab) => (
        <NavLink key={tab.to} to={tab.to} replace className="tab">
          {({ isActive }) => (
            <>
              <Icon name={tab.icon} size={23} stroke={isActive ? 2.3 : 1.9} />
              <span>{tab.label}</span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )
}
