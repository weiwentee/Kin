import { useRef, useState } from 'react'
import { clock } from '../lib/time'
import { doseState } from '../lib/doses'
import { useLang } from '../lib/lang'
import { formatAmount, unitLabel } from '../lib/slots'
import { canSpeak, doseSentence, speak } from '../lib/speak'
import Icon from './Icon'
import './DoseCard.css'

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
  const { lang, t } = useLang()

  const slotMs = new Date(slot).getTime()
  const open = ANYTIME || Date.now() >= slotMs - OPENS_BEFORE_MS
  const state = doseState(log, slot)
  const note = lang === 'en' ? item.note_en : item.note_id

  async function mark(status, photo) {
    setBusy(true)
    setError('')
    try {
      await onMark(status, photo)
    } catch (e) {
      console.error(e)
      setError(
        e.message === 'unsupported-image'
          ? t('Foto tidak bisa dibaca. Coba ambil foto lagi.', 'The photo could not be read. Take it again.')
          : t('Gagal menyimpan. Coba lagi.', 'Could not save. Try again.'),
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
    <li className={`dose dose-${state}`}>
      <div className="dose-main">
        <StatusDot state={state} />
        <div className="dose-body">
          <div className="dose-name">
            {item.medicines.name} <span className="dose-strength">{item.medicines.strength}</span>
          </div>
          <div className="dose-sub">
            {formatAmount(item.dose_amount)} {unitLabel(item.dose_unit, lang)}
            {note ? ` · ${note}` : ''}
          </div>
          <StatusLine state={state} log={log} t={t} />
        </div>
        <div className="dose-side">
          <span className="dose-time">{item.time_of_day.slice(0, 5).replace(':', lang === 'en' ? ':' : '.')}</span>
          {canSpeak && (
            <button className="icon-btn" aria-label={t('Bacakan', 'Read aloud')} onClick={() => speak(doseSentence(item, lang), lang)}>
              <Icon name="speaker" size={20} />
            </button>
          )}
        </div>
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      {!log && !open && (
        <p className="dose-wait">
          <Icon name="clock" size={16} />
          {t('Bisa ditandai mulai', 'Can be ticked from')} {clock(slotMs - OPENS_BEFORE_MS)}
        </p>
      )}

      {!log && open && (
        <div className="dose-actions">
          <button className="btn btn-secondary" disabled={busy} onClick={() => photoInput.current?.click()}>
            <Icon name="camera" size={20} />
            {t('Foto', 'Photo')}
          </button>
          <button className="btn" disabled={busy} onClick={() => mark('taken')}>
            {busy ? t('Menyimpan…', 'Saving…') : (
              <>
                <Icon name="check" size={20} stroke={2.6} />
                {t('Sudah diminum', 'Taken')}
              </>
            )}
          </button>
          <input ref={photoInput} type="file" accept="image/*" capture="environment" hidden onChange={onPhotoPicked} />
          <button className="link dose-not" disabled={busy} onClick={() => mark('missed')}>
            {t('Tidak diminum', 'Not taken')}
          </button>
        </div>
      )}

      {log && (
        <button className="link dose-undo" disabled={busy} onClick={() => mark(log.status === 'taken' ? 'missed' : 'taken')}>
          {log.status === 'taken'
            ? t('Salah? Tandai tidak diminum', 'Wrong? Mark as not taken')
            : t('Salah? Tandai sudah diminum', 'Wrong? Mark as taken')}
        </button>
      )}
    </li>
  )
}

function StatusDot({ state }) {
  if (state === 'taken') return <span className="dot dot-ok"><Icon name="check" size={20} stroke={3} /></span>
  if (state === 'missed') return <span className="dot dot-bad"><Icon name="x" size={18} stroke={3} /></span>
  if (state === 'late') return <span className="dot dot-warn"><Icon name="alert" size={18} stroke={2.4} /></span>
  return <span className="dot dot-due" />
}

function StatusLine({ state, log, t }) {
  if (state === 'taken')
    return (
      <div className="dose-status ok">
        {t('Sudah diminum', 'Taken')} {clock(log.logged_at)}
        {log.photo_path ? ` · ${t('ada foto', 'with photo')}` : ''}
      </div>
    )
  if (state === 'missed') return <div className="dose-status bad">{t('Tidak diminum', 'Not taken')}</div>
  if (state === 'late') return <div className="dose-status warn">{t('Terlambat, belum ditandai', 'Late, not ticked yet')}</div>
  return null
}
