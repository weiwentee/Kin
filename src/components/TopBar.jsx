import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/lang'

// Header with an optional back link and a sign-out button.
// The helper also gets an ID / EN switch, so judges and family can read her screens.
export default function TopBar({ back }) {
  const { member, signOut } = useAuth()
  const { lang, setLang, t } = useLang()
  const isHelper = member?.role === 'helper'
  const say = (id, en) => (isHelper ? t(id, en) : en)

  return (
    <header className="topbar">
      {back ? (
        <Link to={back} className="link">
          ← {say('Kembali', 'Back')}
        </Link>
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
        <button className="link" onClick={signOut}>
          {say('Keluar', 'Sign out')}
        </button>
      </div>
    </header>
  )
}
