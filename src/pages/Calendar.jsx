import { useCallback, useEffect, useState } from 'react'
import TopBar from '../components/TopBar'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { callApi } from '../lib/api'
import { todaySG } from '../lib/time'

// Family: type a visit in plain English, Kin fills in the fields, the family checks them, then saves.
// The helper sees it on her home screen in Bahasa Indonesia (UpcomingVisits).

const EMPTY = { kind_en: '', kind_id: '', date: '', time: '', place: 'home', note_en: '', note_id: '' }

export default function Calendar() {
  const { member } = useAuth()
  const pid = member?.patient_id
  const today = todaySG()

  const [text, setText] = useState('')
  const [draft, setDraft] = useState(null)
  const [unclear, setUnclear] = useState([])
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [visits, setVisits] = useState(null)

  const load = useCallback(async () => {
    if (!pid) return
    const { data, error } = await supabase
      .from('appointments')
      .select('*')
      .eq('patient_id', pid)
      .eq('status', 'confirmed')
      .gte('visit_date', today)
      .order('visit_date')
    if (error) setError(error.message)
    else setVisits(data)
  }, [pid, today])

  useEffect(() => {
    load()
  }, [load])

  async function readMessage() {
    setBusy(true)
    setError('')
    try {
      const r = await callApi('parse-appointment', { text, today })
      setDraft({ ...EMPTY, ...r, date: r.date ?? '', time: r.time ?? '', place: r.place ?? 'home' })
      setUnclear(r.unclear)
      setChecked(false)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    if (!draft.kind_en.trim() || !draft.date) return setError('Add who is coming and the date')
    setBusy(true)
    setError('')
    const { error } = await supabase.from('appointments').insert({
      patient_id: pid,
      original_text: text.trim(),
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
    setText('')
    setDraft(null)
    load()
  }

  async function cancel(id) {
    const { error } = await supabase.from('appointments').update({ status: 'cancelled' }).eq('id', id)
    if (error) setError(error.message)
    else load()
  }

  const set = (patch) => setDraft((d) => ({ ...d, ...patch }))
  const flag = (field) => (unclear.includes(field) ? <span className="badge badge-warn">Check this</span> : null)

  return (
    <main className="screen">
      <TopBar back="/family" />
      <h1>Visits</h1>
      <p className="muted">Type it like a message. Kin fills in the details and shows it to the helper in Bahasa Indonesia.</p>

      {error && <p className="error" role="alert">{error}</p>}

      {!draft && (
        <div className="stack">
          <label className="field">
            <span>New visit</span>
            <textarea
              rows={3}
              placeholder="There's physiotherapist on the 25th of July, home visit"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <button className="btn" disabled={busy || !text.trim()} onClick={readMessage}>
            {busy ? 'Reading…' : 'Fill in the details'}
          </button>
        </div>
      )}

      {draft && (
        <section className="card stack">
          <p className="muted">You typed: “{text}”</p>
          <label className="field">
            <span>Who / what {flag('kind')}</span>
            <input value={draft.kind_en} onChange={(e) => set({ kind_en: e.target.value })} />
          </label>
          <label className="field">
            <span>Date {flag('date')}</span>
            <input type="date" min={today} value={draft.date} onChange={(e) => set({ date: e.target.value })} />
          </label>
          <label className="field">
            <span>Time (optional) {flag('time')}</span>
            <input type="time" value={draft.time} onChange={(e) => set({ time: e.target.value })} />
          </label>
          <label className="field">
            <span>Where {flag('place')}</span>
            <select value={draft.place} onChange={(e) => set({ place: e.target.value })}>
              <option value="home">Home visit</option>
              <option value="clinic">Clinic / hospital</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label className="field">
            <span>Note</span>
            <input value={draft.note_en} onChange={(e) => set({ note_en: e.target.value })} />
          </label>
          <label className="field">
            <span>What the helper will see (Bahasa Indonesia)</span>
            <input value={draft.kind_id} onChange={(e) => set({ kind_id: e.target.value })} />
            <input value={draft.note_id} onChange={(e) => set({ note_id: e.target.value })} />
          </label>
          <label className="tick">
            <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
            I’ve checked these details
          </label>
          <button className="btn" disabled={busy || !checked} onClick={save}>Save and tell the helper</button>
          <button className="btn btn-secondary" onClick={() => setDraft(null)}>Back</button>
        </section>
      )}

      <section className="section">
        <h2>Coming up</h2>
        {visits?.length === 0 && <p className="muted">No visits yet.</p>}
        <ul className="list">
          {visits?.map((v) => (
            <li key={v.id} className="card">
              <strong>{v.visit_date}{v.visit_time ? ` · ${v.visit_time.slice(0, 5)}` : ''}</strong> {v.kind_en}
              <div className="muted">{v.place === 'home' ? 'Home visit' : v.place === 'clinic' ? 'Clinic' : 'Other'}{v.note_en ? ` · ${v.note_en}` : ''}</div>
              <button className="link" onClick={() => cancel(v.id)}>Cancel visit</button>
            </li>
          ))}
        </ul>
      </section>
    </main>
  )
}
