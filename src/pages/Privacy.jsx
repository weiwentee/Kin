import { useCallback, useEffect, useState } from 'react'
import TopBar from '../components/TopBar'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { callApi } from '../lib/api'
import { useCareSettings } from '../lib/careSettings'
import { ACTION_LABELS } from '../lib/audit'
import { clock, shortDate } from '../lib/time'

// Family: Care & privacy.
// 1. What Kin holds right now, and how long it keeps it (auto-deleted daily by api/purge.js)
// 2. The helper's rest day (the family gives the doses that day)
// 3. Who opened what, and when (access log)

const DAYS = [
  [1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [7, 'Sun'],
]

export default function Privacy() {
  const { member, session } = useAuth()
  const pid = member?.patient_id
  const [settings, reloadSettings] = useCareSettings(pid)
  const [held, setHeld] = useState(null)
  const [log, setLog] = useState(null)
  const [roles, setRoles] = useState({})
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!pid) return
    const count = (table, build = (q) => q) =>
      build(supabase.from(table).select('id', { count: 'exact', head: true }).eq('patient_id', pid))
    try {
      const [notes, voice, doses, photos, oldestNote, oldestDose, entries, circle] = await Promise.all([
        count('notes'),
        count('notes', (q) => q.not('audio_path', 'is', null)),
        count('dose_logs'),
        count('dose_logs', (q) => q.not('photo_path', 'is', null)),
        supabase.from('notes').select('created_at').eq('patient_id', pid).order('created_at').limit(1),
        supabase.from('dose_logs').select('scheduled_for').eq('patient_id', pid).order('scheduled_for').limit(1),
        supabase.from('access_log').select('id, user_id, action, target_id, detail, at').eq('patient_id', pid).order('at', { ascending: false }).limit(30),
        supabase.from('care_members').select('user_id, role').eq('patient_id', pid),
      ])
      const oldest = [oldestNote.data?.[0]?.created_at, oldestDose.data?.[0]?.scheduled_for].filter(Boolean).sort()[0]
      setHeld({ notes: notes.count ?? 0, voice: voice.count ?? 0, doses: doses.count ?? 0, photos: photos.count ?? 0, oldest })
      setLog(entries.error ? [] : entries.data) // empty until migration 007 is run
      setRoles(Object.fromEntries((circle.data ?? []).map((m) => [m.user_id, m.role])))
    } catch (e) {
      setError(e.message)
    }
  }, [pid])

  useEffect(() => {
    load()
  }, [load])

  async function save(patch, done) {
    setError('')
    setMessage('')
    const { error } = await supabase.from('patients').update(patch).eq('id', pid)
    if (error) return setError(`Could not save. Has migration 007 been run? (${error.message})`)
    await reloadSettings()
    setMessage(done)
  }

  function toggleRestDay(d) {
    const days = settings.helper_rest_days.includes(d)
      ? settings.helper_rest_days.filter((x) => x !== d)
      : [...settings.helper_rest_days, d].sort()
    save({ helper_rest_days: days }, 'Rest days saved')
  }

  async function deleteNow() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const r = await callApi('purge', {}, { token: session?.access_token })
      setMessage(`Deleted ${r.notes} notes, ${r.doses} dose records, ${r.photos} photos and ${r.voice} voice notes older than ${r.days} days.`)
      load()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="screen">
      <TopBar back="/family" />
      <header className="hero">
        <h1>Care &amp; privacy</h1>
        <p className="hero-sub">What Kin keeps, the helper’s rest days, and who opened what.</p>
      </header>

      {error && <p className="error" role="alert">{error}</p>}
      {message && <div className="headline headline-ok" role="status">{message}</div>}


      <section className="section">
        <h2>What Kin keeps</h2>
        <div className="card stack">
          {!held && <p className="muted">Loading…</p>}
          {held && (
            <>
              <div className="fam-row"><span>Helper notes</span><strong>{held.notes}</strong></div>
              <div className="fam-row"><span>…with voice recordings</span><strong>{held.voice}</strong></div>
              <div className="fam-row"><span>Dose records</span><strong>{held.doses}</strong></div>
              <div className="fam-row"><span>…with photos</span><strong>{held.photos}</strong></div>
              <p className="hint">{held.oldest ? `Oldest record: ${shortDate(held.oldest)}` : 'No records yet'}</p>
            </>
          )}
          <label className="field">
            <span>Delete notes, dose records and photos after</span>
            <select
              value={settings.retention_days}
              onChange={(e) => save({ retention_days: Number(e.target.value) }, 'Saved. Kin checks once a day.')}
            >
              <option value={7}>7 days (enough for a weekly doctor summary)</option>
              <option value={14}>14 days</option>
              <option value={30}>30 days</option>
            </select>
          </label>
          <p className="hint">Medicines and label photos stay while they’re on the schedule. Kin never asks for NRIC, address or full names.</p>
          <button className="btn btn-secondary" disabled={busy} onClick={deleteNow}>
            {busy ? 'Deleting…' : `Delete anything older than ${settings.retention_days} days now`}
          </button>
        </div>
      </section>

      <section className="section">
        <h2>Helper’s rest day</h2>
        <p className="muted">On these days the family gives the doses. Kin shows tick buttons on your home screen, and the log records who gave each one.</p>
        <div className="chips" role="group" aria-label="Rest days">
          {DAYS.map(([d, label]) => (
            <button
              key={d}
              className="chip"
              aria-pressed={settings.helper_rest_days.includes(d)}
              onClick={() => toggleRestDay(d)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="section">
        <h2>Who opened what</h2>
        {log?.length === 0 && <p className="muted">Nothing yet. Opening a photo or voice note, or making a summary, adds a line here.</p>}
        <ul className="list">
          {log?.map((e) => (
            <li key={e.id} className="card">
              <div className="log-meta">{shortDate(e.at)} · {clock(e.at)}</div>
              <div>
                {ACTION_LABELS[e.action] ?? e.action}
                {e.user_id ? ` · by ${roles[e.user_id] ?? 'someone no longer in the circle'}` : ''}
              </div>
              {e.detail && <div className="muted">{e.detail}</div>}
            </li>
          ))}
        </ul>
        <p className="hint">Lines can be added but never edited or deleted, even by family. Kin keeps them for 30 days.</p>
      </section>
    </main>
  )
}
