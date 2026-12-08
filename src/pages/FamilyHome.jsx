import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import TopBar from '../components/TopBar'
import TabBar from '../components/TabBar'
import Icon from '../components/Icon'
import AskKin from '../components/AskKin'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { addDays, clock, dayRange, longDate, shortDate, todaySG } from '../lib/time'
import { LATE_AFTER_MS, doseState, loadDay, markDose, photoLink } from '../lib/doses'
import { useCareSettings, isRestDay } from '../lib/careSettings'
import { canNotify, enableAlerts, notifyPermission, showAlert } from '../lib/notify'
import { DateTile, whenLabel } from '../components/VisitBits'
import { loadSupplies, needsAttention } from '../lib/supplies'
import { loadProfile } from '../lib/health'
import './FamilyHome.css'

export default function FamilyHome() {
  const { member } = useAuth()
  const pid = member?.patient_id
  const name = member?.patients?.display_name ?? 'Ah Ma'
  const today = todaySG()

  const [day, setDay] = useState(null) // { items, logs } for today
  const [week, setWeek] = useState(null) // last 6 days of dose logs
  const [notes, setNotes] = useState(null) // latest helper notes
  const [nextVisit, setNextVisit] = useState(null)
  const [lowSupplies, setLowSupplies] = useState([])
  const [allergies, setAllergies] = useState([])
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
    // Next visit: optional, so a missing appointments table (migration 006) never breaks Home.
    const v = await supabase
      .from('appointments')
      .select('id, kind_en, visit_date, visit_time, place')
      .eq('patient_id', pid)
      .eq('status', 'confirmed')
      .gte('visit_date', today)
      .order('visit_date')
      .order('visit_time')
      .limit(1)
    setNextVisit(v.error ? null : (v.data?.[0] ?? null))
    // Supplies running low and allergies: optional too (migrations 010 and 011).
    const [sup, prof] = await Promise.all([loadSupplies(pid), loadProfile(pid, { withDocuments: false })])
    setLowSupplies(sup.supplies.filter(needsAttention))
    setAllergies(prof.items.filter((i) => i.category === 'allergy'))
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

  const rows = day ? day.items.map((item) => ({ item, log: day.logs[item.id], state: doseState(day.logs[item.id], item.slot) })) : []

  return (
    <main className="screen has-tabs">
      <TopBar />
      <header className="hero">
        <h1>{name} today</h1>
        <p className="hero-sub">
          {longDate(today)} · {restDay ? 'Helper’s rest day' : 'Helper on duty'}
        </p>
        {allergies.length > 0 && (
          <Link to="/health" className="allergy-line">
            <Icon name="alert" size={16} stroke={2.4} />
            Allergic to {allergies.map((a) => a.title_en).join(', ')}
          </Link>
        )}
      </header>

      {error && <p className="error" role="alert">{error}</p>}
      {!day && !error && (
        <>
          <div className="skeleton" />
          <div className="skeleton" />
        </>
      )}

      {day && <Progress rows={rows} />}
      {day && <LateAlert rows={rows} restDay={restDay} />}

      {restDay && (
        <div className="headline headline-warn">
          <Icon name="palm" />
          <span>Helper’s rest day: the family gives today’s doses. Tick each one below.</span>
        </div>
      )}

      {nextVisit && (
        <Link to="/calendar" className="card home-row">
          <DateTile date={nextVisit.visit_date} />
          <span className="home-row-text">
            <strong>
              Next visit · {whenLabel(nextVisit.visit_date, today)}
              {nextVisit.visit_time ? `, ${nextVisit.visit_time.slice(0, 5)}` : ''}
            </strong>
            <span className="home-row-sub">{nextVisit.kind_en}</span>
          </span>
          <Icon name="chevron" size={20} className="chev" />
        </Link>
      )}

      {lowSupplies.length > 0 && (
        <Link to="/supplies" className="card home-row supply-alert">
          <span className="supply-alert-icon"><Icon name="cart" /></span>
          <span className="home-row-text">
            <strong>{lowSupplies.length} supply item{lowSupplies.length > 1 ? 's' : ''} to buy soon</strong>
            <span className="home-row-sub">
              {lowSupplies
                .slice(0, 3)
                .map((s) => (s.status === 'out' ? `${s.name} (out)` : s.daysLeft !== null ? `${s.name} (${Math.floor(s.daysLeft)} days)` : s.name))
                .join(', ')}
            </span>
          </span>
          <Icon name="chevron" size={20} className="chev" />
        </Link>
      )}

      {notes?.[0] && (
        <a href="#notes" className="card latest-note">
          <span className="eyebrow">Latest from the helper · {clock(notes[0].created_at)}</span>
          <span className="latest-quote">“{notes[0].translated_text ?? notes[0].original_text}”</span>
        </a>
      )}

      {day && week && <AskKin day={day} week={week} roles={roles} />}

      {day && <Today rows={rows} roles={roles} restDay={restDay} onMark={familyMark} />}
      {week && <Week logs={week} />}
      {notes && <Notes notes={notes} />}

      <section className="section">
        <h2>More</h2>
        <div className="action-grid">
          <Link to="/visit" className="action">
            <span className="action-icon"><Icon name="clipboard" /></span>
            Prepare for the doctor visit
          </Link>
          <Link to="/setup" className="action">
            <span className="action-icon"><Icon name="camera" /></span>
            Add a medicine
          </Link>
          <Link to="/messages" className="action">
            <span className="action-icon action-amber"><Icon name="heart" /></span>
            Voices for {name}
          </Link>
          <Link to="/privacy" className="action">
            <span className="action-icon"><Icon name="shield" /></span>
            Care &amp; privacy
          </Link>
          {canNotify && alerts === 'default' ? (
            <button className="action" onClick={turnOnAlerts}>
              <span className="action-icon"><Icon name="bell" /></span>
              Alert me about late doses
            </button>
          ) : (
            <div className="action action-static">
              <span className="action-icon"><Icon name="bell" /></span>
              {alerts === 'granted' ? 'Late-dose alerts on' : alerts === 'denied' ? 'Alerts blocked in browser settings' : 'Alerts not available here'}
            </div>
          )}
        </div>
      </section>

      <TabBar />
    </main>
  )
}

// ---------------- Doses today: progress card ----------------

function Progress({ rows }) {
  const taken = rows.filter((r) => r.state === 'taken').length
  const total = rows.length
  const lastTaken = rows.filter((r) => r.state === 'taken').at(-1)
  const next = rows.find((r) => r.state === 'due')
  const pct = total ? Math.round((taken / total) * 100) : 0

  return (
    <a href="#today" className="card progress">
      <div className="progress-head">
        <span className="progress-title">Doses today</span>
        <span className="progress-count">
          {taken}<span className="progress-of"> of {total}</span>
        </span>
      </div>
      <div className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={taken} aria-label="Doses taken today">
        <div className="progress-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="progress-sub">
        {total === 0 && 'No medicines on today’s list'}
        {total > 0 && taken === total && 'All of today’s doses are taken'}
        {total > 0 && taken < total && (
          <>
            {lastTaken ? `Last given ${clock(lastTaken.log.logged_at)}` : 'None given yet'}
            {next ? ` · next ${next.item.time_of_day.slice(0, 5)} ${next.item.medicines.name}` : ''}
          </>
        )}
      </span>
    </a>
  )
}

function LateAlert({ rows, restDay }) {
  const late = rows.filter((r) => r.state === 'late')
  const missed = rows.filter((r) => r.state === 'missed')
  if (!late.length && !missed.length) return null
  return (
    <a href="#today" className={`alert-card ${late.length ? '' : 'alert-bad'}`}>
      <Icon name="alert" size={26} stroke={2.2} />
      <span className="alert-text">
        <strong>
          {late.length
            ? `${late.length} dose${late.length > 1 ? 's' : ''} not ticked yet`
            : `${missed.length} dose${missed.length > 1 ? 's' : ''} marked not taken`}
        </strong>
        <span>
          {(late.length ? late : missed).map((r) => `${r.item.time_of_day.slice(0, 5)} ${r.item.medicines.name}`).join(', ')}
          {late.length ? ` · check with ${restDay ? 'whoever is with her' : 'the helper'}` : ''}
        </span>
      </span>
    </a>
  )
}

// ---------------- Today ----------------

function Today({ rows, roles, restDay, onMark }) {
  return (
    <section className="section" id="today">
      <h2>Today’s list</h2>
      <ul className="dose-rows card">
        {rows.length === 0 && <li className="dose-row">No medicines on today’s list.</li>}
        {rows.map(({ item, log, state }) => (
          <li key={item.id} className={`dose-row fam-${state}`}>
            <StateDot state={state} />
            <div className="dose-row-main">
              <div className="dose-row-top">
                <span className="dose-row-name">{item.medicines.name} {item.medicines.strength}</span>
                <span className="dose-row-time">{item.time_of_day.slice(0, 5)}</span>
              </div>
              <StateLine state={state} log={log} roles={roles} />
              {log?.photo_path && <PhotoButton path={log.photo_path} />}
              {restDay && !log && Date.now() >= new Date(item.slot).getTime() - 2 * 60 * 60 * 1000 && (
                <div className="rest-actions">
                  <button className="btn" onClick={() => onMark(item, 'taken')}>Given</button>
                  <button className="link" onClick={() => onMark(item, 'missed')}>Not taken</button>
                </div>
              )}
              {/* From PR #15 (Jeremy): when tick buttons appear, and correcting a record on the rest day */}
              {restDay && !log && Date.now() < new Date(item.slot).getTime() - 2 * 60 * 60 * 1000 && (
                <span className="rest-wait">Tick buttons appear from {clock(new Date(item.slot).getTime() - 2 * 60 * 60 * 1000)}</span>
              )}
              {restDay && log && (
                <button className="link rest-fix" onClick={() => onMark(item, log.status === 'taken' ? 'missed' : 'taken')}>
                  {log.status === 'taken' ? 'Wrong? Mark as not taken' : 'Wrong? Mark as given'}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function StateDot({ state }) {
  if (state === 'taken') return <span className="dot dot-ok"><Icon name="check" size={18} stroke={3} /></span>
  if (state === 'missed') return <span className="dot dot-bad"><Icon name="x" size={16} stroke={3} /></span>
  if (state === 'late') return <span className="dot dot-warn"><Icon name="alert" size={16} stroke={2.4} /></span>
  return <span className="dot dot-due" />
}

function StateLine({ state, log, roles }) {
  const who = log ? (roles[log.logged_by] === 'helper' ? 'by the helper' : 'by family') : ''
  if (state === 'taken') return <span className="dose-row-sub ok">Given {clock(log.logged_at)} {who}</span>
  if (state === 'missed') return <span className="dose-row-sub bad">Marked not taken {who}</span>
  if (state === 'late') return <span className="dose-row-sub warn">Past due, not ticked yet</span>
  return <span className="dose-row-sub">Upcoming</span>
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
    <button className="link photo-link" onClick={show}>
      <Icon name="camera" size={18} />
      {failed ? 'Could not load photo' : 'View photo'}
    </button>
  )
}

// ---------------- Past 6 days ----------------

function Week({ logs }) {
  const taken = logs.filter((l) => l.status === 'taken').length
  const missed = logs.filter((l) => l.status === 'missed')
  const total = taken + missed.length

  return (
    <section className="section">
      <h2>Past 6 days</h2>
      <div className="card">
        <div className="stats">
          <div className="stat">
            <span className="stat-num">{total ? Math.round((taken / total) * 100) : 0}%</span>
            <span className="stat-label">given</span>
          </div>
          <div className="stat">
            <span className="stat-num">{taken}</span>
            <span className="stat-label">taken</span>
          </div>
          <div className="stat">
            <span className={`stat-num ${missed.length ? 'text-bad' : ''}`}>{missed.length}</span>
            <span className="stat-label">missed</span>
          </div>
        </div>
        {missed.length > 0 && (
          <ul className="miss-list">
            {missed.map((l) => (
              <li key={l.id}>
                <Icon name="x" size={14} stroke={3} />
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
    <section className="section" id="notes">
      <h2>Notes from the helper</h2>
      <ul className="list">
        {notes.map((n) => (
          <li key={n.id} className="card note-card">
            <div className="note-meta">
              <Icon name="mic" size={16} />
              {shortDate(n.created_at)} · {clock(n.created_at)}
            </div>
            <div className="note-text">{n.translated_text ?? 'Translation pending…'}</div>
            <div className="note-original">
              <span className="note-lang">{n.original_lang === 'id' ? 'Bahasa Indonesia' : n.original_lang}</span>
              {n.original_text}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
