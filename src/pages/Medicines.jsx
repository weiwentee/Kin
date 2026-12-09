import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import TopBar from '../components/TopBar'
import TabBar from '../components/TabBar'
import Icon from '../components/Icon'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { shortDate } from '../lib/time'
import { UNITS, formatAmount, hhmm, unitLabel } from '../lib/slots'
import './Medicines.css'
import PeriodChip from '../components/PeriodChip'
import { periodOf } from '../lib/periods'

// Medicines: the family sees what Ah Ma takes, and can change, stop or restart a medicine.
// Nothing is ever overwritten: a change saves a new version and stops the old one,
// so past dose logs and the visit summary still show what was true at the time.

// Update a medicine; if the stopped_at column doesn't exist yet (migration 005 not run), retry without it.
async function updateMedicine(id, patch) {
  let { error } = await supabase.from('medicines').update(patch).eq('id', id)
  if (error && 'stopped_at' in patch && /stopped_at/.test(error.message)) {
    const { stopped_at: _ignored, ...rest } = patch // eslint-disable-line no-unused-vars
    ;({ error } = await supabase.from('medicines').update(rest).eq('id', id))
  }
  if (error) throw error
}

export default function Medicines() {
  const { member, session } = useAuth()
  const pid = member?.patient_id
  const name = member?.patients?.display_name ?? 'Ah Ma'

  const [meds, setMeds] = useState(null)
  const [itemsByMed, setItemsByMed] = useState({})
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    if (!pid) return
    const [m, s] = await Promise.all([
      supabase.from('medicines').select('*').eq('patient_id', pid).order('name'),
      supabase
        .from('schedule_items')
        .select('id, medicine_id, time_of_day, days_of_week, dose_amount, dose_unit, note_en, note_id')
        .eq('patient_id', pid)
        .order('time_of_day'),
    ])
    if (m.error || s.error) {
      setError((m.error || s.error).message)
      return
    }
    const grouped = {}
    s.data.forEach((i) => (grouped[i.medicine_id] ??= []).push(i))
    setMeds(m.data)
    setItemsByMed(grouped)
  }, [pid])

  useEffect(() => {
    load()
  }, [load])

  const current = meds?.filter((m) => m.status === 'confirmed') ?? []
  const stopped = meds?.filter((m) => m.status === 'stopped') ?? []

  async function stop(med) {
    setError('')
    try {
      await updateMedicine(med.id, { status: 'stopped', stopped_at: new Date().toISOString() })
      setNotice(`${med.name} ${med.strength ?? ''} stopped. It is no longer on the helper’s list.`)
      await load()
    } catch (e) {
      setError(`Could not stop it: ${e.message}`)
    }
  }

  async function restart(med) {
    setError('')
    try {
      await updateMedicine(med.id, {
        status: 'confirmed',
        stopped_at: null,
        confirmed_by: session.user.id,
        confirmed_at: new Date().toISOString(),
      })
      setNotice(`${med.name} ${med.strength ?? ''} restarted from its next time today.`)
      await load()
    } catch (e) {
      setError(`Could not restart it: ${e.message}`)
    }
  }

  // A change = new version with the new dose/times, then the old one is stopped.
  async function change(med, form) {
    const oldItems = itemsByMed[med.id] ?? []
    const first = oldItems[0]
    const doseChanged =
      form.strength.trim() !== (med.strength ?? '') ||
      Number(form.amount) !== Number(first?.dose_amount ?? form.amount) ||
      form.unit !== (first?.dose_unit ?? form.unit)
    const times = form.times.filter((t) => t.time)

    const { data: created, error: insErr } = await supabase
      .from('medicines')
      .insert({
        patient_id: pid,
        name: med.name,
        strength: form.strength.trim() || null,
        form: med.form,
        // The label's wording no longer fits a new dose, so say plainly what the family changed.
        instructions_en: doseChanged
          ? `Changed by the family on ${shortDate(new Date().toISOString())}: ${formatAmount(form.amount)} ${unitLabel(form.unit)}${times.length ? ` at ${times.map((t) => t.time).join(', ')}` : ''}.`
          : med.instructions_en,
        instructions_id: doseChanged ? null : med.instructions_id,
        label_photo_path: med.label_photo_path,
        status: 'confirmed',
        confirmed_by: session.user.id,
        confirmed_at: new Date().toISOString(),
      })
      .select('id')
      .single()
    if (insErr) throw insErr

    if (times.length) {
      const { error: schedErr } = await supabase.from('schedule_items').insert(
        times.map((t) => ({
          patient_id: pid,
          medicine_id: created.id,
          time_of_day: t.time,
          days_of_week: first?.days_of_week ?? [1, 2, 3, 4, 5, 6, 7],
          dose_amount: Number(form.amount),
          dose_unit: form.unit,
          note_en: t.note_en || null,
          note_id: t.note_id || null,
        })),
      )
      if (schedErr) {
        await supabase.from('medicines').delete().eq('id', created.id)
        throw schedErr
      }
    }

    await updateMedicine(med.id, { status: 'stopped', stopped_at: new Date().toISOString() })
    setNotice(`${med.name} updated. The helper sees the new dose and times from the next dose today.`)
    await load()
  }

  return (
    <main className="screen has-tabs">
      <TopBar back="/family" />
      <header className="hero">
        <h1>Medicines</h1>
        <p className="hero-sub">What {name} takes now. Changes reach the helper’s list straight away.</p>
      </header>

      {error && <p className="error meds-msg" role="alert">{error}</p>}
      {notice && <p className="card meds-msg meds-notice" role="status">{notice}</p>}
      {!meds && !error && <div className="skeleton" />}

      {meds && (
        <>
          <section className="section">
            <h2>Taking now ({current.length})</h2>
            {current.length === 0 && <p className="card">No medicines yet.</p>}
            <ul className="list">
              {current.map((m) => (
                <MedicineCard
                  key={m.id}
                  med={m}
                  items={itemsByMed[m.id] ?? []}
                  onStop={() => stop(m)}
                  onChange={(form) => change(m, form)}
                  onDone={() => setNotice('')}
                />
              ))}
            </ul>
            <Link to="/setup" className="btn btn-secondary btn-block">
              <Icon name="camera" size={20} /> Add a medicine from its label
            </Link>
          </section>

          {stopped.length > 0 && (
            <details className="section stopped">
              <summary>Stopped ({stopped.length})</summary>
              <ul className="list">
                {stopped.map((m) => (
                  <StoppedCard key={m.id} med={m} current={current} onRestart={() => restart(m)} />
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      <TabBar />
    </main>
  )
}

// ---------------- One current medicine ----------------

function MedicineCard({ med, items, onStop, onChange, onDone }) {
  const [mode, setMode] = useState('view') // view | stop | edit
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(fn) {
    setBusy(true)
    setError('')
    try {
      await fn()
      setMode('view')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const first = items[0]
  return (
    <li className="card med">
      <div className="med-head">
        <strong>{med.name} {med.strength}</strong>
        {mode === 'view' && (
          <span className="med-actions">
            <button className="link" onClick={() => { onDone(); setMode('edit') }}>Change</button>
            <button className="link danger" onClick={() => { onDone(); setMode('stop') }}>Stop</button>
          </span>
        )}
      </div>

      {mode !== 'edit' && (
        <>
          {items.length ? (
            <ul className="med-times">
              {items.map((i) => (
                <li key={i.id}>
                  <PeriodChip period={periodOf(i.time_of_day)} time={hhmm(i.time_of_day)} size="sm" />
                  <span>
                    {formatAmount(i.dose_amount)} {unitLabel(i.dose_unit)}
                    {i.note_en ? ` · ${i.note_en}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="med-sub">Only when needed (not on the daily list)</p>
          )}
          {first && first.days_of_week.length < 7 && (
            <p className="med-sub">Only on {first.days_of_week.map((n) => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][n - 1]).join(', ')}</p>
          )}
          {med.instructions_en && <p className="med-sub">{med.instructions_en}</p>}
          <p className="med-sub">Confirmed {shortDate(med.confirmed_at ?? med.created_at)}</p>
          <Link to={`/supplies?medicine=${med.id}`} className="link track-link">
            <Icon name="box" size={17} /> Track stock
          </Link>
        </>
      )}

      {error && <p className="error">{error}</p>}

      {mode === 'stop' && (
        <div className="med-confirm">
          <p>Stop {med.name} {med.strength}? It leaves the helper’s list now. It stays in the history for the doctor visit.</p>
          <div className="row-2">
            <button className="btn btn-danger" disabled={busy} onClick={() => run(onStop)}>{busy ? 'Stopping…' : 'Stop it'}</button>
            <button className="btn btn-secondary" disabled={busy} onClick={() => setMode('view')}>Cancel</button>
          </div>
        </div>
      )}

      {mode === 'edit' && (
        <ChangeForm med={med} items={items} busy={busy} onCancel={() => setMode('view')} onSave={(form) => run(() => onChange(form))} />
      )}
    </li>
  )
}

function ChangeForm({ med, items, busy, onCancel, onSave }) {
  const first = items[0]
  const [form, setForm] = useState({
    strength: med.strength ?? '',
    amount: first?.dose_amount ?? 1,
    unit: first?.dose_unit ?? (med.form === 'capsule' ? 'capsule' : 'tablet'),
    times: items.map((i) => ({ time: hhmm(i.time_of_day), note_en: i.note_en, note_id: i.note_id })),
    checked: false,
  })
  const set = (patch) => setForm((f) => ({ ...f, ...patch }))
  const asNeeded = items.length === 0

  const problems = []
  if (!(Number(form.amount) > 0)) problems.push('add the dose')
  if (!asNeeded && form.times.length === 0) problems.push('add at least one time')
  if (form.times.some((t) => !t.time)) problems.push('fill in every time')
  if (!form.checked) problems.push('tick the check box')

  return (
    <div className="med-edit">
      <label className="field">
        <span>Strength</span>
        <input value={form.strength} placeholder="e.g. 10 mg" onChange={(e) => set({ strength: e.target.value })} />
      </label>

      <div className="field">
        <span>Dose each time</span>
        <div className="row-2">
          <input aria-label="Amount" type="number" inputMode="decimal" min="0" step="0.5" value={form.amount} onChange={(e) => set({ amount: e.target.value })} />
          <select aria-label="Unit" value={form.unit} onChange={(e) => set({ unit: e.target.value })}>
            {Object.keys(UNITS).map((u) => <option key={u} value={u}>{unitLabel(u)}</option>)}
          </select>
        </div>
      </div>

      <div className="field">
        <span>Times</span>
        <ul className="edit-times">
          {form.times.map((t, i) => (
            <li key={i}>
              <input
                aria-label={`Time ${i + 1}`}
                type="time"
                value={t.time}
                onChange={(e) => set({ times: form.times.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)) })}
              />
              <span className="med-sub">{t.note_en ?? ''}</span>
              <button className="link remove" aria-label="Remove this time" onClick={() => set({ times: form.times.filter((_, j) => j !== i) })}>×</button>
            </li>
          ))}
        </ul>
        <button className="link add-time" onClick={() => set({ times: [...form.times, { time: '', note_en: null, note_id: null }] })}>+ Add a time</button>
      </div>

      <label className="inline-check">
        <input type="checkbox" checked={form.checked} onChange={(e) => set({ checked: e.target.checked })} />
        I checked this against the doctor’s instructions
      </label>
      <p className="med-sub">The old version is kept in the history. The new one starts from its next time today.</p>

      {problems.length > 0 && <p className="med-sub">To save: {problems.join(', ')}.</p>}
      <div className="row-2">
        <button className="btn" disabled={busy || problems.length > 0} onClick={() => onSave(form)}>{busy ? 'Saving…' : 'Save change'}</button>
        <button className="btn btn-secondary" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}

// ---------------- One stopped medicine ----------------

function StoppedCard({ med, current, onRestart }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sameName = current.filter((c) => c.name.trim().toLowerCase() === med.name.trim().toLowerCase())

  async function restart() {
    setBusy(true)
    setError('')
    try {
      await onRestart()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="card med med-stopped">
      <div className="med-head">
        <strong>{med.name} {med.strength}</strong>
        <button className="link" disabled={busy} onClick={restart}>{busy ? 'Restarting…' : 'Restart'}</button>
      </div>
      <p className="med-sub">{med.stopped_at ? `Stopped ${shortDate(med.stopped_at)}` : 'Stopped'}</p>
      {sameName.length > 0 && (
        <p className="med-sub warn">
          Careful: {sameName.map((c) => `${c.name} ${c.strength ?? ''}`.trim()).join(', ')} is on the list now. Restarting gives both.
        </p>
      )}
      {error && <p className="error">{error}</p>}
    </li>
  )
}
