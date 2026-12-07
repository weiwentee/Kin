import { Navigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'

function Loading() {
  return (
    <main className="screen">
      <p className="muted">Loading…</p>
    </main>
  )
}

function NotLinked() {
  const { signOut } = useAuth()
  return (
    <main className="screen">
      <h1>Not set up yet</h1>
      <p className="muted">This account isn't part of anyone's care circle yet.</p>
      <button className="btn btn-secondary" onClick={signOut}>Sign out</button>
    </main>
  )
}

// "/" sends you to the right home page for your role.
export function RoleRedirect() {
  const { loading, session, member } = useAuth()
  if (loading) return <Loading />
  if (!session) return <Navigate to="/login" replace />
  if (!member) return <NotLinked />
  return <Navigate to={member.role === 'helper' ? '/helper' : '/family'} replace />
}

// Wrap a page so only logged-in members with this role can open it.
export function RequireRole({ role, children }) {
  const { loading, session, member } = useAuth()
  if (loading) return <Loading />
  if (!session) return <Navigate to="/login" replace />
  if (!member) return <NotLinked />
  if (member.role !== role) return <Navigate to="/" replace />
  return children
}
