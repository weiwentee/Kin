import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import TopBar from '../components/TopBar'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'

// Monday = 1 ... Sunday = 7, matching schedule_items.days_of_week
function todayIsoDay() {
  return ((new Date().getDay() + 6) % 7) + 1
}

export default function HelperHome() {
  const { member } = useAuth()
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!member) return
    supabase
      .from('schedule_items')
      .select('id, time_of_day, days_of_week, dose_amount, dose_unit, note_id, medicines!inner(name, strength, status)')
      .eq('patient_id', member.patient_id)
      .eq('medicines.status', 'confirmed') // hide stopped medicines
      .order('time_of_day')
      .then(({ data, error }) => {
        if (error) {
          setError(error.message)
          return
        }
        setItems(data.filter((i) => i.days_of_week.includes(todayIsoDay())))
      })
  }, [member])

  return (
    <main className="screen">
      <TopBar />
      <h1>Obat hari ini</h1>
      <p className="muted">Jadwal obat untuk {member?.patients?.display_name ?? 'Nenek'}</p>

      {error && <p className="error" role="alert">{error}</p>}
      {!items && !error && <p className="muted">Memuat…</p>}

      {items && (
        <ul className="list">
          {items.map((i) => (
            <li key={i.id} className="card">
              <strong>{i.time_of_day.slice(0, 5)}</strong> · {i.medicines.name} {i.medicines.strength}
              <div className="muted">
                {i.dose_amount} {i.dose_unit === 'capsule' ? 'kapsul' : 'tablet'}
                {i.note_id ? ` · ${i.note_id}` : ''}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Link to="/helper/note" className="btn">Rekam catatan suara</Link>
    </main>
  )
}
