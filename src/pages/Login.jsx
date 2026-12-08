import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import Icon from '../components/Icon'

export default function Login() {
  const { session, signIn } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (session) return <Navigate to="/" replace />

  async function handleSubmit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const { error } = await signIn(email.trim(), password)
    setBusy(false)
    if (error) {
      setError('Wrong email or password. / Email atau kata sandi salah.')
      return
    }
    navigate('/', { replace: true })
  }

  return (
    <main className="screen login">
      <div className="login-mark" aria-hidden="true">
        <Icon name="heart" size={34} stroke={2.2} />
      </div>
      <h1 className="login-title">Kin</h1>
      <p className="login-sub">One senior’s care, shared by the family, the helper and the doctor, in their own languages.</p>

      <form className="stack" onSubmit={handleSubmit}>
        <label className="field">
          <span>Email</span>
          <input
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </label>

        <label className="field">
          <span>Password / Kata sandi</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>

        {error && <p className="error" role="alert">{error}</p>}

        <button className="btn" type="submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in / Masuk'}
        </button>
      </form>
      <p className="login-foot">Demo with made-up data only. / Data contoh saja.</p>
    </main>
  )
}
