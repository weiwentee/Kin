import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import TopBar from '../components/TopBar'
import DoseCard from '../components/DoseCard'
import Icon from '../components/Icon'
import UpcomingVisits from '../components/UpcomingVisits'
import GrandkidSheet from '../components/GrandkidSheet'
import { useAuth } from '../lib/auth'
import { canSpeak, doseSentence, speak } from '../lib/speak'
import { useLang } from '../lib/lang'
import { longDate, slotTime, todaySG } from '../lib/time'
import { loadDay, markDose } from '../lib/doses'
import { loadLastPlays, loadMessages, pickNext } from '../lib/familyVoice'
import { loadSupplies, needsAttention, num, unitWord } from '../lib/supplies'
import { loadProfile } from '../lib/health'
import { currentPeriod, groupByPeriod, periodOf } from '../lib/periods'
import PeriodChip from '../components/PeriodChip'
import './HelperHome.css'

export default function HelperHome() {
  const { member } = useAuth()
  const { lang, t } = useLang()
  const pid = member?.patient_id
  const [items, setItems] = useState(null) // today's schedule
  const [logs, setLogs] = useState({}) // schedule_item_id -> today's dose_log
  const [error, setError] = useState('')
  const [messages, setMessages] = useState([]) // grandkid voice messages
  const [gk, setGk] = useState(null) // { message, reason } being shown
  const [supplies, setSupplies] = useState(null) // { ready, supplies }
  const [profile, setProfile] = useState([]) // allergies and conditions she should know
  const today = todaySG()

  const load = useCallback(async () => {
    if (!pid) return
    try {
      const day = await loadDay(pid, today)
      setItems(day.items)
      setLogs(day.logs)
    } catch (e) {
      setError(e.message)
    }
    const [msgs, sup, prof] = await Promise.all([
      loadMessages(pid, { activeOnly: true }),
      loadSupplies(pid),
      loadProfile(pid, { withDocuments: false }),
    ])
    setMessages(msgs)
    setSupplies(sup)
    setProfile(prof.items.filter((i) => i.status !== 'past' && (i.category === 'allergy' || i.category === 'condition')))
  }, [pid, today])

  useEffect(() => {
    load()
  }, [load])

  async function showGrandkid(reason) {
    if (!messages.length) return
    const last = await loadLastPlays(pid)
    setGk({ message: pickNext(messages, last), reason })
  }

  async function onMark(item, status) {
    const data = await markDose(pid, today, item, status, null, logs[item.id])
    const next = { ...logs, [item.id]: data }
    setLogs(next)
    loadSupplies(pid).then(setSupplies) // a ticked medicine comes off the stock

    // Every dose of this part of the day ticked, at least one taken: play a grandkid message.
    const period = periodOf(item.time_of_day)
    const group = items.filter((i) => periodOf(i.time_of_day).id === period.id)
    const groupDone = group.every((i) => next[i.id])
    if (status === 'taken' && groupDone && !logs[item.id]) {
      showGrandkid(t(`Obat ${period.idn.toLowerCase()} selesai!`, `${period.en} medicines done!`))
    }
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
  const groups = groupByPeriod(items ?? [], (i) => i.time_of_day)
  const now = currentPeriod()
  const name = member?.patients?.display_name ?? 'Nenek'

  return (
    <main className="screen helper">
      <TopBar />
      <header className="hero">
        <h1>{t('Obat Nenek hari ini', 'Grandma’s medicines today')}</h1>
        <p className="hero-sub">
          {longDate(today, lang === 'en' ? 'en-GB' : 'id-ID')} · {name}
        </p>
      </header>

      {items && items.length > 0 && (
        <div className="helper-progress">
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${Math.round((done / items.length) * 100)}%` }} />
          </div>
          <span>
            <strong>{done}</strong> {t('dari', 'of')} {items.length} {t('sudah diminum', 'taken')}
          </span>
          {canSpeak && (
            <button className="icon-btn speak-all" onClick={readAll} aria-label={t('Bacakan obat yang belum diminum', 'Read out the medicines still to take')}>
              <Icon name="speaker" />
            </button>
          )}
        </div>
      )}

      {profile.length > 0 && <ImportantInfo items={profile} />}

      {error && <p className="error" role="alert">{error}</p>}
      {!items && !error && (
        <>
          <div className="skeleton" />
          <div className="skeleton" />
        </>
      )}

      {groups.map((g) => (
        <PeriodSection
          key={g.id}
          period={g}
          isNow={g.id === now.id}
          items={g.entries}
          logs={logs}
          today={today}
          onMark={onMark}
        />
      ))}

      {items?.length === 0 && <p className="card">{t('Tidak ada obat hari ini.', 'No medicines today.')}</p>}

      <UpcomingVisits patientId={pid} />

      {supplies?.ready && supplies.supplies.length > 0 && <SuppliesCard list={supplies.supplies} />}

      {messages.length > 0 && (
        <button className="card gk-card" onClick={() => showGrandkid(null)}>
          <span className="gk-card-icon"><Icon name="heart" /></span>
          <span className="gk-card-text">
            <strong>{t('Pesan dari cucu', 'Messages from the grandchildren')}</strong>
            <span>{t(`${messages.length} pesan suara untuk Nenek`, `${messages.length} voice message${messages.length > 1 ? 's' : ''} for Grandma`)}</span>
          </span>
          <Icon name="play" size={22} className="gk-card-play" />
        </button>
      )}

      <Link to="/helper/note" className="voice-cta">
        <span className="voice-cta-icon"><Icon name="mic" size={26} stroke={2.2} /></span>
        <span className="voice-cta-text">
          <strong>{t('Rekam catatan suara', 'Record a voice note')}</strong>
          <span>{t('Bicara dalam bahasa Indonesia. Keluarga membacanya dalam bahasa Inggris.', 'Speak in Bahasa Indonesia. The family reads it in English.')}</span>
        </span>
      </Link>

      {gk && <GrandkidSheet message={gk.message} reason={gk.reason} patientId={pid} onClose={() => setGk(null)} />}
    </main>
  )
}

// One part of the day: a tinted panel with its doses.
// The part of the day it is now is outlined and marked "Sekarang". Earlier parts that are all
// ticked fold down to one line, so her eye goes to what still needs doing; she can open them again.
function PeriodSection({ period, isNow, items, logs, today, onMark }) {
  const { t } = useLang()
  const ticked = items.filter((i) => logs[i.id]).length
  const taken = items.filter((i) => logs[i.id]?.status === 'taken').length
  const allDone = ticked === items.length
  const [open, setOpen] = useState(!allDone || isNow)
  const first = items[0].time_of_day.slice(0, 5)
  const last = items.at(-1).time_of_day.slice(0, 5)
  const span = first === last ? first : `${first}–${last}`

  return (
    <section className={`period p-${period.id} ${isNow ? 'is-now' : ''} ${allDone ? 'is-done' : ''}`}>
      <button className="period-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <PeriodChip period={period} />
        <span className="period-span">{span}</span>
        {isNow && !allDone && <span className="period-now">{t('Sekarang', 'Now')}</span>}
        <span className={`period-state ${allDone ? 'is-done' : ''}`}>
          {allDone ? (
            <>
              <Icon name="check" size={16} stroke={3} />
              {taken === items.length ? t('Selesai', 'Done') : t(`${taken}/${items.length} diminum`, `${taken}/${items.length} taken`)}
            </>
          ) : (
            t(`${items.length - ticked} lagi`, `${items.length - ticked} to go`)
          )}
        </span>
        <Icon name="chevron" size={18} className="period-chev" />
      </button>

      {open && (
        <ul className="list">
          {items.map((item) => (
            <DoseCard
              key={item.id}
              item={item}
              log={logs[item.id]}
              slot={slotTime(today, item.time_of_day)}
              onMark={(status) => onMark(item, status)}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

// Allergies and conditions, in her language: what she must know if something happens.
function ImportantInfo({ items }) {
  const { lang, t } = useLang()
  const allergies = items.filter((i) => i.category === 'allergy')
  const conditions = items.filter((i) => i.category === 'condition')
  const word = (i) => (lang === 'en' ? i.title_en : i.title_id || i.title_en)
  return (
    <section className="info-card" aria-label={t('Info penting', 'Important')}>
      <p className="eyebrow">{t('Info penting', 'Important')}</p>
      {allergies.length > 0 && (
        <p className="info-allergy">
          <Icon name="alert" size={18} stroke={2.4} />
          <span>
            <strong>{t('Alergi:', 'Allergic to:')}</strong> {allergies.map((a) => `${word(a)}${a.detail ? ` (${a.detail})` : ''}`).join(', ')}
          </span>
        </p>
      )}
      {conditions.length > 0 && (
        <p className="info-conditions">
          <strong>{t('Kondisi:', 'Conditions:')}</strong> {conditions.map(word).join(', ')}
        </p>
      )}
    </section>
  )
}

// Supplies at a glance, with what is running low first.
function SuppliesCard({ list }) {
  const { lang, t } = useLang()
  const low = list.filter(needsAttention)
  const name = (s) => (lang === 'en' ? s.name : s.name_id || s.name)
  return (
    <Link to="/helper/supplies" className={`card sup-card ${low.length ? 'has-low' : ''}`}>
      <span className="sup-card-icon"><Icon name="box" /></span>
      <span className="gk-card-text">
        <strong>{t('Persediaan', 'Supplies')}</strong>
        <span>
          {low.length
            ? `${t('Hampir habis', 'Running low')}: ${low.map((s) => `${name(s)} (${num(s.on_hand)} ${unitWord(s.unit, s.on_hand, lang)})`).join(', ')}`
            : t('Catat popok, susu dan lainnya yang dipakai', 'Log diapers, milk and anything else you use')}
        </span>
      </span>
      <Icon name="chevron" size={20} className="chev" />
    </Link>
  )
}
