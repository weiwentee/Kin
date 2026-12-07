import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import TopBar from '../components/TopBar'
import DoseCard from '../components/DoseCard'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { dayRange, isoDay, slotTime, todaySG } from '../lib/time'
import { cleanPhoto } from '../lib/image'

export default function HelperHome() {
  const { member } = useAuth()
  const [items, setItems] = useState(null) // today's schedule
  const [logs, setLogs] = useState({}) // schedule_item_id -> today's dose_log
  const [error, setError] = useState('')
  const today = todaySG()

  const load = useCallback(async () => {
    if (!member) return
    const { from, to } = dayRange(today)

    const [schedule, doses] = await Promise.all([
      supabase
        .from('schedule_items')
        .select('id, time_of_day, days_of_week, dose_amount, dose_unit, note_id, medicines!inner(name, strength, status)')
        .eq('patient_id', member.patient_id)
        .eq('medicines.status', 'confirmed') // hide stopped medicines
        .order('time_of_day'),
      supabase
        .from('dose_logs')
        .select('id, schedule_item_id, status, photo_path, logged_at')
        .eq('patient_id', member.patient_id)
        .gte('scheduled_for', from)
        .lt('scheduled_for', to),
    ])

    if (schedule.error || doses.error) {
      setError((schedule.error || doses.error).message)
      return
    }
    setItems(schedule.data.filter((i) => i.days_of_week.includes(isoDay(today))))
    setLogs(Object.fromEntries(doses.data.map((d) => [d.schedule_item_id, d])))
  }, [member, today])

  useEffect(() => {
    load()
  }, [load])

  // Save "taken" or "missed" for one dose, with an optional photo.
  async function markDose(item, status, photo) {
    let photo_path = logs[item.id]?.photo_path ?? null

    if (photo) {
      const jpeg = await cleanPhoto(photo) // strips location data, shrinks it
      // Path must start with the patient id: the storage security rules check it.
      const path = `${member.patient_id}/${today}/${item.id}-${Date.now()}.jpg`
      const { error } = await supabase.storage
        .from('dose-photos')
        .upload(path, jpeg, { contentType: 'image/jpeg' })
      if (error) throw error
      photo_path = path
    }

    const { data, error } = await supabase
      .from('dose_logs')
      .upsert(
        {
          patient_id: member.patient_id,
          schedule_item_id: item.id,
          scheduled_for: slotTime(today, item.time_of_day),
          status,
          photo_path,
          logged_at: new Date().toISOString(),
        },
        { onConflict: 'schedule_item_id,scheduled_for' },
      )
      .select('id, schedule_item_id, status, photo_path, logged_at')
      .single()

    if (error) throw error
    setLogs((prev) => ({ ...prev, [item.id]: data }))
  }

  const done = items ? items.filter((i) => logs[i.id]?.status === 'taken').length : 0

  return (
    <main className="screen">
      <TopBar />
      <h1>Obat hari ini</h1>
      <p className="muted">
        {member?.patients?.display_name ?? 'Nenek'}
        {items ? ` · ${done} dari ${items.length} sudah diminum` : ''}
      </p>

      {error && <p className="error" role="alert">{error}</p>}
      {!items && !error && <p className="muted">Memuat…</p>}

      {items && (
        <ul className="list">
          {items.map((item) => (
            <DoseCard
              key={item.id}
              item={item}
              log={logs[item.id]}
              slot={slotTime(today, item.time_of_day)}
              onMark={(status, photo) => markDose(item, status, photo)}
            />
          ))}
        </ul>
      )}

      <Link to="/helper/note" className="btn btn-secondary">Rekam catatan suara</Link>
    </main>
  )
}
