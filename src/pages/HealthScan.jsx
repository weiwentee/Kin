import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import TopBar, { useBack } from '../components/TopBar'
import Icon from '../components/Icon'
import { DateTile, placeLabel } from '../components/VisitBits'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { callApi, toBase64 } from '../lib/api'
import { cleanPhoto } from '../lib/image'
import { todaySG } from '../lib/time'
import { CATEGORIES, DOC_TYPES } from '../lib/health'
import './Health.css'
import './Setup.css'

// Scan a health document: Kin copies the key points, the family ticks every line, then it's saved.
// Kin never adds a condition the document doesn't name. The photo is not kept unless the family asks.

const MAX_PDF_BYTES = 4 * 1024 * 1024

let nextKey = 1

export default function HealthScan() {
  const { member } = useAuth()
  const pid = member?.patient_id
  const name = member?.patients?.display_name ?? 'Ah Ma'
  const today = todaySG()
  const goBack = useBack('/health')

  const [phase, setPhase] = useState('start') // start | reading | review | saving | saved
  const [file, setFile] = useState(null) // { blob, url, mimeType }
  const [doc, setDoc] = useState(null)
  const [items, setItems] = useState([])
  const [followups, setFollowups] = useState([])
  const [patientOk, setPatientOk] = useState(false)
  const [docOk, setDocOk] = useState(false)
  const [keepCopy, setKeepCopy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const camera = useRef(null)
  const picker = useRef(null)

  useEffect(() => () => file && URL.revokeObjectURL(file.url), [file])

  async function onPicked(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setError('')
    setPhase('reading')
    try {
      let blob, mimeType
      if (f.type === 'application/pdf') {
        if (f.size > MAX_PDF_BYTES) throw new Error('too-big')
        blob = f
        mimeType = 'application/pdf'
      } else {
        blob = await cleanPhoto(f, 2000, 0.85) // sharp enough to read small print; strips location data
        mimeType = 'image/jpeg'
      }
      setFile({ blob, url: URL.createObjectURL(blob), mimeType })
      const r = await callApi('extract-document', { image: await toBase64(blob), mimeType, today })
      if (!r.items.length && !r.followups.length && !r.summary_en) {
        setError('Kin couldn’t find health information in this. Try a sharper photo of one page.')
        setPhase('start')
        return
      }
      setDoc({ doc_type: r.doc_type, title: r.title || DOC_TYPES[r.doc_type], issued_on: r.issued_on ?? '', issuer: r.issuer, summary_en: r.summary_en, patient_name: r.patient_name, confidence: r.confidence, unreadable: r.unreadable })
      setItems(r.items.map((i) => ({ ...i, key: nextKey++, include: true, ok: false })))
      setFollowups(r.followups.map((f) => ({ ...f, key: nextKey++, add: false })))
      setPatientOk(!r.patient_name)
      setDocOk(false)
      setPhase('review')
    } catch (err) {
      console.error(err)
      setError(
        err.message === 'too-big'
          ? 'This PDF is over 4 MB. Take a photo of the page instead.'
          : err.message === 'unsupported-image'
            ? 'This photo format couldn’t be read. Take the photo again with the camera.'
            : `Couldn’t read it: ${err.message}`,
      )
      setPhase('start')
    }
  }

  function reset() {
    setFile(null)
    setDoc(null)
    setItems([])
    setFollowups([])
    setError('')
    setPhase('start')
  }

  // Back while checking: ask first, so checked lines aren't lost by one tap.
  function confirmLeave() {
    if (phase === 'review' || phase === 'saving') return !window.confirm('Leave without saving? Nothing from this document will be added.')
    return false
  }

  const setItem = (key, patch) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...patch } : x)))
  const setFu = (key, patch) => setFollowups((xs) => xs.map((x) => (x.key === key ? { ...x, ...patch } : x)))
  const included = items.filter((i) => i.include)
  const unticked = included.filter((i) => !i.ok || !i.title_en.trim()).length
  const ready = docOk && patientOk && unticked === 0 && doc?.title?.trim()

  async function save() {
    setPhase('saving')
    setError('')
    let imagePath = null
    try {
      if (keepCopy) {
        const ext = file.mimeType === 'application/pdf' ? 'pdf' : 'jpg'
        imagePath = `${pid}/docs/${Date.now()}.${ext}`
        const up = await supabase.storage.from('health-docs').upload(imagePath, file.blob, { contentType: file.mimeType })
        if (up.error) throw up.error
      }
      const { data: saved, error: docErr } = await supabase
        .from('health_documents')
        .insert({
          patient_id: pid,
          doc_type: doc.doc_type,
          title: doc.title.trim(),
          issued_on: doc.issued_on || null,
          issuer: doc.issuer?.trim() || null,
          summary_en: doc.summary_en?.trim() || null,
          image_path: imagePath,
        })
        .select('id')
        .single()
      if (docErr) throw docErr

      if (included.length) {
        const { error: itemErr } = await supabase.from('profile_items').insert(
          included.map((i) => ({
            patient_id: pid,
            category: i.category,
            title_en: i.title_en.trim(),
            title_id: i.title_id?.trim() || null,
            detail: i.detail?.trim() || null,
            since: i.since?.trim() || null,
            status: i.status,
            document_id: saved.id,
          })),
        )
        if (itemErr) throw itemErr
      }

      const visits = followups.filter((f) => f.add)
      if (visits.length) {
        const { error: vErr } = await supabase.from('appointments').insert(
          visits.map((f) => ({
            patient_id: pid,
            original_text: `From ${doc.title.trim()}`,
            kind_en: f.kind_en,
            kind_id: f.kind_id || null,
            visit_date: f.date,
            visit_time: f.time || null,
            place: f.place,
            note_en: f.note_en || null,
            note_id: f.note_id || null,
          })),
        )
        if (vErr) throw vErr
      }
      setResult({ items: included.length, visits: visits.length })
      setPhase('saved')
    } catch (err) {
      console.error(err)
      if (imagePath) await supabase.storage.from('health-docs').remove([imagePath])
      setError(/health_documents|profile_items|bucket/i.test(err.message) ? 'The health profile isn’t set up yet: run migration 011_health_profile.sql in Supabase.' : `Saving stopped: ${err.message}`)
      setPhase('review')
    }
  }

  return (
    <main className="screen">
      <TopBar back="/health" onBack={confirmLeave} />
      <header className="hero">
        <h1>Scan a document</h1>
        <p className="hero-sub">A discharge summary, memo, referral or appointment card. Kin copies the key points; you check each one.</p>
      </header>

      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={onPicked} />
      <input ref={picker} type="file" accept="image/*,application/pdf" hidden onChange={onPicked} />
      {error && <p className="error setup-error" role="alert">{error}</p>}

      {phase === 'start' && (
        <div className="stack scan-start">
          <button className="btn" onClick={() => camera.current?.click()}><Icon name="camera" /> Take a photo</button>
          <button className="btn btn-secondary" onClick={() => picker.current?.click()}><Icon name="file" /> Choose a photo or PDF</button>
          <p className="hint">Use made-up demo documents only. One page at a time, flat and in good light.</p>
        </div>
      )}

      {phase === 'reading' && (
        <div className="stack">
          {file?.mimeType.startsWith('image') && <img className="scan-preview" src={file.url} alt="The page you scanned" />}
          <p className="card working" role="status"><span className="spinner" aria-hidden="true" /> Reading the document…</p>
        </div>
      )}

      {(phase === 'review' || phase === 'saving') && doc && (
        <>
          {doc.confidence !== 'high' && <p className="unclear-banner scan-doc">⚠ Parts were hard to read. Check every line against the document.</p>}

          {doc.patient_name && (
            <div className="same-med same-exact scan-doc">
              <p>The document is for <strong>{doc.patient_name}</strong>.</p>
              <label className="inline-check">
                <input type="checkbox" checked={patientOk} onChange={(e) => setPatientOk(e.target.checked)} />
                This is {name}’s document
              </label>
            </div>
          )}

          <section className={`card stack scan-doc check-line${docOk ? ' is-checked' : ''}`}>
            <div className="check-head">
              <span className="check-label">Document</span>
              <label className="tick"><input type="checkbox" checked={docOk} onChange={(e) => setDocOk(e.target.checked)} /> Correct</label>
            </div>
            <div className="row-2">
              <label className="field">
                <span>Type</span>
                <select value={doc.doc_type} onChange={(e) => setDoc({ ...doc, doc_type: e.target.value })}>
                  {Object.entries(DOC_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Date</span>
                <input type="date" max={today} value={doc.issued_on} onChange={(e) => setDoc({ ...doc, issued_on: e.target.value })} />
              </label>
            </div>
            <label className="field"><span>Title</span><input value={doc.title} onChange={(e) => setDoc({ ...doc, title: e.target.value })} /></label>
            <label className="field"><span>From</span><input value={doc.issuer} placeholder="Clinic or hospital" onChange={(e) => setDoc({ ...doc, issuer: e.target.value })} /></label>
            <label className="field">
              <span>What it says <span className="field-hint">(Kin’s short copy, no advice)</span></span>
              <textarea rows={3} value={doc.summary_en} onChange={(e) => setDoc({ ...doc, summary_en: e.target.value })} />
            </label>
          </section>

          <section className="section">
            <h2>For the profile</h2>
            <p className="hint">Tick each line that matches the document. Kin only copies what it says.</p>
            {items.length === 0 && <p className="card empty-cat">No allergies, conditions or operations found.</p>}
            {items.map((i) =>
              i.include ? (
                <div key={i.key} className={`card stack scan-item check-line${i.ok ? ' is-checked' : ''}`}>
                  <div className="scan-item-head">
                    <span className="badge">{CATEGORIES[i.category].one}</span>
                    <label className="tick"><input type="checkbox" checked={i.ok} onChange={(e) => setItem(i.key, { ok: e.target.checked })} /> Correct</label>
                  </div>
                  <div className="chips">
                    {Object.entries(CATEGORIES).map(([k, v]) => (
                      <button key={k} className="chip" aria-pressed={i.category === k} onClick={() => setItem(i.key, { category: k })}>{v.one}</button>
                    ))}
                  </div>
                  <input aria-label="What" value={i.title_en} onChange={(e) => setItem(i.key, { title_en: e.target.value })} />
                  <div className="row-2">
                    <input aria-label="Detail" placeholder="Detail" value={i.detail} onChange={(e) => setItem(i.key, { detail: e.target.value })} />
                    <input aria-label="When" placeholder="When" value={i.since} onChange={(e) => setItem(i.key, { since: e.target.value })} />
                  </div>
                  {i.category !== 'care_team' && (
                    <input aria-label="What the helper sees, in Bahasa Indonesia" placeholder="Helper sees (Bahasa Indonesia)" value={i.title_id} onChange={(e) => setItem(i.key, { title_id: e.target.value })} />
                  )}
                  <button className="link scan-skip" onClick={() => setItem(i.key, { include: false })}>Don’t add this</button>
                </div>
              ) : (
                <div key={i.key} className="card scan-item is-off">
                  <span>{i.title_en} won’t be added.</span>
                  <button className="link" onClick={() => setItem(i.key, { include: true })}>Add it back</button>
                </div>
              ),
            )}
          </section>

          {followups.length > 0 && (
            <section className="section">
              <h2>Follow-up visits</h2>
              {followups.map((f) => (
                <label key={f.key} className="card followup">
                  <DateTile date={f.date} />
                  <span className="profile-text">
                    <strong>{f.kind_en}</strong>
                    <span>{f.time ?? 'No time'} · {placeLabel(f.place)}</span>
                    <span className="inline-check">
                      <input type="checkbox" checked={f.add} onChange={(e) => setFu(f.key, { add: e.target.checked })} />
                      Add to visits (the helper sees it)
                    </span>
                  </span>
                </label>
              ))}
            </section>
          )}

          <label className="inline-check keep-copy">
            <input type="checkbox" checked={keepCopy} onChange={(e) => setKeepCopy(e.target.checked)} />
            <span>
              Keep a copy of the {file?.mimeType === 'application/pdf' ? 'PDF' : 'photo'}
              <span className="field-hint">Private to the family. Off by default: Kin keeps only the lines you checked.</span>
            </span>
          </label>

          <div className="stack after-drafts">
            <button className="link" disabled={phase === 'saving'} onClick={reset}>Start again</button>
          </div>

          <div className="save-bar">
            {!ready && (
              <p className="save-hint" role="status">
                {[
                  !docOk && 'tick the document',
                  !patientOk && `confirm it’s ${name}’s`,
                  unticked > 0 && `tick ${unticked} more line${unticked > 1 ? 's' : ''}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            <button className="btn" disabled={!ready || phase === 'saving'} onClick={save}>
              {phase === 'saving' ? 'Saving…' : `Save to ${name}’s profile`}
            </button>
          </div>
        </>
      )}

      {phase === 'saved' && result && (
        <div className="stack">
          <div className="card saved-card" role="status">
            <strong>Saved ✓</strong>
            <p className="muted">
              {result.items} line{result.items === 1 ? '' : 's'} added to the profile
              {result.visits ? ` and ${result.visits} visit${result.visits === 1 ? '' : 's'} added to the calendar` : ''}.
              {keepCopy ? ' A private copy is kept.' : ' The photo was not kept.'}
            </p>
          </div>
          <button className="btn" onClick={reset}><Icon name="scan" /> Scan another</button>
          <Link to="/health" className="btn btn-secondary" replace>See the profile</Link>
          <button className="link" onClick={goBack}>Done</button>
        </div>
      )}
    </main>
  )
}
