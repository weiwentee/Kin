import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useLang } from '../lib/lang'
import { addDays, todaySG } from '../lib/time'

// Helper home: the reminder. Shows visits for today and the next 7 days, in Bahasa Indonesia.
// "Hari ini" (today) and "Besok" (tomorrow) are highlighted so she can prepare.
// Updates live when the family adds or cancels a visit (needs 006_appointments.sql).

export default function UpcomingVisits({ patientId }) {
  const { t } = useLang()
  const [visits, setVisits] = useState([])
  const today = todaySG()
  const tomorrow = addDays(today, 1)

  const load = useCallback(async () => {
    if (!patientId) return
    const { data } = await supabase
      .from('appointments')
      .select('id, kind_en, kind_id, visit_date, visit_time, place, note_en, note_id')
      .eq('patient_id', patientId)
      .eq('status', 'confirmed')
      .gte('visit_date', today)
      .lte('visit_date', addDays(today, 7))
      .order('visit_date')
    setVisits(data ?? [])
  }, [patientId, today])

  useEffect(() => {
    load()
    if (!patientId) return
    const channel = supabase
      .channel(`visits-${patientId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments', filter: `patient_id=eq.${patientId}` }, load)
      .subscribe()
    return () => supabase.removeChannel(channel)
  }, [patientId, load])

  if (!visits.length) return null

  const when = (d) => (d === today ? t('Hari ini', 'Today') : d === tomorrow ? t('Besok', 'Tomorrow') : d)
  const where = (p) => (p === 'home' ? t('Kunjungan ke rumah', 'Home visit') : p === 'clinic' ? t('Di klinik', 'At the clinic') : '')

  return (
    <section className="section">
      <h2>📅 {t('Jadwal kunjungan', 'Upcoming visits')}</h2>
      <ul className="list">
        {visits.map((v) => {
          const soon = v.visit_date === today || v.visit_date === tomorrow
          return (
            <li key={v.id} className={`card ${soon ? 'headline headline-warn' : ''}`}>
              <strong>{when(v.visit_date)}{v.visit_time ? ` · ${v.visit_time.slice(0, 5)}` : ''}</strong>{' '}
              {t(v.kind_id || v.kind_en, v.kind_en)}
              <div className="muted">
                {where(v.place)}
                {(v.note_id || v.note_en) ? ` · ${t(v.note_id || v.note_en, v.note_en || '')}` : ''}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
