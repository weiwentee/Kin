import { Link } from 'react-router-dom'
import TopBar from '../components/TopBar'
import Icon from '../components/Icon'
import { useAuth } from '../lib/auth'
import { actionCount, useActions } from '../lib/actions'
import { todaySG } from '../lib/time'
import { whenLabel } from '../components/VisitBits'
import './Actions.css'
import { groupOf } from '../lib/supplies'

// Family: what needs doing now, opened from the "!" at the top right.
// Each line links to the page where it gets done.
export default function Actions() {
  const { member } = useAuth()
  const actions = useActions(member?.patient_id)
  const today = todaySG()
  const total = actionCount(actions)

  return (
    <main className="screen">
      <TopBar back="/family" />
      <header className="hero">
        <h1>Action points</h1>
        <p className="hero-sub">What needs you today. Tap a line to deal with it.</p>
      </header>

      {!actions && <div className="skeleton" />}

      {actions && total === 0 && (
        <div className="card actions-clear">
          <span className="actions-clear-icon"><Icon name="check" size={22} stroke={2.6} /></span>
          <span>
            <strong>Nothing needs you right now</strong>
            <span className="actions-sub">Doses are on track, supplies are stocked and there’s no visit today or tomorrow.</span>
          </span>
        </div>
      )}

      {actions?.doses.length > 0 && (
        <section className="section">
          <h2>Doses</h2>
          <ul className="list actions-list">
            {actions.doses.map(({ item, state }) => (
              <li key={item.id}>
                <Link to="/family#today" className={`card actions-row ${state === 'missed' ? 'is-bad' : 'is-warn'}`}>
                  <span className="actions-icon"><Icon name={state === 'missed' ? 'x' : 'alert'} size={20} stroke={2.4} /></span>
                  <span className="actions-text">
                    <strong>
                      {item.time_of_day.slice(0, 5)} {item.medicines.name} {item.medicines.strength ?? ''}
                    </strong>
                    <span className="actions-sub">
                      {state === 'missed' ? 'Marked not taken. Check how she is.' : 'Past due, not ticked yet. Check with the helper.'}
                    </span>
                  </span>
                  <Icon name="chevron" size={20} className="chev" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {actions?.supplies.length > 0 && (
        <section className="section">
          <h2>Supplies to buy</h2>
          <ul className="list actions-list">
            {actions.supplies.map((s) => (
              <li key={s.id}>
                <Link to={groupOf(s.kind) === 'daily' ? '/supplies?tab=daily' : '/supplies'} className={`card actions-row ${s.status === 'out' ? 'is-bad' : 'is-warn'}`}>
                  <span className="actions-icon"><Icon name="cart" size={20} /></span>
                  <span className="actions-text">
                    <strong>{s.name}</strong>
                    <span className="actions-sub">
                      {s.status === 'out'
                        ? 'Run out'
                        : s.daysLeft !== null && s.daysLeft !== undefined
                          ? `About ${Math.max(0, Math.floor(s.daysLeft))} day${Math.floor(s.daysLeft) === 1 ? '' : 's'} left`
                          : 'Running low'}
                    </span>
                  </span>
                  <Icon name="chevron" size={20} className="chev" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {actions?.visits.length > 0 && (
        <section className="section">
          <h2>Visits coming up</h2>
          <ul className="list actions-list">
            {actions.visits.map((v) => (
              <li key={v.id}>
                <Link to="/calendar" className="card actions-row">
                  <span className="actions-icon"><Icon name="calendar" size={20} /></span>
                  <span className="actions-text">
                    <strong>
                      {whenLabel(v.visit_date, today)}
                      {v.visit_time ? `, ${v.visit_time.slice(0, 5)}` : ''} · {v.kind_en}
                    </strong>
                    <span className="actions-sub">Prepare the visit summary before you go.</span>
                  </span>
                  <Icon name="chevron" size={20} className="chev" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  )
}
