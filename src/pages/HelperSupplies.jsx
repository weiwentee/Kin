import { useCallback, useEffect, useState } from 'react'
import TopBar from '../components/TopBar'
import Icon from '../components/Icon'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/lang'
import { supabase } from '../lib/supabase'
import { GROUPS, KINDS, groupOf, loadSupplies, logSupply, needsAttention, num, unitWord } from '../lib/supplies'
import './Supplies.css'
import './HelperSupplies.css'

// Helper: log what was used (diapers, milk powder…), count what's left, or tell the family
// something is running low. Medicines on the list count down by themselves when she ticks a dose.

export default function HelperSupplies() {
  const { member } = useAuth()
  const { t } = useLang()
  const pid = member?.patient_id
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('daily') // she logs daily needs most; medicines count down by themselves

  const load = useCallback(async () => {
    if (!pid) return
    setData(await loadSupplies(pid))
  }, [pid])

  useEffect(() => {
    load()
    if (!pid) return
    const channel = supabase
      .channel(`helper-supplies-${pid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'supplies', filter: `patient_id=eq.${pid}` }, load)
      .subscribe()
    return () => supabase.removeChannel(channel)
  }, [pid, load])

  const all = data?.supplies ?? []
  const inTab = (g) => all.filter((s) => groupOf(s.kind) === g)
  const list = inTab(tab)
  const sorted = [...list].sort((a, b) => Number(needsAttention(b)) - Number(needsAttention(a)) || a.name.localeCompare(b.name))

  return (
    <main className="screen">
      <TopBar back="/helper" />
      <header className="hero">
        <h1>{t('Persediaan', 'Supplies')}</h1>
        <p className="hero-sub">
          {t(
            'Catat yang dipakai, hitung sisanya, atau beri tahu keluarga kalau hampir habis.',
            'Log what you used, count what’s left, or tell the family when something is running low.',
          )}
        </p>
      </header>

      {error && <p className="error sup-msg" role="alert">{error}</p>}
      {!data && <div className="skeleton" />}
      {data && !data.ready && <p className="card">{t('Persediaan belum diatur oleh keluarga.', 'The family hasn’t set up supplies yet.')}</p>}
      {data?.ready && all.length > 0 && (
        <div className="segmented sup-tabs" role="tablist" aria-label={t('Jenis persediaan', 'Kind of supply')}>
          {Object.entries(GROUPS).map(([g, v]) => {
            const low = inTab(g).filter(needsAttention).length
            return (
              <button key={g} role="tab" aria-selected={tab === g} onClick={() => setTab(g)}>
                <Icon name={v.icon} size={18} /> {t(v.id, v.en)}
                {low > 0 && <span className="tab-count">{low}</span>}
              </button>
            )
          })}
        </div>
      )}
      {data?.ready && list.length === 0 && <p className="card">{t('Belum ada barang yang dicatat di sini.', 'Nothing is being tracked here yet.')}</p>}

      <ul className="list">
        {sorted.map((s) => (
          <HelperSupply key={s.id} s={s} pid={pid} onChanged={load} onError={setError} />
        ))}
      </ul>
    </main>
  )
}

function HelperSupply({ s, pid, onChanged, onError }) {
  const { lang, t } = useLang()
  const [mode, setMode] = useState(null) // null | 'use' | 'count'
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState('')
  const kind = KINDS[s.kind] ?? KINDS.other
  const auto = !!s.medicine_name && s.use.basis === 'schedule'
  const u = (n) => unitWord(s.unit, n, lang)
  const label = lang === 'en' ? s.name : s.name_id || s.name
  const step = s.unit === 'g' || s.unit === 'ml' ? [25, 50, 100] : [1, 2, 3]

  async function run(reason, opts, message) {
    setBusy(true)
    try {
      await logSupply(pid, s.id, reason, opts)
      setSent(message)
      setMode(null)
      setAmount('')
      onChanged()
    } catch (e) {
      onError(t(`Gagal menyimpan: ${e.message}`, `Could not save: ${e.message}`))
    } finally {
      setBusy(false)
    }
  }

  const used = (n) => run('used', { change: -Number(n) }, t(`Dicatat: dipakai ${num(n)} ${u(n)}`, `Logged: used ${num(n)} ${u(n)}`))

  return (
    <li className={`card supply sup-${s.status}`}>
      <div className="supply-head">
        <span className={`supply-icon kind-${s.kind}`}><Icon name={kind.icon} /></span>
        <div className="supply-title">
          <strong>{label}</strong>
          <span>
            {t('Sisa', 'Left:')} {num(s.on_hand)} {u(s.on_hand)}
            {s.daysLeft !== null ? ` · ${t(`cukup ±${Math.floor(s.daysLeft)} hari`, `about ${Math.floor(s.daysLeft)} days`)}` : ''}
          </span>
        </div>
        {s.status === 'out' && <span className="badge badge-bad">{t('Habis', 'Out')}</span>}
        {s.status === 'low' && <span className="badge badge-warn">{t('Hampir habis', 'Low')}</span>}
      </div>

      {auto && <p className="supply-basis">{t('Berkurang otomatis saat obat ditandai sudah diminum.', 'Goes down by itself when you tick a dose.')}</p>}
      {sent && <p className="supply-buy" role="status"><Icon name="check" size={16} /> {sent}</p>}
      {s.low_reported_at && !sent && (
        <p className="supply-reported"><Icon name="alert" size={16} /> {t('Keluarga sudah diberi tahu.', 'The family has been told.')}</p>
      )}

      {mode === null && (
        <div className="helper-sup-actions">
          {!auto && (
            <button className="btn" disabled={busy} onClick={() => used(1)}>
              <Icon name="minus" size={18} /> {t(`Pakai 1 ${u(1)}`, `Used 1 ${u(1)}`)}
            </button>
          )}
          {!auto && (
            <button className="btn btn-quiet" disabled={busy} onClick={() => setMode('use')}>{t('Pakai lebih', 'Used more')}</button>
          )}
          <button className="btn btn-quiet" disabled={busy} onClick={() => { setAmount(String(num(s.on_hand))); setMode('count') }}>
            {t('Hitung sisa', 'Count')}
          </button>
          {!s.low_reported_at && (
            <button className="btn btn-quiet low-btn" disabled={busy} onClick={() => run('low', {}, t('Keluarga sudah diberi tahu ✓', 'The family has been told ✓'))}>
              <Icon name="alert" size={18} /> {t('Hampir habis', 'Running low')}
            </button>
          )}
        </div>
      )}

      {mode === 'use' && (
        <div className="stack helper-sup-form">
          <div className="chips">
            {step.map((n) => (
              <button key={n} className="chip" disabled={busy} onClick={() => used(n)}>{num(n)} {u(n)}</button>
            ))}
          </div>
          <div className="row-2">
            <input type="number" inputMode="decimal" min="0" step="any" aria-label={t('Jumlah', 'Amount')} placeholder={t('Jumlah lain', 'Other amount')} value={amount} onChange={(e) => setAmount(e.target.value)} />
            <button className="btn" disabled={busy || !(Number(amount) > 0)} onClick={() => used(amount)}>{t('Simpan', 'Save')}</button>
          </div>
          <button className="link" onClick={() => setMode(null)}>{t('Batal', 'Cancel')}</button>
        </div>
      )}

      {mode === 'count' && (
        <div className="stack helper-sup-form">
          <label className="field">
            <span>{t(`Ada berapa ${u(2)} sekarang?`, `How many ${u(2)} are there now?`)}</span>
            <input type="number" inputMode="decimal" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <div className="row-2">
            <button className="btn btn-quiet" onClick={() => setMode(null)}>{t('Batal', 'Cancel')}</button>
            <button
              className="btn"
              disabled={busy || amount === '' || Number(amount) < 0}
              onClick={() => run('count', { countTo: Number(amount) }, t(`Dihitung: ${num(amount)} ${u(amount)}`, `Counted: ${num(amount)} ${u(amount)}`))}
            >
              {t('Simpan', 'Save')}
            </button>
          </div>
        </div>
      )}
    </li>
  )
}
