import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import TopBar from '../components/TopBar'
import DoseCard from '../components/DoseCard'
import UpcomingVisits from '../components/UpcomingVisits'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/lang'
import { supabase } from '../lib/supabase'
import { slotTime, todaySG } from '../lib/time'
import { loadDay } from '../lib/doses'
import { cleanPhoto } from '../lib/image'

export default function HelperHome() {
  const { member } = useAuth()
  const { t } = useLang()
  const [items, setItems] = useState(null) // today's schedule
  const [logs, setLogs] = useState({}) // schedule_item_id -> today's dose_log
  const [error, setError] = useState('')
  const today = todaySG()

  const load = useCallback(async () => {
    if (!member) return
    try {
      const day = await loadDay(member.patient_id, today)
      setItems(day.items)
      setLogs(day.logs)
    } catch (e) {
      setError(e.message)
    }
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
      .select('id, schedule_item_id, status, photo_path, logged_at, logged_by')
      .single()

    if (error) throw error
    setLogs((prev) => ({ ...prev, [item.id]: data }))
  }

  const done = items ? items.filter((i) => logs[i.id]?.status === 'taken').length : 0

  return (
    <main className="screen">
      <TopBar />
      <h1>{t('Obat hari ini', 'Today’s medicines')}</h1>
      <p className="muted">
        {member?.patients?.display_name ?? 'Nenek'}
        {items ? ` · ${done} ${t('dari', 'of')} ${items.length} ${t('sudah diminum', 'taken')}` : ''}
      </p>

      <UpcomingVisits patientId={member?.patient_id} />

      {error && <p className="error" role="alert">{error}</p>}
      {!items && !error && <p className="muted">{t('Memuat…', 'Loading…')}</p>}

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

      <Link to="/helper/note" className="btn btn-secondary">🎤 {t('Catatan untuk keluarga', 'Note for the family')}</Link>
    </main>
  )
}
