import { Link } from 'react-router-dom'
import TopBar from '../components/TopBar'
import { useAuth } from '../lib/auth'

export default function FamilyHome() {
  const { member } = useAuth()
  const name = member?.patients?.display_name ?? 'Ah Ma'

  return (
    <main className="screen">
      <TopBar />
      <h1>{name}</h1>
      <p className="muted">Did she take it? (coming in feat/family-view)</p>

      <div className="stack">
        <Link to="/setup" className="btn">Add a medicine</Link>
        <Link to="/visit" className="btn btn-secondary">Prepare for doctor visit</Link>
      </div>
    </main>
  )
}
