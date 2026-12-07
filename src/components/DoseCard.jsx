import { useRef, useState } from 'react'
import { clock } from '../lib/time'
import './DoseCard.css'

const LATE_AFTER_MS = 60 * 60 * 1000 // a dose counts as late 1 hour after its time
const OPENS_BEFORE_MS = 2 * 60 * 60 * 1000 // buttons appear 2 hours before its time

// For testing at any hour: add ?anytime to the address, e.g. localhost:5173/helper?anytime
// Only works in development (npm run dev), never on the live site.
const ANYTIME = import.meta.env.DEV && new URLSearchParams(window.location.search).has('anytime')

// One dose on the helper's list: shows its state and lets her mark it.
// Props:
//   item   - schedule item with its medicine
//   log    - today's dose_log row for it, or undefined
//   onMark - (status, photoFile?) => Promise, saves the log
export default function DoseCard({ item, log, slot, onMark }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const photoInput = useRef(null)

  const slotMs = new Date(slot).getTime()
  const late = !log && Date.now() - slotMs > LATE_AFTER_MS
  const open = ANYTIME || Date.now() >= slotMs - OPENS_BEFORE_MS
  const state = log?.status ?? (late ? 'late' : 'due')

  async function mark(status, photo) {
    setBusy(true)
    setError('')
    try {
      await onMark(status, photo)
    } catch (e) {
      console.error(e)
      setError(
        e.message === 'unsupported-image'
          ? 'Foto tidak bisa dibaca. Coba ambil foto lagi.' // Photo could not be read. Take it again.
          : 'Gagal menyimpan. Coba lagi.', // Could not save. Try again.
      )
    } finally {
      setBusy(false)
    }
  }

  function onPhotoPicked(e) {
    const file = e.target.files?.[0]
    e.target.value = '' // allow picking the same photo again
    if (file) mark('taken', file)
  }

  return (
    <li className={`card dose dose-${state}`}>
      <div className="dose-head">
        <strong>{item.time_of_day.slice(0, 5)}</strong>
        <StatusBadge state={state} log={log} />
      </div>

      <div className="dose-name">
        {item.medicines.name} {item.medicines.strength}
      </div>
      <div className="muted">
        {formatAmount(item.dose_amount)} {item.dose_unit === 'capsule' ? 'kapsul' : 'tablet'}
        {item.note_id ? ` · ${item.note_id}` : ''}
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      {!log && !open && (
        <p className="dose-wait">Bisa ditandai mulai {clock(slotMs - OPENS_BEFORE_MS)}</p>
      )}

      {!log && open && (
        <div className="dose-actions">
          <button className="btn" disabled={busy} onClick={() => mark('taken')}>
            {busy ? 'Menyimpan…' : 'Sudah diminum'}
          </button>
          <button className="btn btn-secondary" disabled={busy} onClick={() => photoInput.current?.click()}>
            📷 Foto
          </button>
          <input
            ref={photoInput}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={onPhotoPicked}
          />
          <button className="link" disabled={busy} onClick={() => mark('missed')}>
            Tidak diminum
          </button>
        </div>
      )}

      {log && (
        <button
          className="link"
          disabled={busy}
          onClick={() => mark(log.status === 'taken' ? 'missed' : 'taken')}
        >
          {log.status === 'taken' ? 'Salah? Tandai tidak diminum' : 'Salah? Tandai sudah diminum'}
        </button>
      )}
    </li>
  )
}

function StatusBadge({ state, log }) {
  if (state === 'taken') return <span className="badge badge-ok">✓ Sudah diminum {clock(log.logged_at)}{log.photo_path ? ' · 📷' : ''}</span>
  if (state === 'missed') return <span className="badge badge-bad">✗ Tidak diminum</span>
  if (state === 'late') return <span className="badge badge-warn">Terlambat</span>
  return <span className="badge">Belum</span>
}

// 0.5 -> "½", 1 -> "1", 1.5 -> "1½"
function formatAmount(n) {
  const whole = Math.floor(n)
  const half = n - whole === 0.5
  if (half) return whole === 0 ? '½' : `${whole}½`
  return String(n)
}
