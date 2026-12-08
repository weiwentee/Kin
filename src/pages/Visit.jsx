import { useCallback, useEffect, useRef, useState } from 'react'
import TopBar from '../components/TopBar'
import TabBar from '../components/TabBar'
import Icon from '../components/Icon'
import { useBackCloses } from '../components/Sheet'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { callApi } from '../lib/api'
import { photoLink } from '../lib/doses'
import { logAccess, patientFromPath } from '../lib/audit'
import { addDays, clock, dayRange, shortDate, todaySG } from '../lib/time'
import { formatAmount, hhmm, unitLabel } from '../lib/slots'
import './Visit.css'

// Visit prep: the last 7 days of medicines, doses and notes -> a one-page summary
// plus questions for the doctor. Every line carries chips that open the record it
// came from (the API already drops lines without a real source).
// The last summary is kept on this phone so the page still works on bad wifi.

const cacheKey = (pid) => `kin-summary-${pid}`

function readCache(pid) {
  try {
    return JSON.parse(localStorage.getItem(cacheKey(pid))) ?? null
  } catch {
    return null
  }
}

function writeCache(pid, value) {
  try {
    localStorage.setItem(cacheKey(pid), JSON.stringify(value))
  } catch {
    // storage full or blocked: the summary still shows, it just isn't kept
  }
}

// "2026-12-05 08:30" in Singapore time: easy for the AI to turn into "5 Dec"
function sgStamp(ts) {
  if (!ts) return null
  const d = new Date(ts)
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore' }).format(d)
  return `${date} ${clock(d)}`
}

export default function Visit() {
  const { member } = useAuth()
  const pid = member?.patient_id
  const name = member?.patients?.display_name ?? 'Ah Ma'
  const today = todaySG()

  const [records, setRecords] = useState(null) // { byId, payload, roles }
  const [summary, setSummary] = useState(() => (pid ? readCache(pid) : null))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(null) // the source being shown
  const autoRan = useRef(false)

  // Ask Kin for the summary of these records.
  const summarise = useCallback(
    async (payload) => {
      setBusy(true)
      setError('')
      try {
        const r = await callApi('summarise', payload)
        logAccess(pid, 'make_summary')
        const value = { ...r, made_at: new Date().toISOString() }
        setSummary(value)
        writeCache(pid, value)
      } catch (e) {
        setError(`Could not make the summary: ${e.message}`)
      } finally {
        setBusy(false)
      }
    },
    [pid],
  )

  // Load the week from the database. The first time (nothing saved yet), make a summary straight away.
  const load = useCallback(async () => {
    if (!pid) return
    const from = dayRange(addDays(today, -6)).from
    try {
      const [m, d, n, c] = await Promise.all([
        supabase
          .from('medicines')
          .select('*') // '*' so it still works before migration 005 adds stopped_at
          .eq('patient_id', pid),
        supabase
          .from('dose_logs')
          .select('id, status, scheduled_for, logged_at, logged_by, photo_path, schedule_items(time_of_day, dose_amount, dose_unit, medicines(name, strength))')
          .eq('patient_id', pid)
          .gte('scheduled_for', from)
          .order('scheduled_for'),
        supabase
          .from('notes')
          .select('id, kind, author, audio_path, original_text, original_lang, translated_text, created_at')
          .eq('patient_id', pid)
          .gte('created_at', from)
          .order('created_at'),
        supabase.from('care_members').select('user_id, role').eq('patient_id', pid),
      ])
      for (const r of [m, d, n, c]) if (r.error) throw r.error

      const roles = Object.fromEntries(c.data.map((x) => [x.user_id, x.role]))
      const byId = {}
      m.data.forEach((rec) => (byId[rec.id] = { type: 'medicine', rec }))
      d.data.forEach((rec) => (byId[rec.id] = { type: 'dose', rec }))
      n.data.forEach((rec) => (byId[rec.id] = { type: 'note', rec }))

      // What the AI sees: only what it needs, no names of people and no audio.
      const payload = {
        medicines: m.data.map((x) => ({
          id: x.id,
          name: x.name,
          strength: x.strength,
          status: x.status,
          confirmed_on: sgStamp(x.confirmed_at ?? x.created_at),
          stopped_on: sgStamp(x.stopped_at),
        })),
        doses: d.data.map((x) => ({
          id: x.id,
          medicine: `${x.schedule_items?.medicines?.name ?? ''} ${x.schedule_items?.medicines?.strength ?? ''}`.trim(),
          due_at: sgStamp(x.scheduled_for),
          given_at: x.status === 'taken' ? sgStamp(x.logged_at) : null,
          status: x.status,
        })),
        notes: n.data.map((x) => ({
          id: x.id,
          at: sgStamp(x.created_at),
          from: roles[x.author] ?? 'family',
          text: x.translated_text ?? x.original_text,
        })),
      }
      setRecords({ byId, payload, roles })

      const total = m.data.length + d.data.length + n.data.length
      if (total > 0 && !readCache(pid) && !autoRan.current) {
        autoRan.current = true
        await summarise(payload)
      }
    } catch (e) {
      setError(e.message)
    }
  }, [pid, today, summarise])

  useEffect(() => {
    load()
  }, [load])

  const total = records ? Object.keys(records.byId).length : 0

  return (
    <main className="screen visit has-tabs">
      <TopBar back="/health" onBack={open ? () => (setOpen(null), true) : undefined} />
      <header className="hero">
        <h1>Doctor visit</h1>
        <p className="hero-sub">
          {name}’s last 7 days, {shortDate(`${addDays(today, -6)}T12:00:00+08:00`)} to {shortDate(`${today}T12:00:00+08:00`)}.
          Tap a chip to see where a line came from.
        </p>
      </header>

      {error && <p className="error visit-error" role="alert">{error}</p>}
      {!records && !error && <div className="skeleton" />}
      {records && total === 0 && <p className="card">Nothing was recorded this week yet.</p>}

      {busy && !summary && (
        <p className="card working" role="status"><span className="spinner" aria-hidden="true" /> Kin is reading the week…</p>
      )}

      {summary && (
        <>
          <section className="section">
            <h2>This week</h2>
            <SummaryList items={summary.lines} records={records} onOpen={setOpen} />
          </section>

          {summary.questions?.length > 0 && (
            <section className="section">
              <h2>Questions to ask the doctor</h2>
              <SummaryList items={summary.questions} records={records} onOpen={setOpen} ordered />
            </section>
          )}

          <p className="hint">
            Made {shortDate(summary.made_at)} at {clock(summary.made_at)}.
            {summary.dropped > 0 && ` Kin removed ${summary.dropped} line${summary.dropped > 1 ? 's' : ''} that had no source.`}
          </p>
          <p className="hint">Kin only organises what was recorded. It does not diagnose or suggest dose changes; ask the doctor.</p>
        </>
      )}

      <div className="stack no-print">
        <button className="btn" disabled={!records || busy || total === 0} onClick={() => summarise(records.payload)}>
          {busy ? 'Updating…' : summary ? 'Update with the latest notes' : 'Make the summary'}
        </button>
        {summary && <button className="btn btn-secondary" onClick={() => window.print()}>Print or save as PDF</button>}
      </div>

      {open && <SourceSheet source={open} roles={records.roles} onClose={() => setOpen(null)} />}
      <TabBar />
    </main>
  )
}

// ---------------- Lines with source chips ----------------

function SummaryList({ items, records, onOpen, ordered }) {
  const List = ordered ? 'ol' : 'ul'
  return (
    <List className="sum-list">
      {items.map((item, i) => {
        const sources = records ? item.source_ids.map((id) => records.byId[id]).filter(Boolean) : []
        return (
          <li key={i} className="card">
            <div>{item.text}</div>
            {sources.length > 0 && (
              <div className="chips">
                {sources.map((s) => (
                  <button key={s.rec.id} className="chip src-chip" onClick={() => onOpen(s)}>
                    <Icon name={s.type === 'note' ? 'mic' : s.type === 'dose' ? 'check' : 'pill'} size={15} stroke={2.4} />
                    {chipLabel(s)}
                  </button>
                ))}
              </div>
            )}
          </li>
        )
      })}
    </List>
  )
}

function chipLabel({ type, rec }) {
  if (type === 'note') return `Note ${shortDate(rec.created_at)}`
  if (type === 'dose') {
    const med = rec.schedule_items?.medicines?.name ?? 'Dose'
    return `${med} ${shortDate(rec.scheduled_for)} ${clock(rec.scheduled_for)}`
  }
  return `${rec.name} ${rec.strength ?? ''}`.trim()
}

// ---------------- Source detail (bottom sheet) ----------------

function SourceSheet({ source, roles, onClose }) {
  const closeBtn = useRef(null)
  useBackCloses(onClose)

  useEffect(() => {
    closeBtn.current?.focus()
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const { type, rec } = source
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Source" onClick={(e) => e.stopPropagation()}>
        {type === 'note' && <NoteSource rec={rec} roles={roles} />}
        {type === 'dose' && <DoseSource rec={rec} roles={roles} />}
        {type === 'medicine' && <MedicineSource rec={rec} />}
        <button ref={closeBtn} className="btn btn-secondary sheet-close" onClick={onClose}>Close</button>
      </div>
    </div>
  )
}

function NoteSource({ rec, roles }) {
  const who = roles[rec.author] === 'helper' ? 'the helper' : 'the family'
  return (
    <>
      <h2>Note from {who}</h2>
      <p className="muted">{shortDate(rec.created_at)} at {clock(rec.created_at)} · {rec.kind === 'voice' ? 'voice note' : 'typed note'}</p>
      <p className="src-text">{rec.translated_text ?? 'Translation pending…'}</p>
      <div className="note-original-box">
        <span className="src-label">Original ({rec.original_lang === 'id' ? 'Bahasa Indonesia' : rec.original_lang})</span>
        <p>{rec.original_text}</p>
      </div>
      {rec.audio_path && <PrivateMedia bucket="voice-notes" path={rec.audio_path} kind="audio" label="▶ Play her voice note" />}
    </>
  )
}

function DoseSource({ rec, roles }) {
  const s = rec.schedule_items
  const who = roles[rec.logged_by] === 'helper' ? 'the helper' : 'the family'
  const status = { taken: '✓ Taken', missed: '✗ Missed', skipped: 'Skipped' }[rec.status] ?? rec.status
  return (
    <>
      <h2>Dose log</h2>
      <p className="muted">Recorded in Kin’s dose log, not by AI.</p>
      <dl className="src-facts">
        <dt>Medicine</dt>
        <dd>{s?.medicines?.name} {s?.medicines?.strength} · {formatAmount(s?.dose_amount ?? 1)} {unitLabel(s?.dose_unit ?? 'tablet')}</dd>
        <dt>Due</dt>
        <dd>{shortDate(rec.scheduled_for)} at {s ? hhmm(s.time_of_day) : clock(rec.scheduled_for)}</dd>
        <dt>Status</dt>
        <dd>{status}</dd>
        <dt>Ticked</dt>
        <dd>{clock(rec.logged_at)} by {who}</dd>
      </dl>
      {rec.photo_path && <DosePhoto path={rec.photo_path} />}
    </>
  )
}

function MedicineSource({ rec }) {
  return (
    <>
      <h2>{rec.name} {rec.strength}</h2>
      <p className="muted">
        {rec.status === 'stopped'
          ? `Stopped${rec.stopped_at ? ` ${shortDate(rec.stopped_at)}` : ''}`
          : rec.status === 'draft'
            ? 'Not confirmed yet'
            : 'Current medicine'} · confirmed by the
        family {shortDate(rec.confirmed_at ?? rec.created_at)}
      </p>
      {rec.instructions_en && <p className="src-text">{rec.instructions_en}</p>}
      {rec.label_photo_path && <PrivateMedia bucket="label-photos" path={rec.label_photo_path} kind="image" label="Show the label photo" />}
    </>
  )
}

function DosePhoto({ path }) {
  const [url, setUrl] = useState(null)
  const [failed, setFailed] = useState(false)
  if (url) return <img className="src-photo" src={url} alt="Photo taken when the dose was given" />
  return (
    <button
      className="link"
      onClick={() => photoLink(path).then(setUrl, () => setFailed(true))}
    >
      <Icon name="camera" size={18} />
      {failed ? 'Could not load photo' : 'View the dose photo'}
    </button>
  )
}

// A file from a private bucket, through a link that works for 5 minutes.
function PrivateMedia({ bucket, path, kind, label }) {
  const [url, setUrl] = useState(null)
  const [failed, setFailed] = useState(false)

  async function show() {
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 300)
    if (error) return setFailed(true)
    setUrl(data.signedUrl)
    logAccess(patientFromPath(path), kind === 'audio' ? 'play_voice' : 'view_label', path)
  }

  if (url && kind === 'audio') return <audio className="src-audio" controls autoPlay src={url} />
  if (url) return <img className="src-photo" src={url} alt="Medicine label photo" />
  return (
    <button className="link" onClick={show}>
      {failed ? 'Could not load the file' : label}
    </button>
  )
}
