import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import TopBar from '../components/TopBar'
import TabBar from '../components/TabBar'
import Icon from '../components/Icon'
import Sheet from '../components/Sheet'
import { useAuth } from '../lib/auth'
import { callApi } from '../lib/api'
import { shortDate } from '../lib/time'
import { CATEGORIES, DOC_TYPES, deleteDocument, deleteItem, documentLink, loadProfile, saveItem } from '../lib/health'
import './Health.css'

// Health: what a new doctor, nurse or helper should know about her, in one place.
// Lines come from scanned documents (checked by the family) or are typed in.

const fmtDate = (d) => (d ? shortDate(`${d}T12:00:00+08:00`) : '')

export default function Health() {
  const { member } = useAuth()
  const pid = member?.patient_id
  const name = member?.patients?.display_name ?? 'Ah Ma'
  const [data, setData] = useState(null)
  const [sheet, setSheet] = useState(null) // { type: 'item', item } | { type: 'doc', doc }
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    if (!pid) return
    setData(await loadProfile(pid))
  }, [pid])

  useEffect(() => {
    load()
  }, [load])

  const close = () => setSheet(null)
  const done = (msg) => {
    setSheet(null)
    setNotice(msg)
    load()
  }

  const items = data?.items ?? []
  const docs = data?.documents ?? []
  const docById = Object.fromEntries(docs.map((d) => [d.id, d]))
  const allergies = items.filter((i) => i.category === 'allergy')

  return (
    <main className="screen has-tabs">
      <TopBar back="/family" onBack={sheet ? () => (close(), true) : undefined} />
      <header className="hero">
        <h1>Health</h1>
        <p className="hero-sub">What a new doctor, nurse or helper should know about {name}.</p>
      </header>

      {notice && (
        <p className="headline headline-ok" role="status">
          <Icon name="check" />
          <span>{notice}</span>
        </p>
      )}

      <Link to="/visit" className="card visit-cta">
        <span className="visit-cta-icon"><Icon name="clipboard" /></span>
        <span className="visit-cta-text">
          <strong>Prepare for the doctor visit</strong>
          <span>This week’s summary and questions to ask, each linked to its source</span>
        </span>
        <Icon name="chevron" size={20} className="chev" />
      </Link>

      {!data && <div className="skeleton" />}
      {data && !data.ready && (
        <p className="card">The health profile isn’t set up yet. Run <code>011_health_profile.sql</code> in Supabase, then come back.</p>
      )}

      {data?.ready && (
        <>
          <section className={`allergy-card ${allergies.length ? '' : 'is-empty'}`} aria-label="Allergies">
            <div className="allergy-head">
              <Icon name="alert" size={22} stroke={2.3} />
              <strong>Allergies</strong>
            </div>
            {allergies.length === 0 ? (
              <p>None recorded. If she has none, you can leave this empty.</p>
            ) : (
              <ul>
                {allergies.map((a) => (
                  <li key={a.id}>
                    <button className="allergy-item" onClick={() => setSheet({ type: 'item', item: a })}>
                      <strong>{a.title_en}</strong>
                      {a.detail ? <span> · {a.detail}</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="row-2 health-actions">
            <Link to="/health/scan" className="btn"><Icon name="scan" size={20} /> Scan a document</Link>
            <button className="btn btn-secondary" onClick={() => setSheet({ type: 'item', item: { category: 'condition', status: 'current' } })}>
              <Icon name="plus" size={20} /> Add by hand
            </button>
          </div>

          {['condition', 'procedure', 'care_team', 'other'].map((cat) => {
            const list = items.filter((i) => i.category === cat)
            if (!list.length && cat === 'other') return null
            const current = list.filter((i) => i.status !== 'past')
            const past = list.filter((i) => i.status === 'past')
            return (
              <section key={cat} className="section">
                <div className="section-head">
                  <h2>{CATEGORIES[cat].en}</h2>
                  <button className="link add-small" onClick={() => setSheet({ type: 'item', item: { category: cat, status: 'current' } })}>
                    <Icon name="plus" size={16} /> Add
                  </button>
                </div>
                {list.length === 0 ? (
                  <p className="card empty-cat">Nothing yet.</p>
                ) : (
                  <ul className="card profile-list">
                    {[...current, ...past].map((i) => (
                      <li key={i.id}>
                        <button className={`profile-row ${i.status === 'past' ? 'is-past' : ''}`} onClick={() => setSheet({ type: 'item', item: i })}>
                          <span className="profile-text">
                            <strong>{i.title_en}</strong>
                            <span>
                              {[i.detail, i.since, i.status === 'past' ? 'past' : null].filter(Boolean).join(' · ')}
                            </span>
                            {i.document_id && docById[i.document_id] && (
                              <span className="from-doc">
                                <Icon name="file" size={14} /> From {docById[i.document_id].title}
                                {docById[i.document_id].issued_on ? `, ${fmtDate(docById[i.document_id].issued_on)}` : ''}
                              </span>
                            )}
                          </span>
                          <Icon name="chevron" size={18} className="chev" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )
          })}

          <section className="section">
            <div className="section-head">
              <h2>Documents</h2>
              <span className="eyebrow" style={{ margin: 0 }}>Family only</span>
            </div>
            {docs.length === 0 ? (
              <p className="card empty-cat">Scan a discharge summary, memo or appointment card. Kin copies the key points for you to check.</p>
            ) : (
              <ul className="list">
                {docs.map((d) => (
                  <li key={d.id}>
                    <button className="card doc-row" onClick={() => setSheet({ type: 'doc', doc: d })}>
                      <span className="doc-icon"><Icon name="file" /></span>
                      <span className="profile-text">
                        <strong>{d.title}</strong>
                        <span>{[DOC_TYPES[d.doc_type], d.issuer, fmtDate(d.issued_on)].filter(Boolean).join(' · ')}</span>
                      </span>
                      <Icon name="chevron" size={18} className="chev" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <p className="hint privacy-note">
            <Icon name="shield" size={16} /> The helper sees allergies and conditions, in Bahasa Indonesia. Documents stay with the
            family. Kin keeps a document’s photo only if you choose to, and never ID numbers, addresses or phone numbers.
          </p>
        </>
      )}

      {sheet?.type === 'item' && <ItemSheet item={sheet.item} pid={pid} doc={docById[sheet.item.document_id]} onClose={close} onDone={done} />}
      {sheet?.type === 'doc' && <DocSheet doc={sheet.doc} items={items.filter((i) => i.document_id === sheet.doc.id)} onClose={close} onDone={done} />}

      <TabBar />
    </main>
  )
}

// ---------------- Add or edit one line ----------------

function ItemSheet({ item, pid, doc, onClose, onDone }) {
  const [form, setForm] = useState({ title_en: '', title_id: '', detail: '', since: '', ...item })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const set = (patch) => setForm((f) => ({ ...f, ...patch }))
  const cat = CATEGORIES[form.category]

  async function save() {
    if (!form.title_en?.trim()) return setError('Add what it is')
    setBusy(true)
    setError('')
    try {
      let titleId = form.title_id?.trim()
      // The helper reads allergies and conditions in Indonesian: Kin translates if left empty.
      if (!titleId && form.category !== 'care_team') {
        try {
          titleId = (await callApi('translate', { text: form.title_en.trim(), from: 'en', to: 'id' })).translated_text
        } catch {
          titleId = ''
        }
      }
      await saveItem(pid, { ...form, title_id: titleId })
      onDone(item.id ? 'Saved.' : `${cat.one} added.`)
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  async function remove() {
    setBusy(true)
    try {
      await deleteItem(item.id)
      onDone('Removed from the profile.')
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  return (
    <Sheet title={item.id ? `Edit ${cat.one.toLowerCase()}` : `Add ${cat.one.toLowerCase()}`} onClose={onClose}>
      {error && <p className="error sheet-field">{error}</p>}
      {!item.id && (
        <div className="field sheet-field">
          <span>Type</span>
          <div className="chips">
            {Object.entries(CATEGORIES).map(([k, v]) => (
              <button key={k} className="chip" aria-pressed={form.category === k} onClick={() => set({ category: k })}>{v.one}</button>
            ))}
          </div>
        </div>
      )}
      <label className="field sheet-field">
        <span>{form.category === 'allergy' ? 'Allergic to' : form.category === 'care_team' ? 'Doctor or clinic' : 'What'}</span>
        <input
          value={form.title_en}
          onChange={(e) => set({ title_en: e.target.value })}
          placeholder={{ allergy: 'e.g. Penicillin', condition: 'e.g. High blood pressure', procedure: 'e.g. Cataract surgery, right eye', care_team: 'e.g. Dr Lee, polyclinic', other: '' }[form.category]}
        />
      </label>
      <div className="row-2 sheet-field">
        <label className="field">
          <span>{form.category === 'allergy' ? 'Reaction' : 'Detail'}</span>
          <input value={form.detail ?? ''} onChange={(e) => set({ detail: e.target.value })} placeholder={form.category === 'allergy' ? 'e.g. Rash' : ''} />
        </label>
        <label className="field">
          <span>When</span>
          <input value={form.since ?? ''} onChange={(e) => set({ since: e.target.value })} placeholder="e.g. 2019" />
        </label>
      </div>
      {form.category !== 'care_team' && (
        <label className="field sheet-field">
          <span>What the helper sees <span className="field-hint">(Bahasa Indonesia)</span></span>
          <input value={form.title_id ?? ''} onChange={(e) => set({ title_id: e.target.value })} placeholder="Kin translates it if you leave this empty" />
        </label>
      )}
      {(form.category === 'condition' || form.category === 'procedure') && (
        <label className="inline-check sheet-field">
          <input type="checkbox" checked={form.status === 'past'} onChange={(e) => set({ status: e.target.checked ? 'past' : 'current' })} />
          In the past (no longer current)
        </label>
      )}
      {doc && <p className="hint"><Icon name="file" size={14} /> From {doc.title}{doc.issued_on ? `, ${fmtDate(doc.issued_on)}` : ''}</p>}
      <div className="row-2">
        <button className="btn btn-quiet" disabled={busy} onClick={onClose}>Cancel</button>
        <button className="btn" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
      {item.id && !confirmDelete && (
        <button className="link danger sheet-delete" onClick={() => setConfirmDelete(true)}><Icon name="trash" size={18} /> Remove</button>
      )}
      {confirmDelete && (
        <p className="sheet-confirm">
          Remove “{item.title_en}”?
          <button className="link danger" disabled={busy} onClick={remove}>Yes, remove</button>
          <button className="link" onClick={() => setConfirmDelete(false)}>Keep</button>
        </p>
      )}
    </Sheet>
  )
}

// ---------------- One document ----------------

function DocSheet({ doc, items, onClose, onDone }) {
  const [url, setUrl] = useState(null)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)

  async function remove() {
    setBusy(true)
    try {
      await deleteDocument(doc)
      onDone('Document deleted. The lines you added from it stay in the profile.')
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  return (
    <Sheet title={doc.title} onClose={onClose}>
      <p className="muted">{[DOC_TYPES[doc.doc_type], doc.issuer, fmtDate(doc.issued_on)].filter(Boolean).join(' · ')}</p>
      {error && <p className="error sheet-field">{error}</p>}
      {doc.summary_en && <p className="doc-summary">{doc.summary_en}</p>}
      {items.length > 0 && (
        <>
          <p className="eyebrow">Added to the profile</p>
          <ul className="doc-items">
            {items.map((i) => (
              <li key={i.id}><span className="badge">{CATEGORIES[i.category]?.one}</span> {i.title_en}{i.detail ? ` · ${i.detail}` : ''}</li>
            ))}
          </ul>
        </>
      )}
      {doc.image_path ? (
        url ? (
          doc.image_path.endsWith('.pdf') ? (
            <a className="btn btn-secondary btn-block sheet-field" href={url} target="_blank" rel="noreferrer">Open the PDF</a>
          ) : (
            <img className="doc-photo" src={url} alt={`Photo of ${doc.title}`} />
          )
        ) : (
          <button className="link" onClick={() => documentLink(doc).then(setUrl, (e) => setError(e.message))}>
            <Icon name="file" size={18} /> Show the kept copy
          </button>
        )
      ) : (
        <p className="hint">No copy kept: only the checked summary above is stored.</p>
      )}
      <button className="btn btn-quiet btn-block sheet-close-btn" onClick={onClose}>Close</button>
      {!confirmDelete && (
        <button className="link danger sheet-delete" onClick={() => setConfirmDelete(true)}><Icon name="trash" size={18} /> Delete document</button>
      )}
      {confirmDelete && (
        <p className="sheet-confirm">
          Delete it{doc.image_path ? ' and its copy' : ''}? Profile lines stay.
          <button className="link danger" disabled={busy} onClick={remove}>Yes, delete</button>
          <button className="link" onClick={() => setConfirmDelete(false)}>Keep</button>
        </p>
      )}
    </Sheet>
  )
}
