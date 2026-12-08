import { useCallback, useEffect, useRef, useState } from 'react'
import TopBar from '../components/TopBar'
import TabBar from '../components/TabBar'
import Icon from '../components/Icon'
import { DateTile, countdown, placeLabel, whenLabel } from '../components/VisitBits'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { callApi, toBase64 } from '../lib/api'
import { addDays, daysBetween, isoDay, longDate, todaySG } from '../lib/time'
import { useCareSettings } from '../lib/careSettings'
import { canRecord, useRecorder } from '../lib/recorder'
import './Calendar.css'

// Visits: the family says or types a visit, Kin fills in the details, the family checks them, then saves.
// The helper sees it on her home screen in Bahasa Indonesia (UpcomingVisits), and can have it read aloud.

const EMPTY = { kind_en: '', kind_id: '', date: '', time: '', place: 'home', note_en: '', note_id: '' }
const MAX_SECONDS = 30
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

const monthOf = (date) => date.slice(0, 7) // "2026-12"
function shiftMonth(month, n) {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return d.toISOString().slice(0, 7)
}
const daysIn = (month) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}
const monthName = (month) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-15T00:00:00Z`))

export default function Calendar() {
  const { member } = useAuth()
  const pid = member?.patient_id
  const name = member?.patients?.display_name ?? 'Ah Ma'
  const today = todaySG()
  const [settings] = useCareSettings(pid)

  const [visits, setVisits] = useState(null) // confirmed visits, from 2 months ago on
  const [month, setMonth] = useState(monthOf(today))
  const [selected, setSelected] = useState(today)
  const [mode, setMode] = useState(canRecord() ? 'voice' : 'text') // voice | text
  const [text, setText] = useState('')
  const [heard, setHeard] = useState('') // what Kin wrote down from the voice or text
  const [draft, setDraft] = useState(null)
  const [unclear, setUnclear] = useState([])
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const composer = useRef(null)

  const load = useCallback(async () => {
    if (!pid) return
    const { data, error } = await supabase
      .from('appointments')
      .select('*')
      .eq('patient_id', pid)
      .eq('status', 'confirmed')
      .gte('visit_date', addDays(today, -62))
      .order('visit_date')
      .order('visit_time')
    if (error) setError(error.message)
    else setVisits(data)
  }, [pid, today])

  useEffect(() => {
    load()
  }, [load])

  // Kin turns what was said or typed into the fields; nothing is saved until the family checks it.
  function openDraft(r, words) {
    setDraft({ ...EMPTY, ...r, date: r.date ?? '', time: r.time ?? '', place: r.place ?? 'home' })
    setHeard(words)
    setUnclear(r.unclear ?? [])
    setChecked(false)
    setSaved('')
  }

  async function readText() {
    setBusy(true)
    setError('')
    try {
      const r = await callApi('parse-appointment', { text, today })
      openDraft(r, text.trim())
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const recorder = useRecorder({
    maxSeconds: MAX_SECONDS,
    onDone: async (rec) => {
      setBusy(true)
      setError('')
      try {
        const r = await callApi('parse-appointment', { audio: await toBase64(rec.blob), mimeType: rec.mimeType, today })
        openDraft(r, r.heard)
      } catch (e) {
        setError(e.status === 422 ? 'Kin couldn’t hear that clearly. Try again somewhere quiet.' : e.message)
      } finally {
        setBusy(false)
        recorder.reset()
      }
    },
  })

  async function startRecording() {
    setSaved('')
    const ok = await recorder.start()
    if (!ok) {
      setError(
        recorder.error === 'no-mic' || canRecord()
          ? 'Allow the microphone for Kin in your browser, then try again.'
          : 'Voice doesn’t work in this browser (it needs https). Type the visit instead.',
      )
      if (!canRecord()) setMode('text')
    }
  }

  function byHand(date = '') {
    openDraft({ ...EMPTY, date, unclear: [] }, '')
    composer.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function closeDraft() {
    setDraft(null)
    setHeard('')
    setError('')
  }

  async function save() {
    if (!draft.kind_en.trim() || !draft.date) return setError('Add who is coming and the date')
    setBusy(true)
    setError('')
    const { error } = await supabase.from('appointments').insert({
      patient_id: pid,
      original_text: heard || `${draft.kind_en} (added by hand)`,
      kind_en: draft.kind_en.trim(),
      kind_id: draft.kind_id.trim() || null,
      visit_date: draft.date,
      visit_time: draft.time || null,
      place: draft.place,
      note_en: draft.note_en.trim() || null,
      note_id: draft.note_id.trim() || null,
    })
    setBusy(false)
    if (error) return setError(error.message)
    setSaved(`${draft.kind_en} on ${longDate(draft.date)} saved. The helper sees it in Bahasa Indonesia.`)
    setMonth(monthOf(draft.date))
    setSelected(draft.date)
    setText('')
    closeDraft()
    load()
  }

  async function cancelVisit(id) {
    const { error } = await supabase.from('appointments').update({ status: 'cancelled' }).eq('id', id)
    if (error) setError(error.message)
    else load()
  }

  const set = (patch) => setDraft((d) => ({ ...d, ...patch }))
  const flag = (field) => (unclear.includes(field) ? <span className="badge badge-warn">Check this</span> : null)

  const upcoming = (visits ?? []).filter((v) => v.visit_date >= today)
  const next = upcoming[0]
  const thisWeek = upcoming.filter((v) => daysBetween(today, v.visit_date) <= 7)
  const later = upcoming.filter((v) => daysBetween(today, v.visit_date) > 7)
  const onSelected = (visits ?? []).filter((v) => v.visit_date === selected)

  return (
    <main className="screen has-tabs">
      {/* Back steps out of the form first, then leaves the page */}
      <TopBar back="/family" onBack={draft ? () => (closeDraft(), true) : undefined} />
      <header className="hero">
        <h1>Visits</h1>
        <p className="hero-sub">Who is coming to see {name}, and when. The helper sees each visit in Bahasa Indonesia.</p>
      </header>

      {error && <p className="error cal-msg" role="alert">{error}</p>}
      {saved && (
        <p className="headline headline-ok" role="status">
          <Icon name="check" />
          <span>{saved}</span>
        </p>
      )}

      {/* ---------- Next visit ---------- */}
      {!visits && !error && <div className="skeleton next-skeleton" />}
      {visits && next && (
        <section className="next-visit" aria-label="Next visit">
          <div className="next-top">
            <span className="next-eyebrow">Next visit</span>
            <span className="next-count">{countdown(next.visit_date, today)}</span>
          </div>
          <div className="next-main">
            <DateTile date={next.visit_date} tone="dark" />
            <div>
              <div className="next-kind">{next.kind_en}</div>
              <div className="next-when">
                {whenLabel(next.visit_date, today)}
                {next.visit_time ? ` · ${next.visit_time.slice(0, 5)}` : ' · time not set'}
              </div>
            </div>
          </div>
          <div className="next-facts">
            <span><Icon name="pin" size={16} />{placeLabel(next.place)}{next.note_en ? ` · ${next.note_en}` : ''}</span>
            {next.kind_id && <span><Icon name="speaker" size={16} />Helper sees “{next.kind_id}”</span>}
          </div>
        </section>
      )}
      {visits && !next && (
        <div className="card empty-next">
          <Icon name="calendar" size={28} />
          <div>
            <strong>No visits coming up</strong>
            <span>Say or type the next one below.</span>
          </div>
        </div>
      )}

      {/* ---------- Month overview ---------- */}
      <section className="section">
        <div className="card month">
          <div className="month-head">
            <button className="icon-btn" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">
              <Icon name="back" size={20} />
            </button>
            <div className="month-title">
              <strong>{monthName(month)}</strong>
              <span>{(visits ?? []).filter((v) => monthOf(v.visit_date) === month).length || 'No'} visits</span>
            </div>
            <button className="icon-btn" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">
              <Icon name="chevron" size={20} />
            </button>
          </div>
          <MonthGrid month={month} today={today} selected={selected} visits={visits ?? []} restDays={settings.helper_rest_days} onPick={setSelected} />
          <div className="legend">
            <span><i className="lg-dot" /> Visit</span>
            {settings.helper_rest_days.length > 0 && <span><i className="lg-rest" /> Helper’s rest day</span>}
            <span><i className="lg-today" /> Today</span>
          </div>
        </div>

        <div className="day-agenda">
          <div className="section-head">
            <h2>{dayTitle(selected, today)}</h2>
            {settings.helper_rest_days.includes(isoDay(selected)) && <span className="badge">Helper’s rest day</span>}
          </div>
          {onSelected.length === 0 ? (
            <div className="agenda-empty">
              <span>Nothing on this day.</span>
              {selected >= today && (
                <button className="link" onClick={() => byHand(selected)}>
                  <Icon name="plus" size={18} /> Add a visit
                </button>
              )}
            </div>
          ) : (
            <ul className="list">
              {onSelected.map((v) => <VisitItem key={v.id} v={v} today={today} onCancel={() => cancelVisit(v.id)} />)}
            </ul>
          )}
        </div>
      </section>

      {/* ---------- Add a visit ---------- */}
      <section className="section composer" ref={composer}>
        <h2>Add a visit</h2>

        {!draft && (
          <div className="card stack">
            <div className="segmented" role="tablist">
              <button role="tab" aria-selected={mode === 'voice'} disabled={busy || recorder.status === 'recording'} onClick={() => setMode('voice')}>
                <Icon name="mic" size={18} /> Say it
              </button>
              <button role="tab" aria-selected={mode === 'text'} disabled={busy || recorder.status === 'recording'} onClick={() => setMode('text')}>
                <Icon name="keyboard" size={18} /> Type it
              </button>
            </div>

            {mode === 'voice' && !busy && recorder.status !== 'recording' && (
              <>
                <button className="record-btn" onClick={startRecording}>
                  <span className="record-icon"><Icon name="mic" size={26} stroke={2.2} /></span>
                  Tap and say the visit
                </button>
                <p className="hint center">“Physio coming to the house next Tuesday at 3pm”</p>
              </>
            )}

            {mode === 'voice' && recorder.status === 'recording' && (
              <>
                <button className="record-btn is-recording" onClick={recorder.stop}>
                  <span className="record-icon"><Icon name="stop" size={22} /></span>
                  Done · {recorder.seconds}s / {MAX_SECONDS}s
                </button>
                <p className="hint center" role="status">Listening… say who, which day, what time and where.</p>
              </>
            )}

            {mode === 'text' && (
              <>
                <label className="field">
                  <span>Type it like a message</span>
                  <textarea
                    rows={3}
                    placeholder="There's physiotherapist on the 25th, home visit"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />
                </label>
                <button className="btn" disabled={busy || !text.trim()} onClick={readText}>
                  {busy ? 'Reading…' : 'Fill in the details'}
                </button>
              </>
            )}

            {busy && mode === 'voice' && (
              <p className="working" role="status"><span className="spinner" aria-hidden="true" /> Kin is writing it down…</p>
            )}

            <button className="link by-hand" onClick={() => byHand('')}>Or fill it in by hand</button>
          </div>
        )}

        {draft && (
          <div className="card stack draft-visit">
            {heard && (
              <blockquote className="heard">
                <span className="heard-label">Kin heard</span>
                “{heard}”
              </blockquote>
            )}
            <p className="hint">Check each detail. Nothing is saved until you tick the box.</p>
            <label className="field">
              <span>Who or what {flag('kind')}</span>
              <input value={draft.kind_en} placeholder="e.g. Physiotherapist" onChange={(e) => set({ kind_en: e.target.value })} />
            </label>
            <div className="row-2">
              <label className="field">
                <span>Date {flag('date')}</span>
                <input type="date" min={today} value={draft.date} onChange={(e) => set({ date: e.target.value })} />
              </label>
              <label className="field">
                <span>Time {flag('time')}</span>
                <input type="time" value={draft.time} onChange={(e) => set({ time: e.target.value })} />
              </label>
            </div>
            <label className="field">
              <span>Where {flag('place')}</span>
              <select value={draft.place} onChange={(e) => set({ place: e.target.value })}>
                <option value="home">Home visit</option>
                <option value="clinic">Clinic or hospital</option>
                <option value="other">Somewhere else</option>
              </select>
            </label>
            <label className="field">
              <span>Note <span className="field-hint">(optional)</span></span>
              <input value={draft.note_en} placeholder="e.g. Bring the medicine box" onChange={(e) => set({ note_en: e.target.value })} />
            </label>
            <div className="helper-sees">
              <span className="field">What the helper sees (Bahasa Indonesia)</span>
              <input aria-label="Visit, in Bahasa Indonesia" value={draft.kind_id} placeholder="e.g. Fisioterapis" onChange={(e) => set({ kind_id: e.target.value })} />
              <input aria-label="Note, in Bahasa Indonesia" value={draft.note_id} placeholder="Catatan (boleh kosong)" onChange={(e) => set({ note_id: e.target.value })} />
            </div>
            <label className="tick">
              <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
              I’ve checked these details
            </label>
            <div className="row-2">
              <button className="btn btn-quiet" disabled={busy} onClick={closeDraft}>Cancel</button>
              <button className="btn" disabled={busy || !checked} onClick={save}>{busy ? 'Saving…' : 'Save visit'}</button>
            </div>
          </div>
        )}
      </section>

      {/* ---------- Coming up ---------- */}
      {upcoming.length > 0 && (
        <section className="section">
          <h2>Coming up</h2>
          {thisWeek.length > 0 && (
            <>
              <p className="eyebrow">Next 7 days</p>
              <ul className="list">
                {thisWeek.map((v) => <VisitItem key={v.id} v={v} today={today} onCancel={() => cancelVisit(v.id)} />)}
              </ul>
            </>
          )}
          {later.length > 0 && (
            <>
              <p className="eyebrow">Later</p>
              <ul className="list">
                {later.map((v) => <VisitItem key={v.id} v={v} today={today} onCancel={() => cancelVisit(v.id)} />)}
              </ul>
            </>
          )}
        </section>
      )}

      <TabBar />
    </main>
  )
}

// "Today · 8 Dec", "Tomorrow · 9 Dec", "Thu 10 Dec"
function dayTitle(date, today) {
  const n = daysBetween(today, date)
  if (n !== 0 && n !== 1) return whenLabel(date, today)
  const short = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`))
  return `${whenLabel(date, today)} · ${short}`
}

// ---------------- Month grid ----------------

function MonthGrid({ month, today, selected, visits, restDays, onPick }) {
  const first = `${month}-01`
  const offset = isoDay(first) - 1 // Monday first
  const count = daysIn(month)
  const byDay = {}
  visits.forEach((v) => (byDay[v.visit_date] = (byDay[v.visit_date] ?? 0) + 1))

  const cells = []
  for (let i = 0; i < offset; i++) cells.push(<span key={`b${i}`} />)
  for (let d = 1; d <= count; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`
    const n = byDay[date] ?? 0
    const cls = [
      'day',
      date === today && 'is-today',
      date === selected && 'is-selected',
      date < today && 'is-past',
      restDays.includes(isoDay(date)) && 'is-rest',
    ]
      .filter(Boolean)
      .join(' ')
    cells.push(
      <button key={date} className={cls} onClick={() => onPick(date)} aria-pressed={date === selected} aria-label={`${longDate(date)}${n ? `, ${n} visit${n > 1 ? 's' : ''}` : ''}`}>
        <span className="day-num">{d}</span>
        <span className="day-dots" aria-hidden="true">
          {Array.from({ length: Math.min(n, 3) }, (_, i) => <i key={i} />)}
        </span>
      </button>,
    )
  }

  return (
    <div className="grid" role="group" aria-label="Month">
      {WEEKDAYS.map((w, i) => <span key={i} className="wd" aria-hidden="true">{w}</span>)}
      {cells}
    </div>
  )
}

// ---------------- One visit ----------------

function VisitItem({ v, today, onCancel }) {
  const [confirming, setConfirming] = useState(false)
  const past = v.visit_date < today
  return (
    <li className={`card visit-row visit-item ${past ? 'is-past' : ''}`}>
      <DateTile date={v.visit_date} />
      <div className="visit-row-text">
        <strong>{v.kind_en}</strong>
        <span>
          {v.visit_time ? v.visit_time.slice(0, 5) : 'No time set'} · {placeLabel(v.place)}
        </span>
        {v.note_en && <span className="visit-row-note">{v.note_en}</span>}
        {v.kind_id && <span className="visit-id">Helper sees: {v.kind_id}{v.note_id ? ` · ${v.note_id}` : ''}</span>}
        {!past && !confirming && (
          <button className="link cancel-link" onClick={() => setConfirming(true)}>Cancel visit</button>
        )}
        {confirming && (
          <span className="cancel-confirm">
            Cancel it? The helper stops seeing it.
            <button className="link danger" onClick={onCancel}>Yes, cancel</button>
            <button className="link" onClick={() => setConfirming(false)}>Keep</button>
          </span>
        )}
      </div>
    </li>
  )
}
