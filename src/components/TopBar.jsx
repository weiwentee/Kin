import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/lang'
import { useUnreadNotes } from '../lib/inbox'
import { actionCount, useActions } from '../lib/actions'
import Icon from './Icon'

// Back goes one step back in the app (Medicines -> Add a medicine -> Back = Medicines).
// If the page was opened directly (a link, a refresh), there is no step to go back to,
// so it goes to `fallback`, the page above it.
// React Router keeps its own position in history.state.idx: 0 means "first page of this visit".
// eslint-disable-next-line react-refresh/only-export-components
export function useBack(fallback) {
  const navigate = useNavigate()
  return () => {
    const idx = window.history.state?.idx ?? 0
    if (idx > 0) navigate(-1)
    else navigate(fallback, { replace: true })
  }
}

// Header. Inner pages: a back button (and an optional onBack to step back inside the page first).
// Home pages: the Kin name, plus sign out. The helper also gets the ID / EN switch;
// the family gets the "!" (action points: late doses, supplies to buy, visits soon)
// and the bell, which opens the helper's notes (with an unread count).
export default function TopBar({ back, onBack }) {
  const { member, signOut } = useAuth()
  const { lang, setLang, t } = useLang()
  const goBack = useBack(back ?? '/')
  const isHelper = member?.role === 'helper'
  const isFamily = member?.role === 'family'
  const unread = useUnreadNotes(isFamily ? member?.patient_id : null)
  const todo = actionCount(useActions(isFamily && !back ? member?.patient_id : null))
  const say = (id, en) => (isHelper ? t(id, en) : en)

  return (
    <header className="topbar">
      {back ? (
        <button className="back-btn" onClick={() => (onBack ? onBack() || goBack() : goBack())}>
          <Icon name="back" size={20} stroke={2.4} />
          {say('Kembali', 'Back')}
        </button>
      ) : (
        <span className="brand">Kin</span>
      )}
      <div className="topbar-right">
        {isHelper && (
          <div className="lang-switch" role="group" aria-label="Language / Bahasa">
            <button aria-pressed={lang === 'id'} onClick={() => setLang('id')}>ID</button>
            <button aria-pressed={lang === 'en'} onClick={() => setLang('en')}>EN</button>
          </div>
        )}
        {isFamily && !back && (
          <Link
            to="/actions"
            className={`icon-btn bell-btn${todo ? ' has-todo' : ''}`}
            aria-label={todo ? `Action points, ${todo} to do` : 'Action points, nothing to do'}
            title="Action points"
          >
            <Icon name="alert" size={22} />
            {todo > 0 && <span className="bell-badge todo-badge">{todo > 9 ? '9+' : todo}</span>}
          </Link>
        )}
        {isFamily && !back && (
          <Link
            to="/inbox"
            className="icon-btn bell-btn"
            aria-label={unread ? `Notes from the helper, ${unread} new` : 'Notes from the helper'}
            title="Notes from the helper"
          >
            <Icon name="bell" size={22} />
            {unread > 0 && <span className="bell-badge">{unread > 9 ? '9+' : unread}</span>}
          </Link>
        )}
        {!back && (
          <button className="icon-btn" onClick={signOut} aria-label={say('Keluar', 'Sign out')} title={say('Keluar', 'Sign out')}>
            <Icon name="logout" size={20} />
          </button>
        )}
      </div>
    </header>
  )
}
