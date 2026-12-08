import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import TopBar from '../components/TopBar'
import DoseCard from '../components/DoseCard'
import UpcomingVisits from '../components/UpcomingVisits'
import { useAuth } from '../lib/auth'
import { useCareSettings, isRestDay } from '../lib/careSettings'
import { canSpeak, doseSentence, speak } from '../lib/speak'
import { useLang } from '../lib/lang'
import { slotTime, todaySG } from '../lib/time'
import { loadDay, markDose } from '../lib/doses'

export default function HelperHome() {
  const { member } = useAuth()
  const { lang, t } = useLang()
  const [settings] = useCareSettings(member?.patient_id)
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

  async function onMark(item, status, photo) {
    const data = await markDose(member.patient_id, today, item, status, photo, logs[item.id])
    setLogs((prev) => ({ ...prev, [item.id]: data }))
  }

  // Read every dose that isn't ticked yet, one after another
  function readAll() {
    const left = (items ?? []).filter((i) => !logs[i.id])
    const text = left.length
      ? left.map((i) => doseSentence(i, lang)).join('. ')
      : t('Semua obat hari ini sudah diminum.', 'All of today’s medicines are taken.')
    speak(text, lang)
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

      {isRestDay(settings, today) && (
        <div className="headline headline-ok">
          🌴 {t('Hari ini hari libur Anda. Keluarga yang memberi obat.', 'Today is your rest day. The family is giving the medicines.')}
        </div>
      )}

      {canSpeak && items?.length > 0 && (
        <button className="btn btn-secondary" onClick={readAll}>
          🔊 {t('Bacakan obat yang belum diminum', 'Read out the medicines still to take')}
        </button>
      )}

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
              onMark={(status, photo) => onMark(item, status, photo)}
            />
          ))}
        </ul>
      )}

      <Link to="/helper/note" className="btn btn-secondary">🎤 {t('Catatan untuk keluarga', 'Note for the family')}</Link>
    </main>
  )
}
