import { useEffect, useRef, useState } from 'react'
import TopBar, { useBack } from '../components/TopBar'
import Icon from '../components/Icon'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { cleanPhoto } from '../lib/image'
import { callApi, toBase64 } from '../lib/api'
import { SLOTS, UNITS, dayNumbers, formatAmount, parseDose, unitLabel } from '../lib/slots'
import './Setup.css'

// Setup: photograph a medicine label -> Kin drafts the medicine and schedule
// -> the family confirms every line -> saved for the helper's list.
// Kin copies what the label says. It never picks a dose, and nothing is saved
// until every line has been ticked by the family.

const SLOT_ORDER = Object.keys(SLOTS)
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

let nextKey = 1

// Turns one medicine from /api/extract-label into an editable draft.
function draftFromLabel(m) {
  const { amount, unit } = m.complex_schedule ? { amount: null, unit: parseDose('', m.form).unit } : parseDose(m.dose, m.form)

  let times = []
  if (!m.as_needed && !m.complex_schedule) {
    if (m.slots.length) {
      times = [...m.slots]
        .sort((a, b) => SLOT_ORDER.indexOf(a) - SLOT_ORDER.indexOf(b))
        .map((slot) => ({ time: SLOTS[slot].time, slot }))
    } else if (m.times_per_day) {
      // "Twice a day" with no times: leave empty boxes for the family to fill.
      times = Array.from({ length: m.times_per_day }, () => ({ time: '', slot: null }))
    }
  }

  return {
    key: nextKey++,
    include: true,
    name: m.name,
    strength: m.strength,
    form: m.form,
    amount,
    unit,
    times,
    days: dayNumbers(m.days),
    asNeeded: m.as_needed,
    maxPerDay: m.max_per_day,
    duration: m.duration,
    complex: m.complex_schedule,
    labelText: m.label_text,
    warnings: m.warnings,
    patientName: m.patient_name,
    unreadable: m.unreadable,
    lowConfidence: m.confidence !== 'high',
    stopOld: [],
    checks: {},
  }
}

function emptyDraft() {
  return draftFromLabel({
    name: '', strength: '', form: 'tablet', dose: '', slots: [], times_per_day: null, days: null,
    as_needed: false, max_per_day: null, duration: null, complex_schedule: false, warnings: [],
    label_text: '', patient_name: '', unreadable: [], confidence: 'low',
  })
}

// Which lines a draft has, and which unreadable fields belong to each.
function linesFor(d) {
  const lines = [
    { id: 'medicine', fields: ['name', 'strength'] },
    { id: 'dose', fields: ['dose', 'form'] },
    { id: 'when', fields: ['slots', 'times_per_day', 'days', 'as_needed'] },
  ]
  if (d.labelText || d.warnings.length) lines.push({ id: 'label', fields: ['label_text', 'warnings'] })
  if (d.patientName) lines.push({ id: 'patient', fields: ['patient_name'] })
  return lines
}

// What still stops this draft from being saved (empty list = ready).
function problems(d) {
  const out = []
  if (!d.name.trim()) out.push('Add the medicine name')
  if (!(Number(d.amount) > 0)) out.push('Add the dose')
  if (!d.asNeeded) {
    if (d.times.length === 0) out.push('Add at least one time')
    else if (d.times.some((t) => !t.time)) out.push('Fill in every time')
  }
  const unticked = linesFor(d).filter((l) => !d.checks[l.id]).length
  if (unticked) out.push(`Tick ${unticked} more line${unticked > 1 ? 's' : ''}`)
  return out
}

export default function Setup() {
  const { member, session } = useAuth()
  const pid = member?.patient_id
  const name = member?.patients?.display_name ?? 'Ah Ma'

  const [phase, setPhase] = useState('start') // start | reading | review | saving | saved
  const [photo, setPhoto] = useState(null) // { blob, url }
  const [drafts, setDrafts] = useState([])
  const [current, setCurrent] = useState([]) // medicines she already takes
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saved, setSaved] = useState([])
  const fileInput = useRef(null)
  const goBack = useBack('/medicines')

  // Back while checking a label: ask first, so ticked lines aren't lost by one tap.
  // Returns true when it handled Back itself (stayed on the page).
  function confirmLeave() {
    if ((phase === 'review' || phase === 'saving') && drafts.length) {
      return !window.confirm('Leave without saving? The medicines you checked will not be added.')
    }
    return false
  }

  // Medicines already confirmed, to spot a new strength of the same medicine.
  useEffect(() => {
    if (!pid) return
    supabase
      .from('medicines')
      .select('id, name, strength')
      .eq('patient_id', pid)
      .eq('status', 'confirmed')
      .then(({ data }) => setCurrent(data ?? []))
  }, [pid, phase])

  // Free the photo preview's memory when it is replaced.
  useEffect(() => () => photo && URL.revokeObjectURL(photo.url), [photo])

  function reset() {
    setPhoto(null)
    setDrafts([])
    setError('')
    setNotice('')
    setPhase('start')
  }

  async function onPhotoPicked(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setError('')
    setPhase('reading')
    try {
      const blob = await cleanPhoto(file, 1600, 0.85) // keeps label text sharp, strips GPS data
      setPhoto({ blob, url: URL.createObjectURL(blob) })
      const { medicines } = await callApi('extract-label', { image: await toBase64(blob), mimeType: 'image/jpeg' })
      if (!medicines.length) {
        setError('Kin could not find a medicine label in this photo. Try again closer and in good light, or type it in.')
        setPhase('start')
        return
      }
      setDrafts(medicines.map(draftFromLabel))
      setPhase('review')
    } catch (err) {
      console.error(err)
      setError(
        err.message === 'unsupported-image'
          ? 'This photo format could not be read. Take the photo again with the camera.'
          : `Could not read the label: ${err.message}`,
      )
      setPhase('start')
    }
  }

  function typeByHand() {
    setError('')
    setDrafts((ds) => [...ds, emptyDraft()])
    setPhase('review')
  }

  const update = (key, patch) => setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, ...patch } : d)))
  const tick = (key, line, value) =>
    setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, checks: { ...d.checks, [line]: value } } : d)))

  const included = drafts.filter((d) => d.include)
  const ready = included.length > 0 && included.every((d) => problems(d).length === 0)

  async function save() {
    setPhase('saving')
    setError('')
    setNotice('')
    const warnings = []
    const done = []

    try {
      // 1. The label instructions in Indonesian for the helper (AI translation, original kept).
      const instructions = included.map((d) => {
        const extra = d.warnings.filter((w) => !d.labelText.includes(w))
        return [d.labelText, ...extra].filter(Boolean).join(' ')
      })
      const translated = await Promise.all(
        instructions.map(async (text) => {
          if (!text) return null
          try {
            const r = await callApi('translate', { text, from: 'en', to: 'id' })
            return r.translated_text
          } catch {
            warnings.push('Some instructions could not be translated yet; the helper still sees the times and dose.')
            return null
          }
        }),
      )

      // 2. Keep the label photo as the source behind these medicines (private bucket).
      let photoPath = null
      if (photo) {
        const path = `${pid}/labels/${Date.now()}.jpg`
        const { error: upErr } = await supabase.storage.from('label-photos').upload(path, photo.blob, { contentType: 'image/jpeg' })
        if (upErr) warnings.push('The label photo could not be stored, but the medicine was saved.')
        else photoPath = path
      }

      // 3. Each medicine, then its times.
      for (const [i, d] of included.entries()) {
        const { data: med, error: medErr } = await supabase
          .from('medicines')
          .insert({
            patient_id: pid,
            name: d.name.trim(),
            strength: d.strength.trim() || null,
            form: d.form,
            instructions_en: instructions[i] || null,
            instructions_id: translated[i],
            label_photo_path: photoPath,
            status: 'confirmed',
            confirmed_by: session.user.id,
            confirmed_at: new Date().toISOString(),
          })
          .select('id')
          .single()
        if (medErr) throw medErr

        const uniqueTimes = [...new Map(d.times.filter((t) => t.time).map((t) => [t.time, t])).values()]
        if (!d.asNeeded && uniqueTimes.length) {
          const { error: schedErr } = await supabase.from('schedule_items').insert(
            uniqueTimes.map((t) => ({
              patient_id: pid,
              medicine_id: med.id,
              time_of_day: t.time,
              days_of_week: d.days,
              dose_amount: Number(d.amount),
              dose_unit: d.unit,
              note_en: t.slot ? SLOTS[t.slot].en : null,
              note_id: t.slot ? SLOTS[t.slot].id : null,
            })),
          )
          if (schedErr) {
            await supabase.from('medicines').delete().eq('id', med.id) // don't leave a medicine with no times
            throw schedErr
          }
        }

        // 4. A new strength replaces the old one only if the family ticked that box.
        if (d.stopOld.length) {
          const { error: stopErr } = await supabase.from('medicines').update({ status: 'stopped' }).in('id', d.stopOld)
          if (stopErr) warnings.push(`The old ${d.name} could not be stopped. Check it on the home screen.`)
        }
        done.push(d)
      }

      setSaved(done)
      setNotice([...new Set(warnings)].join(' '))
      setPhase('saved')
    } catch (err) {
      console.error(err)
      setSaved(done)
      setError(`Saving stopped: ${err.message}${done.length ? ` (${done.map((d) => d.name).join(', ')} already saved)` : ''}`)
      setDrafts((ds) => ds.filter((d) => !done.includes(d)))
      setPhase('review')
    }
  }

  return (
    <main className="screen">
      <TopBar back="/medicines" onBack={confirmLeave} />
      <header className="hero">
        <h1>Add a medicine</h1>
        <p className="hero-sub">Photograph the label. Kin drafts the schedule, and you confirm each line before it is saved.</p>
      </header>

      <input ref={fileInput} type="file" accept="image/*" capture="environment" hidden onChange={onPhotoPicked} />

      {error && <p className="error setup-error" role="alert">{error}</p>}

      {phase === 'start' && (
        <div className="stack">
          {photo && <img className="label-photo" src={photo.url} alt="The label photo you took" />}
          <button className="btn" onClick={() => fileInput.current?.click()}>
            <Icon name="camera" /> Photograph a label
          </button>
          <button className="btn btn-secondary" onClick={typeByHand}>Type it in instead</button>
          <p className="hint">Use a mock label only. Lay the box flat, fill the frame with the label, and avoid glare.</p>
        </div>
      )}

      {phase === 'reading' && (
        <div className="stack">
          {photo && <img className="label-photo" src={photo.url} alt="The label photo you took" />}
          <p className="card working" role="status"><span className="spinner" aria-hidden="true" /> Reading the label…</p>
        </div>
      )}

      {(phase === 'review' || phase === 'saving') && (
        <>
          {photo && (
            <details className="photo-toggle">
              <summary>Show the label photo</summary>
              <img className="label-photo" src={photo.url} alt="The label photo you took" />
            </details>
          )}

          <p className="hint">
            Check each line against the label and tick it. Kin copies the label; it does not decide doses.
          </p>

          {drafts.map((d) => (
            <DraftCard
              key={d.key}
              draft={d}
              patientName={name}
              current={current}
              onChange={(patch) => update(d.key, patch)}
              onTick={(line, v) => tick(d.key, line, v)}
            />
          ))}

          <div className="stack after-drafts">
            <button className="btn btn-secondary" disabled={phase === 'saving'} onClick={typeByHand}>+ Add another by hand</button>
            <button className="link" disabled={phase === 'saving'} onClick={reset}>Start again</button>
          </div>

          {/* Only the Save button stays pinned to the bottom, so the form stays visible */}
          <div className="save-bar">
            {included.length > 0 && !ready && (
              <p className="save-hint" role="status">
                {included
                  .filter((d) => problems(d).length)
                  .map((d) => `${d.name || 'New medicine'}: ${problems(d).join(', ')}`)
                  .join(' · ')}
              </p>
            )}
            <button className="btn" disabled={!ready || phase === 'saving'} onClick={save}>
              {phase === 'saving' ? 'Saving…' : `Save ${included.length} medicine${included.length === 1 ? '' : 's'}`}
            </button>
          </div>
        </>
      )}

      {phase === 'saved' && (
        <div className="stack">
          <div className="card saved-card" role="status">
            <strong>Saved ✓</strong>
            <ul>
              {saved.map((d) => (
                <li key={d.key}>
                  {d.name} {d.strength}
                  {d.asNeeded ? ' · when needed' : ` · ${d.times.map((t) => t.time).join(', ')}`}
                </li>
              ))}
            </ul>
            <p className="muted">The helper now sees {saved.length === 1 ? 'it' : 'them'} on her list in Bahasa Indonesia.</p>
          </div>
          {notice && <p className="hint">{notice}</p>}
          <button className="btn" onClick={reset}>
            <Icon name="camera" /> Add another label
          </button>
          <button className="btn btn-secondary" onClick={goBack}>Done</button>
        </div>
      )}
    </main>
  )
}

// ---------------- One medicine to confirm ----------------

function DraftCard({ draft: d, patientName, current, onChange, onTick }) {
  const lines = Object.fromEntries(linesFor(d).map((l) => [l.id, l]))
  const unclear = (line) => d.unreadable.some((f) => lines[line]?.fields.includes(f))
  const same = current.filter((c) => d.name.trim() && c.name.trim().toLowerCase() === d.name.trim().toLowerCase())
  // Same medicine and same strength = probably a refill; a different strength = a dose change.
  const norm = (v) => String(v ?? '').toLowerCase().replace(/\s+/g, '')
  const exact = same.filter((c) => norm(c.strength) === norm(d.strength))
  const other = same.filter((c) => norm(c.strength) !== norm(d.strength))
  const everyDay = d.days.length === 7

  if (!d.include) {
    return (
      <div className="card draft draft-off">
        <span>{d.name || 'Medicine'} will not be added.</span>
        <button className="link" onClick={() => onChange({ include: true })}>Add it back</button>
      </div>
    )
  }

  const setTime = (i, time) => onChange({ times: d.times.map((t, j) => (j === i ? { time, slot: t.slot } : t)) })

  return (
    <section className="card draft">
      {d.lowConfidence && (
        <p className="unclear-banner">⚠ Parts of this label were hard to read. Check every line carefully.</p>
      )}

      <CheckLine label="Medicine" checked={!!d.checks.medicine} unclear={unclear('medicine')} onTick={(v) => onTick('medicine', v)}>
        <div className="row-2">
          <input aria-label="Medicine name" placeholder="Name" value={d.name} onChange={(e) => onChange({ name: e.target.value })} />
          <input aria-label="Strength" placeholder="Strength, e.g. 5 mg" value={d.strength} onChange={(e) => onChange({ strength: e.target.value })} />
        </div>
      </CheckLine>

      {exact.length > 0 && (
        <div className="same-med same-exact">
          <p>
            <strong>{patientName} already has {exact.map((c) => `${c.name} ${c.strength ?? ''}`.trim()).join(' and ')} on her list.</strong>{' '}
            Saving this adds it a second time, so the helper would see it twice. If it is just a refill, choose “Don’t add this medicine”.
          </p>
        </div>
      )}

      {other.length > 0 && (
        <div className="same-med">
          <p>{patientName} already takes {other.map((c) => `${c.name} ${c.strength ?? ''}`.trim()).join(' and ')}.</p>
          {other.map((c) => (
            <label key={c.id} className="inline-check">
              <input
                type="checkbox"
                checked={d.stopOld.includes(c.id)}
                onChange={(e) =>
                  onChange({ stopOld: e.target.checked ? [...d.stopOld, c.id] : d.stopOld.filter((id) => id !== c.id) })
                }
              />
              Stop {c.name} {c.strength} (this new strength replaces it)
            </label>
          ))}
        </div>
      )}

      <CheckLine label="Dose each time" checked={!!d.checks.dose} unclear={unclear('dose')} onTick={(v) => onTick('dose', v)}>
        {d.complex && <p className="unclear-note">This dose changes over time. Read the label below and enter the current dose yourself.</p>}
        <div className="row-2">
          <input
            aria-label="Amount"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.5"
            placeholder="Amount"
            value={d.amount ?? ''}
            onChange={(e) => onChange({ amount: e.target.value === '' ? null : e.target.value })}
          />
          <select aria-label="Unit" value={d.unit} onChange={(e) => onChange({ unit: e.target.value })}>
            {Object.keys(UNITS).map((u) => (
              <option key={u} value={u}>{unitLabel(u)}</option>
            ))}
          </select>
        </div>
        {d.amount > 0 && <p className="preview">= {formatAmount(d.amount)} {unitLabel(d.unit)} · helper sees “{formatAmount(d.amount)} {unitLabel(d.unit, 'id')}”</p>}
      </CheckLine>

      <CheckLine label="When" checked={!!d.checks.when} unclear={unclear('when')} onTick={(v) => onTick('when', v)}>
        <label className="inline-check">
          <input type="checkbox" checked={d.asNeeded} onChange={(e) => onChange({ asNeeded: e.target.checked })} />
          Only when needed{d.maxPerDay ? ` (max ${d.maxPerDay} a day)` : ''}
        </label>

        {d.asNeeded ? (
          <p className="preview">Not added to the daily list.</p>
        ) : (
          <>
            {d.times.length === 0 && <p className="unclear-note">The label gives no times. Add the times you want.</p>}
            {d.times.some((t) => !t.slot) && d.times.length > 0 && !d.complex && (
              <p className="preview">The label says {d.times.length} time{d.times.length > 1 ? 's' : ''} a day without saying when. Choose the times.</p>
            )}
            <ul className="time-list">
              {d.times.map((t, i) => (
                <li key={i}>
                  <input aria-label={`Time ${i + 1}`} type="time" value={t.time} onChange={(e) => setTime(i, e.target.value)} />
                  <span className="slot-label">{t.slot ? SLOTS[t.slot].en : 'time you choose'}</span>
                  <button className="link remove" aria-label="Remove this time" onClick={() => onChange({ times: d.times.filter((_, j) => j !== i) })}>×</button>
                </li>
              ))}
            </ul>
            <button className="link" onClick={() => onChange({ times: [...d.times, { time: '', slot: null }] })}>+ Add a time</button>
            <p className="preview">
              {everyDay ? 'Every day' : `Only on ${d.days.map((n) => DAY_NAMES[n - 1]).join(', ')}`}
              {d.duration ? ` · for ${d.duration}` : ''}
            </p>
          </>
        )}
      </CheckLine>

      {lines.label && (
        <CheckLine label="Label instructions" checked={!!d.checks.label} unclear={unclear('label')} onTick={(v) => onTick('label', v)}>
          {d.labelText && <blockquote className="label-text">{d.labelText}</blockquote>}
          {d.warnings.length > 0 && (
            <ul className="warn-list">
              {d.warnings.map((w) => <li key={w}>{w}</li>)}
            </ul>
          )}
        </CheckLine>
      )}

      {lines.patient && (
        <CheckLine label="Whose medicine" checked={!!d.checks.patient} unclear={unclear('patient')} onTick={(v) => onTick('patient', v)}>
          <p className="preview">
            The label is for <strong>{d.patientName}</strong>. Tick only if this is {patientName}’s medicine.
          </p>
        </CheckLine>
      )}

      <button className="link" onClick={() => onChange({ include: false })}>Don’t add this medicine</button>
    </section>
  )
}

function CheckLine({ label, checked, unclear, onTick, children }) {
  return (
    <div className={`check-line${checked ? ' is-checked' : ''}${unclear ? ' is-unclear' : ''}`}>
      <div className="check-head">
        <span className="check-label">{label}</span>
        <label className="tick">
          <input type="checkbox" checked={checked} onChange={(e) => onTick(e.target.checked)} />
          Correct
        </label>
      </div>
      {unclear && <p className="unclear-note">⚠ Kin could not read this clearly. Check the label.</p>}
      {children}
    </div>
  )
}
