import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import TopBar from '../components/TopBar'
import AskKin from '../components/AskKin'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { addDays, clock, dayRange, shortDate, todaySG } from '../lib/time'
import { LATE_AFTER_MS, doseState, loadDay, markDose, photoLink } from '../lib/doses'
import { useCareSettings, isRestDay } from '../lib/careSettings'
import { canNotify, enableAlerts, notifyPermission, showAlert } from '../lib/notify'
import './FamilyHome.css'

export default function FamilyHome() {
  const { member } = useAuth()
  const pid = member?.patient_id
  const name = member?.patients?.display_name ?? 'Ah Ma'
  const today = todaySG()

  const [day, setDay] = useState(null) // { items, logs } for today
  const [week, setWeek] = useState(null) // last 6 days of dose logs
  const [notes, setNotes] = useState(null) // latest helper notes
  const [roles, setRoles] = useState({}) // user_id -> 'family' | 'helper'
  const [error, setError] = useState('')
  const [, setTick] = useState(0) // re-render every minute so "late" stays current
  const [settings] = useCareSettings(pid)
  const restDay = isRestDay(settings, today)
  const [alerts, setAlerts] = useState(notifyPermission)
  const alerted = useRef(new Set()) // doses already alerted about while this page is open

  const load = useCallback(async () => {
    if (!pid) return
    const weekFrom = dayRange(addDays(today, -6)).from
    const todayFrom = dayRange(today).from
    try {
      const [d, w, n, c] = await Promise.all([
        loadDay(pid, today),
        supabase
          .from('dose_logs')
          .select('id, status, scheduled_for, schedule_items(time_of_day, medicines(name, strength))')
          .eq('patient_id', pid)
          .gte('scheduled_for', weekFrom)
          .lt('scheduled_for', todayFrom)
          .order('scheduled_for'),
        supabase
          .from('notes')
          .select('id, original_text, original_lang, translated_text, created_at')
          .eq('patient_id', pid)
          .order('created_at', { ascending: false })
          .limit(3),
        supabase.from('care_members').select('user_id, role').eq('patient_id', pid),
      ])
      for (const r of [w, n, c]) if (r.error) throw r.error
      setDay(d)
      setWeek(w.data)
      setNotes(n.data)
      setRoles(Object.fromEntries(c.data.map((m) => [m.user_id, m.role])))
    } catch (e) {
      setError(e.message)
    }
  }, [pid, today])

  useEffect(() => {
    load()
  }, [load])

  // Live updates: when the helper ticks a dose, this page refreshes by itself.
  useEffect(() => {
    if (!pid) return
    const channel = supabase
      .channel(`doses-${pid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dose_logs', filter: `patient_id=eq.${pid}` }, load)
      // New helper notes too (needs supabase/migrations/004_realtime_notes.sql)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notes', filter: `patient_id=eq.${pid}` }, load)
      .subscribe()
    const timer = setInterval(() => setTick((t) => t + 1), 60_000)
    return () => {
      supabase.removeChannel(channel)
      clearInterval(timer)
    }
  }, [pid, load])

  // Missed-dose nudge: once a dose is 60 minutes late and still not ticked, alert the phone.
  // Only for doses that went late in the last 2 hours, so opening the app doesn't fire old alerts.
  useEffect(() => {
    if (!day || alerts !== 'granted') return
    const now = Date.now()
    for (const item of day.items) {
      if (doseState(day.logs[item.id], item.slot, now) !== 'late') continue
      if (now - new Date(item.slot).getTime() > LATE_AFTER_MS + 2 * 60 * 60 * 1000) continue
      const key = `${item.id}-${item.slot}`
      if (alerted.current.has(key)) continue
      alerted.current.add(key)
      showAlert(
        `${name}: dose not ticked`,
        `${item.time_of_day.slice(0, 5)} ${item.medicines.name} ${item.medicines.strength ?? ''} isn’t ticked yet. Check with ${restDay ? 'whoever is with her' : 'the helper'}.`,
        key,
      )
    }
  })

  async function turnOnAlerts() {
    setAlerts(await enableAlerts())
  }

  // Family ticking a dose on the helper's rest day
  async function familyMark(item, status) {
    try {
      const data = await markDose(pid, today, item, status, null, day.logs[item.id])
      setDay((d) => ({ ...d, logs: { ...d.logs, [item.id]: data } }))
    } catch (e) {
      setError(e.message)
    }
  }

  return (
    <main className="screen">
      <TopBar />
      <h1>{name}</h1>
      <p className="muted">Did she take it?</p>

      {error && <p className="error" role="alert">{error}</p>}
      {!day && !error && <p className="muted">Loading…</p>}

      {day && week && <AskKin day={day} week={week} roles={roles} />}
      {canNotify && alerts === 'default' && (
        <button className="btn btn-secondary" onClick={turnOnAlerts}>🔔 Alert me if a dose isn’t ticked within 60 minutes</button>
      )}
      {alerts === 'denied' && <p className="hint">Alerts are blocked for Kin. Turn them on in your browser’s site settings.</p>}

      {restDay && (
        <div className="headline headline-warn">🌴 Helper’s rest day: the family gives today’s doses. Tick each one below.</div>
      )}
      {day && <Today day={day} roles={roles} restDay={restDay} onMark={familyMark} />}
      {week && <Week logs={week} />}
      {notes && <Notes notes={notes} />}

      <div className="stack">
        <Link to="/setup" className="btn">Add a medicine</Link>
        <Link to="/medicines" className="btn btn-secondary">Medicines: change or stop</Link>
        <Link to="/calendar" className="btn btn-secondary">Visits calendar</Link>
        <Link to="/privacy" className="btn btn-secondary">Care &amp; privacy</Link>
        <Link to="/visit" className="btn btn-secondary">Prepare for doctor visit</Link>
      </div>
    </main>
  )
}

// ---------------- Today ----------------

function Today({ day, roles, restDay, onMark }) {
  const rows = day.items.map((item) => ({ item, log: day.logs[item.id], state: doseState(day.logs[item.id], item.slot) }))
  const count = (s) => rows.filter((r) => r.state === s).length
  const late = rows.filter((r) => r.state === 'late')

  let headline
  if (late.length) headline = { tone: 'warn', text: `${late.length} dose${late.length > 1 ? 's' : ''} not ticked yet: ${late.map((r) => `${r.item.medicines.name} ${r.item.time_of_day.slice(0, 5)}`).join(', ')}` }
  else if (count('missed')) headline = { tone: 'bad', text: `${count('missed')} dose${count('missed') > 1 ? 's' : ''} missed today` }
  else if (count('taken') && !count('due')) headline = { tone: 'ok', text: 'All of today’s doses taken' }
  else headline = { tone: 'ok', text: `On track · ${count('taken')} of ${rows.length} taken so far` }

  return (
    <section className="section">
      <div className={`headline headline-${headline.tone}`}>{headline.text}</div>
      <h2>Today</h2>
      <ul className="list">
        {rows.map(({ item, log, state }) => (
          <li key={item.id} className={`card fam-dose fam-${state}`}>
            <div className="fam-row">
              <span>
                <strong>{item.time_of_day.slice(0, 5)}</strong> {item.medicines.name} {item.medicines.strength}
              </span>
              <StateLabel state={state} log={log} roles={roles} />
            </div>
            {log?.photo_path && <PhotoButton path={log.photo_path} />}
            {restDay && !log && Date.now() >= new Date(item.slot).getTime() - 2 * 60 * 60 * 1000 && (
              <div className="dose-actions">
                <button className="btn" onClick={() => onMark(item, 'taken')}>Given</button>
                <button className="link" onClick={() => onMark(item, 'missed')}>Not taken</button>
              </div>
            )}
            {restDay && !log && Date.now() < new Date(item.slot).getTime() - 2 * 60 * 60 * 1000 && (
              <p className="hint">Tick buttons appear from {clock(new Date(item.slot).getTime() - 2 * 60 * 60 * 1000)}</p>
            )}
            {restDay && log && (
              <button className="link" onClick={() => onMark(item, log.status === 'taken' ? 'missed' : 'taken')}>
                {log.status === 'taken' ? 'Wrong? Mark as not taken' : 'Wrong? Mark as given'}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function StateLabel({ state, log, roles }) {
  const who = log ? (roles[log.logged_by] === 'helper' ? 'by helper' : 'by family') : ''
  if (state === 'taken') return <span className="badge badge-ok">✓ {clock(log.logged_at)} {who}</span>
  if (state === 'missed') return <span className="badge badge-bad">✗ Missed {who}</span>
  if (state === 'late') return <span className="badge badge-warn">Not ticked</span>
  return <span className="badge">Upcoming</span>
}

function PhotoButton({ path }) {
  const [url, setUrl] = useState(null)
  const [failed, setFailed] = useState(false)

  async function show() {
    try {
      setUrl(await photoLink(path))
    } catch {
      setFailed(true)
    }
  }

  if (url) return <img className="dose-photo" src={url} alt="Photo the helper took of this dose" />
  return (
    <button className="link" onClick={show}>
      {failed ? 'Could not load photo' : '📷 View photo'}
    </button>
  )
}

// ---------------- Past 6 days ----------------

function Week({ logs }) {
  const taken = logs.filter((l) => l.status === 'taken').length
  const missed = logs.filter((l) => l.status === 'missed')

  return (
    <section className="section">
      <h2>Past 6 days</h2>
      <div className="card">
        <div className="fam-row">
          <span>Taken</span>
          <strong>{taken}</strong>
        </div>
        <div className="fam-row">
          <span>Missed</span>
          <strong className={missed.length ? 'text-bad' : ''}>{missed.length}</strong>
        </div>
        {missed.length > 0 && (
          <ul className="miss-list">
            {missed.map((l) => (
              <li key={l.id}>
                {shortDate(l.scheduled_for)} · {l.schedule_items.time_of_day.slice(0, 5)} {l.schedule_items.medicines.name}{' '}
                {l.schedule_items.medicines.strength}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

// ---------------- Latest notes from the helper ----------------

function Notes({ notes }) {
  if (!notes.length) return null
  return (
    <section className="section">
      <h2>Latest notes</h2>
      <ul className="list">
        {notes.map((n) => (
          <li key={n.id} className="card">
            <div className="muted note-meta">
              {shortDate(n.created_at)} · {clock(n.created_at)}
            </div>
            <div>{n.translated_text ?? 'Translation pending…'}</div>
            <div className="note-original">
              Original ({n.original_lang === 'id' ? 'Bahasa Indonesia' : n.original_lang}): {n.original_text}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
