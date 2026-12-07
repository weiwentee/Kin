import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'

// Header with an optional back link and a sign-out button.
export default function TopBar({ back }) {
  const { member, signOut } = useAuth()
  const isHelper = member?.language === 'id'

  return (
    <header className="topbar">
      {back ? (
        <Link to={back} className="link">
          ← {isHelper ? 'Kembali' : 'Back'}
        </Link>
      ) : (
        <span className="brand">Kin</span>
      )}
      <button className="link" onClick={signOut}>
        {isHelper ? 'Keluar' : 'Sign out'}
      </button>
    </header>
  )
}
