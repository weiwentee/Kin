import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import TopBar from '../components/TopBar'
import TabBar from '../components/TabBar'
import Icon from '../components/Icon'
import Sheet from '../components/Sheet'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { callApi } from '../lib/api'
import { shortDate } from '../lib/time'
import { GROUPS, KINDS, SUPPLY_UNITS, buyText, groupOf, loadSupplies, logSupply, needsAttention, num, shoppingList, unitWord } from '../lib/supplies'
import './Supplies.css'

// Supplies: what's at home and when it runs out. Medicines on the schedule count down by themselves
// when the helper ticks a dose; diapers, milk powder and the rest come from her quick logs or your estimate.

export default function Supplies() {
  const { member } = useAuth()
  const pid = member?.patient_id
  const name = member?.patients?.display_name ?? 'Ah Ma'
  const [params, setParams] = useSearchParams()

  const [data, setData] = useState(null) // { ready, supplies }
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [sheet, setSheet] = useState(null) // { type: 'restock' | 'count' | 'edit' | 'shop', supply? }
  // Which tab: Medicines or Daily needs. Kept in the link (?tab=daily) so Back returns to the same tab.
  const tab = params.get('tab') === 'daily' ? 'daily' : 'medicine'
  const setTab = (t) => setParams(t === 'daily' ? { tab: 'daily' } : {}, { replace: true })

  const load = useCallback(async () => {
    if (!pid) return
    setData(await loadSupplies(pid))
  }, [pid])

  useEffect(() => {
    load()
    if (!pid) return
    const channel = supabase
      .channel(`supplies-${pid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'supplies', filter: `patient_id=eq.${pid}` }, load)
      .subscribe()
    return () => supabase.removeChannel(channel)
  }, [pid, load])

  // From Medicines > "Track stock": open the add form for that medicine.
  const addMed = params.get('medicine')
  // Already tracked? Open its restock sheet instead of making a second copy.
  useEffect(() => {
    if (!addMed || !data?.ready) return
    setParams({}, { replace: true }) // also lands on the Medicines tab
    supabase
      .from('medicines')
      .select('name, strength')
      .eq('id', addMed)
      .maybeSingle()
      .then(({ data: med }) => {
        const n = (v) => String(v ?? '').toLowerCase().replace(/\s+/g, '')
        const existing = med && data.supplies.find((s) => n(s.medicine_name) === n(med.name) && n(s.medicine_strength) === n(med.strength))
        setSheet(existing ? { type: 'restock', supply: existing } : { type: 'edit', supply: null, medicineId: addMed })
      })
  }, [addMed, data, setParams])

  const close = () => setSheet(null)
  const done = (msg) => {
    setSheet(null)
    setNotice(msg)
    load()
  }

  const all = data?.supplies ?? []
  const inTab = (g) => all.filter((s) => groupOf(s.kind) === g)
  const list = inTab(tab)
  const attention = list.filter(needsAttention)
  const allAttention = all.filter(needsAttention)
  const order = { out: 0, low: 1, unknown: 2, ok: 3 }
  const sorted = [...list].sort((a, b) => order[a.status] - order[b.status] || (a.daysLeft ?? 999) - (b.daysLeft ?? 999))

  return (
    <main className="screen has-tabs">
      <TopBar back="/family" onBack={sheet ? () => (close(), true) : undefined} />
      <header className="hero">
        <h1>Supplies</h1>
        <p className="hero-sub">What’s at home for {name}, and when it runs out.</p>
      </header>

      {error && <p className="error sup-msg" role="alert">{error}</p>}
      {notice && (
        <p className="headline headline-ok" role="status">
          <Icon name="check" />
          <span>{notice}</span>
        </p>
      )}

      {!data && <div className="skeleton" />}
      {data && !data.ready && (
        <p className="card">Supplies aren’t set up yet. Run <code>010_supplies.sql</code> in Supabase, then come back.</p>
      )}

      {data?.ready && (
        <>
          <div className="segmented sup-tabs" role="tablist" aria-label="Kind of supply">
            {Object.entries(GROUPS).map(([g, v]) => {
              const low = inTab(g).filter(needsAttention).length
              return (
                <button key={g} role="tab" aria-selected={tab === g} onClick={() => setTab(g)}>
                  <Icon name={v.icon} size={18} /> {v.en}
                  {low > 0 && <span className="tab-count" aria-label={`${low} to buy`}>{low}</span>}
                </button>
              )
            })}
          </div>

          <div className="sup-summary">
            <div className={`sup-stat ${attention.length ? 'is-warn' : ''}`}>
              <span className="sup-stat-num">{attention.length}</span>
              <span>to buy soon</span>
            </div>
            <div className="sup-stat">
              <span className="sup-stat-num">{list.length}</span>
              <span>tracked</span>
            </div>
            <button className="btn sup-shop" disabled={!allAttention.length} onClick={() => setSheet({ type: 'shop' })}>
              <Icon name="cart" size={20} /> Shopping list
            </button>
          </div>

          {list.length === 0 && (
            <div className="card sup-empty">
              <Icon name={GROUPS[tab].icon} size={30} />
              <p>
                {tab === 'medicine'
                  ? 'Track her medicines and inhaler. They count down by themselves when a dose is ticked.'
                  : 'Track diapers, milk powder, wipes and anything else that runs out. Kin tells you before it does.'}
              </p>
            </div>
          )}

          <ul className="list">
            {sorted.map((s) => (
              <SupplyCard
                key={s.id}
                s={s}
                onRestock={() => setSheet({ type: 'restock', supply: s })}
                onCount={() => setSheet({ type: 'count', supply: s })}
                onEdit={() => setSheet({ type: 'edit', supply: s })}
              />
            ))}
          </ul>

          <button className="btn btn-secondary btn-block" onClick={() => setSheet({ type: 'edit', supply: null })}>
            <Icon name="plus" size={20} /> {tab === 'medicine' ? 'Track a medicine' : 'Track a daily need'}
          </button>
          <p className="hint sup-foot">
            {tab === 'medicine'
              ? 'Medicines on her list go down by themselves when a dose is ticked.'
              : 'The helper logs what she uses, or you can set how much is used a day.'}
          </p>
        </>
      )}

      {sheet?.type === 'restock' && <RestockSheet s={sheet.supply} pid={pid} onClose={close} onDone={done} onError={setError} />}
      {sheet?.type === 'count' && <CountSheet s={sheet.supply} pid={pid} onClose={close} onDone={done} onError={setError} />}
      {sheet?.type === 'edit' && (
        <EditSheet
          s={sheet.supply}
          medicineId={sheet.medicineId}
          group={sheet.supply ? groupOf(sheet.supply.kind) : sheet.medicineId ? 'medicine' : tab}
          pid={pid}
          onClose={close}
          onDone={done}
        />
      )}
      {sheet?.type === 'shop' && <ShopSheet supplies={all} name={name} onClose={close} />}

      <TabBar />
    </main>
  )
}

// ---------------- One supply ----------------

function SupplyCard({ s, onRestock, onCount, onEdit }) {
  const kind = KINDS[s.kind] ?? KINDS.other
  const pct = s.daysLeft === null ? 0 : Math.max(4, Math.min(100, (s.daysLeft / 30) * 100))
  return (
    <li className={`card supply sup-${s.status}`}>
      <div className="supply-head">
        <span className={`supply-icon kind-${s.kind}`}><Icon name={kind.icon} /></span>
        <div className="supply-title">
          <strong>{s.name}</strong>
          <span>
            {num(s.on_hand)} {unitWord(s.unit, s.on_hand)} left{s.pack_label ? ` · ${s.pack_label}` : ''}
          </span>
        </div>
        <StatusBadge s={s} />
      </div>

      {s.daysLeft !== null && (
        <div className="days-track" aria-hidden="true">
          <div className="days-fill" style={{ width: `${pct}%` }} />
        </div>
      )}

      <p className="supply-forecast">
        {s.status === 'out' && <strong>Out of stock.</strong>}
        {s.status !== 'out' && s.daysLeft !== null && (
          <>
            <strong>About {Math.floor(s.daysLeft)} day{Math.floor(s.daysLeft) === 1 ? '' : 's'} left</strong> · runs out{' '}
            {shortDate(`${s.runsOut}T12:00:00+08:00`)}
          </>
        )}
        {s.status !== 'out' && s.daysLeft === null && 'Set how much is used a day to see when it runs out.'}
      </p>
      <p className="supply-basis">
        {s.use.basis === 'schedule' && `Uses ${num(s.use.perDay)} ${unitWord(s.unit, s.use.perDay)} a day, from her medicine list`}
        {s.use.basis === 'logs' && `About ${num(s.use.perDay)} ${unitWord(s.unit, s.use.perDay)} a day, from the helper’s logs this week`}
        {s.use.basis === 'estimate' && `Your estimate: ${num(s.use.perDay)} ${unitWord(s.unit, s.use.perDay)} a day`}
      </p>
      {s.low_reported_at && (
        <p className="supply-reported">
          <Icon name="alert" size={16} /> The helper said it’s running low ({shortDate(s.low_reported_at)})
        </p>
      )}
      {needsAttention(s) && s.buy && (
        <p className="supply-buy">
          <Icon name="cart" size={16} /> Buy {buyText(s)} to last a month
          {(s.kind === 'medicine' || s.kind === 'inhaler') && ' · refills need the clinic or pharmacy, so book early'}
        </p>
      )}

      <div className="supply-actions">
        <button className="btn" onClick={onRestock}><Icon name="plus" size={18} /> Restock</button>
        <button className="btn btn-quiet" onClick={onCount}>Count</button>
        <button className="icon-btn" onClick={onEdit} aria-label={`Edit ${s.name}`}><Icon name="edit" size={20} /></button>
      </div>
    </li>
  )
}

function StatusBadge({ s }) {
  if (s.status === 'out') return <span className="badge badge-bad">Out</span>
  if (s.status === 'low') return <span className="badge badge-warn">Low</span>
  if (s.status === 'unknown') return <span className="badge">No rate</span>
  return <span className="badge badge-ok">OK</span>
}

// ---------------- Sheets ----------------

function RestockSheet({ s, pid, onClose, onDone, onError }) {
  const [amount, setAmount] = useState(s.pack_size ? String(s.pack_size) : '')
  const [busy, setBusy] = useState(false)
  const quick = s.pack_size ? [1, 2, 3].map((n) => n * s.pack_size) : []

  async function save() {
    setBusy(true)
    try {
      await logSupply(pid, s.id, 'restock', { change: Number(amount) })
      onDone(`${s.name}: added ${num(amount)} ${unitWord(s.unit, amount)}.`)
    } catch (e) {
      onError(e.message)
      onClose()
    }
  }

  return (
    <Sheet title={`Restock ${s.name}`} onClose={onClose}>
      <p className="muted">Now {num(s.on_hand)} {unitWord(s.unit, s.on_hand)}. How many did you add?</p>
      {quick.length > 0 && (
        <div className="chips quick-amounts">
          {quick.map((q, i) => (
            <button key={q} className="chip" aria-pressed={Number(amount) === q} onClick={() => setAmount(String(q))}>
              {i + 1} {s.pack_label ?? 'pack'}{i ? 's' : ''} ({num(q)})
            </button>
          ))}
        </div>
      )}
      <label className="field sheet-field">
        <span>Amount added ({unitWord(s.unit, 2)})</span>
        <input type="number" inputMode="decimal" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      <div className="row-2">
        <button className="btn btn-quiet" onClick={onClose}>Cancel</button>
        <button className="btn" disabled={busy || !(Number(amount) > 0)} onClick={save}>{busy ? 'Saving…' : 'Add to stock'}</button>
      </div>
    </Sheet>
  )
}

function CountSheet({ s, pid, onClose, onDone, onError }) {
  const [count, setCount] = useState(String(num(s.on_hand)))
  const [busy, setBusy] = useState(false)

  async function save() {
    setBusy(true)
    try {
      await logSupply(pid, s.id, 'count', { countTo: Number(count) })
      onDone(`${s.name}: counted ${num(count)} ${unitWord(s.unit, count)}.`)
    } catch (e) {
      onError(e.message)
      onClose()
    }
  }

  return (
    <Sheet title={`Count ${s.name}`} onClose={onClose}>
      <p className="muted">Kin thinks there are {num(s.on_hand)}. What’s actually there? Kin uses your count from now on.</p>
      <label className="field sheet-field">
        <span>How many {unitWord(s.unit, 2)}</span>
        <input type="number" inputMode="decimal" min="0" step="any" value={count} onChange={(e) => setCount(e.target.value)} />
      </label>
      <div className="row-2">
        <button className="btn btn-quiet" onClick={onClose}>Cancel</button>
        <button className="btn" disabled={busy || count === '' || Number(count) < 0} onClick={save}>{busy ? 'Saving…' : 'Save count'}</button>
      </div>
    </Sheet>
  )
}

const BLANK = { kind: 'diaper', name: '', name_id: '', medicine_name: null, medicine_strength: null, unit: 'piece', on_hand: '', per_day: '', pack_size: '', pack_label: '', low_days: 7 }

function EditSheet({ s, medicineId, group = 'daily', pid, onClose, onDone }) {
  const [meds, setMeds] = useState([]) // current medicines, to link stock to the schedule
  const [form, setForm] = useState(() =>
    s
      ? { ...BLANK, ...s, per_day: s.per_day ?? '', pack_size: s.pack_size ?? '', pack_label: s.pack_label ?? '', name_id: s.name_id ?? '' }
      : { ...BLANK, kind: GROUPS[group].newKind, unit: KINDS[GROUPS[group].newKind].unit },
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const set = (patch) => setForm((f) => ({ ...f, ...patch }))

  useEffect(() => {
    supabase
      .from('medicines')
      .select('id, name, strength, form, schedule_items(dose_unit)')
      .eq('patient_id', pid)
      .eq('status', 'confirmed')
      .order('name')
      .then(({ data }) => {
        setMeds(data ?? [])
        const m = data?.find((x) => x.id === medicineId)
        if (m) pickMedicine(m)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid, medicineId])

  function pickMedicine(m) {
    if (!m) return set({ medicine_name: null, medicine_strength: null })
    const unit = m.schedule_items?.[0]?.dose_unit ?? (m.form === 'capsule' ? 'capsule' : 'tablet')
    set({
      kind: unit === 'puff' ? 'inhaler' : 'medicine',
      medicine_name: m.name,
      medicine_strength: m.strength,
      name: `${m.name} ${m.strength ?? ''}`.trim(),
      unit: SUPPLY_UNITS[unit] ? unit : 'tablet',
    })
  }

  const isMed = form.kind === 'medicine' || form.kind === 'inhaler'
  const linked = !!form.medicine_name
  const linkedId = meds.find((m) => m.name === form.medicine_name && (m.strength ?? '') === (form.medicine_strength ?? ''))?.id ?? ''

  async function save() {
    if (!form.name.trim()) return setError('Add a name')
    if (!s && form.on_hand === '') return setError('Add how many there are now')
    setBusy(true)
    setError('')
    try {
      // The helper's wording: translated by AI if the family left it empty, and editable later.
      let nameId = form.name_id.trim()
      if (!nameId && !linked) {
        try {
          nameId = (await callApi('translate', { text: form.name.trim(), from: 'en', to: 'id' })).translated_text
        } catch {
          nameId = ''
        }
      }
      const row = {
        kind: form.kind,
        name: form.name.trim(),
        name_id: nameId || null,
        medicine_name: isMed ? form.medicine_name : null,
        medicine_strength: isMed ? form.medicine_strength : null,
        unit: form.unit,
        per_day: linked || form.per_day === '' ? null : Number(form.per_day),
        pack_size: form.pack_size === '' ? null : Number(form.pack_size),
        pack_label: form.pack_label.trim() || null,
        low_days: Number(form.low_days),
      }
      if (s) {
        const { error } = await supabase.from('supplies').update({ ...row, updated_at: new Date().toISOString() }).eq('id', s.id)
        if (error) throw error
        onDone(`${row.name} updated.`)
      } else {
        const { error } = await supabase.from('supplies').insert({ ...row, patient_id: pid, on_hand: Number(form.on_hand) })
        if (error) throw error
        onDone(`${row.name} is now tracked.`)
      }
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  async function remove() {
    setBusy(true)
    const { error } = await supabase.from('supplies').update({ active: false }).eq('id', s.id)
    if (error) {
      setError(error.message)
      setBusy(false)
    } else onDone(`${s.name} is no longer tracked.`)
  }

  return (
    <Sheet title={s ? `Edit ${s.name}` : 'Track something new'} onClose={onClose} className="edit-sheet">
      {error && <p className="error sup-msg">{error}</p>}

      <div className="field sheet-field">
        <span>What is it?</span>
        <div className="chips kind-chips">
          {GROUPS[group].kinds.map((k) => [k, KINDS[k]]).map(([k, v]) => (
            <button
              key={k}
              className="chip"
              aria-pressed={form.kind === k}
              onClick={() => set({ kind: k, unit: k === form.kind ? form.unit : v.unit, ...(k === 'medicine' || k === 'inhaler' ? {} : { medicine_name: null, medicine_strength: null }) })}
            >
              {v.en}
            </button>
          ))}
        </div>
      </div>

      {isMed && (
        <label className="field sheet-field">
          <span>Which medicine on her list?</span>
          <select value={linkedId} onChange={(e) => pickMedicine(meds.find((m) => m.id === e.target.value))}>
            <option value="">Not on the daily list (e.g. when needed)</option>
            {meds.map((m) => <option key={m.id} value={m.id}>{m.name} {m.strength}</option>)}
          </select>
          <span className="field-hint">
            {linked ? 'Stock goes down by itself each time a dose is ticked.' : 'The helper logs each use, or set how much is used a day.'}
          </span>
        </label>
      )}

      <label className="field sheet-field">
        <span>Name</span>
        <input value={form.name} placeholder={form.kind === 'nutrition' ? 'e.g. Milk powder (adult)' : 'e.g. Adult diapers (M)'} onChange={(e) => set({ name: e.target.value })} />
      </label>
      {!linked && (
        <label className="field sheet-field">
          <span>What the helper sees <span className="field-hint">(Bahasa Indonesia, optional)</span></span>
          <input value={form.name_id} placeholder="Kin translates it if you leave this empty" onChange={(e) => set({ name_id: e.target.value })} />
        </label>
      )}

      <div className="row-2 sheet-field">
        {!s && (
          <label className="field">
            <span>How many now</span>
            <input type="number" inputMode="decimal" min="0" step="any" value={form.on_hand} onChange={(e) => set({ on_hand: e.target.value })} />
          </label>
        )}
        <label className="field">
          <span>Counted in</span>
          <select value={form.unit} onChange={(e) => set({ unit: e.target.value })} disabled={linked}>
            {Object.keys(SUPPLY_UNITS).map((u) => <option key={u} value={u}>{unitWord(u, 2)}</option>)}
          </select>
        </label>
      </div>

      {!linked && (
        <label className="field sheet-field">
          <span>Used a day <span className="field-hint">(your estimate)</span></span>
          <input type="number" inputMode="decimal" min="0" step="any" value={form.per_day} placeholder={form.kind === 'diaper' ? 'e.g. 5' : 'e.g. 3'} onChange={(e) => set({ per_day: e.target.value })} />
          <span className="field-hint">Once the helper has logged a few days, Kin uses her real numbers instead.</span>
        </label>
      )}

      <div className="row-2 sheet-field">
        <label className="field">
          <span>One pack holds</span>
          <input type="number" inputMode="decimal" min="0" step="any" value={form.pack_size} placeholder="e.g. 30" onChange={(e) => set({ pack_size: e.target.value })} />
        </label>
        <label className="field">
          <span>Pack name</span>
          <input value={form.pack_label} placeholder="e.g. box of 30" onChange={(e) => set({ pack_label: e.target.value })} />
        </label>
      </div>

      <div className="field sheet-field">
        <span>Warn me when this many days are left</span>
        <div className="chips">
          {[3, 5, 7, 14].map((d) => (
            <button key={d} className="chip" aria-pressed={Number(form.low_days) === d} onClick={() => set({ low_days: d })}>{d} days</button>
          ))}
        </div>
      </div>

      <div className="row-2">
        <button className="btn btn-quiet" disabled={busy} onClick={onClose}>Cancel</button>
        <button className="btn" disabled={busy} onClick={save}>{busy ? 'Saving…' : s ? 'Save' : 'Start tracking'}</button>
      </div>
      {s && !confirmDelete && (
        <button className="link danger stop-tracking" onClick={() => setConfirmDelete(true)}>
          <Icon name="trash" size={18} /> Stop tracking
        </button>
      )}
      {confirmDelete && (
        <p className="stop-confirm">
          Stop tracking {s.name}? It disappears from both phones.
          <button className="link danger" disabled={busy} onClick={remove}>Yes, stop</button>
          <button className="link" onClick={() => setConfirmDelete(false)}>Keep</button>
        </p>
      )}
    </Sheet>
  )
}

function ShopSheet({ supplies, name, onClose }) {
  const [lang, setLang] = useState('en')
  const [copied, setCopied] = useState(false)
  const text = shoppingList(supplies, name, lang)
  const canShare = typeof navigator !== 'undefined' && !!navigator.share

  async function share() {
    try {
      if (canShare) await navigator.share({ text })
      else {
        await navigator.clipboard.writeText(text)
        setCopied(true)
      }
    } catch {
      // the person closed the share menu
    }
  }

  return (
    <Sheet title="Shopping list" onClose={onClose}>
      <p className="muted">Enough to last about a month. Share it in the family chat, or with the helper in Bahasa Indonesia.</p>
      <div className="segmented" role="tablist">
        <button role="tab" aria-selected={lang === 'en'} onClick={() => setLang('en')}>English</button>
        <button role="tab" aria-selected={lang === 'id'} onClick={() => setLang('id')}>Bahasa Indonesia</button>
      </div>
      <pre className="shop-text">{text}</pre>
      <div className="row-2">
        <button className="btn btn-quiet" onClick={onClose}>Close</button>
        <button className="btn" onClick={share}>
          <Icon name="share" size={18} /> {canShare ? 'Share' : copied ? 'Copied ✓' : 'Copy'}
        </button>
      </div>
    </Sheet>
  )
}
