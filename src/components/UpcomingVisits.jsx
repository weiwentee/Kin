import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useLang } from '../lib/lang'
import { addDays, todaySG } from '../lib/time'
import { canSpeak, speak } from '../lib/speak'
import Icon from './Icon'
import { DateTile, countdown, placeLabel, whenLabel } from './VisitBits'

// Helper home: the reminder. Shows visits for today and the next 7 days, in Bahasa Indonesia.
// "Hari ini" (today) and "Besok" (tomorrow) are highlighted so she can prepare.
// The speaker button reads them aloud with the phone's own voice (nothing is sent anywhere).
// Updates live when the family adds or cancels a visit (needs 006_appointments.sql).

export default function UpcomingVisits({ patientId }) {
  const { lang, t } = useLang()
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

  const kind = (v) => t(v.kind_id || v.kind_en, v.kind_en)
  const note = (v) => t(v.note_id || '', v.note_en || '')
  const timeText = (v) => (v.visit_time ? `${t('jam', 'at')} ${v.visit_time.slice(0, 5).replace(':', lang === 'en' ? ':' : '.')}` : '')

  // "Besok jam 09.30, Kontrol dokter. Di klinik. Bawa kotak obat."
  function readAloud() {
    const text = visits
      .map((v) => [`${whenLabel(v.visit_date, today, lang)} ${timeText(v)}`.trim(), kind(v), placeLabel(v.place, lang), note(v)].filter(Boolean).join('. '))
      .join('. ')
    speak(text, lang)
  }

  return (
    <section className="section">
      <div className="section-head">
        <h2>{t('Jadwal kunjungan', 'Upcoming visits')}</h2>
        {canSpeak && (
          <button className="icon-btn" onClick={readAloud} aria-label={t('Bacakan jadwal kunjungan', 'Read the visits aloud')}>
            <Icon name="speaker" size={20} />
          </button>
        )}
      </div>
      <ul className="list">
        {visits.map((v) => {
          const soon = v.visit_date === today || v.visit_date === tomorrow
          return (
            <li key={v.id} className={`card visit-row ${soon ? 'visit-soon' : ''}`}>
              <DateTile date={v.visit_date} lang={lang} tone={soon ? 'warn' : ''} />
              <div className="visit-row-text">
                <strong>{kind(v)}</strong>
                <span>
                  {countdown(v.visit_date, today, lang)}
                  {v.visit_time ? ` · ${v.visit_time.slice(0, 5).replace(':', lang === 'en' ? ':' : '.')}` : ''} · {placeLabel(v.place, lang)}
                </span>
                {note(v) && <span className="visit-row-note">{note(v)}</span>}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
