import { useEffect, useRef, useState } from 'react'
import Icon from './Icon'
import { useBackCloses } from './Sheet'
import { useLang } from '../lib/lang'
import { logPlay, messageLink } from '../lib/familyVoice'

// Shown on the helper's phone when a round of medicines is done:
// "Morning medicines done! A message from Jun Hao for Grandma" with one big Play button.
// It tries to start by itself; phones that block that just wait for the Play tap.
export default function GrandkidSheet({ message, patientId, reason, onClose }) {
  const { t } = useLang()
  const audio = useRef(null)
  const closeBtn = useRef(null)
  const [url, setUrl] = useState(null)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  const logged = useRef(false)
  useBackCloses(onClose)

  useEffect(() => {
    let cancelled = false
    messageLink(message.audio_path).then(
      (u) => !cancelled && setUrl(u),
      () => !cancelled && setFailed(true),
    )
    return () => {
      cancelled = true
    }
  }, [message.audio_path])

  // Try to play straight away (allowed on most phones right after a tap)
  useEffect(() => {
    if (url) audio.current?.play().catch(() => {})
  }, [url])

  useEffect(() => {
    closeBtn.current?.focus()
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  function onPlay() {
    setPlaying(true)
    if (!logged.current) {
      logged.current = true
      logPlay(patientId, message.id)
    }
  }

  function toggle() {
    const a = audio.current
    if (!a) return
    if (a.paused) a.play().catch(() => setFailed(true))
    else a.pause()
  }

  const from = message.from_label
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet gk-sheet" role="dialog" aria-modal="true" aria-labelledby="gk-title" onClick={(e) => e.stopPropagation()}>
        <div className="gk-burst" aria-hidden="true">
          <Icon name="heart" size={34} stroke={2.2} />
        </div>
        {reason && <p className="gk-reason">{reason}</p>}
        <h2 id="gk-title" className="gk-title">
          {t('Pesan untuk Nenek', 'A message for Grandma')}
        </h2>
        <p className="gk-from">{t(`dari ${from}`, `from ${from}`)}</p>

        <button className={`gk-play ${playing ? 'is-playing' : ''}`} onClick={toggle} disabled={!url} aria-label={playing ? t('Jeda', 'Pause') : t('Putar', 'Play')}>
          {playing ? (
            <span className="gk-bars" aria-hidden="true"><span /><span /><span /><span /></span>
          ) : (
            <Icon name="play" size={40} />
          )}
        </button>
        <p className="gk-hint">
          {failed
            ? t('Pesan tidak bisa diputar sekarang.', 'The message can’t play right now.')
            : playing
              ? t('Sedang diputar… dekatkan ke Nenek', 'Playing… hold it close to Grandma')
              : t('Tekan untuk memutar untuk Nenek', 'Tap to play it for Grandma')}
        </p>
        {url && (
          <audio ref={audio} src={url} onPlay={onPlay} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} preload="auto" />
        )}

        <button ref={closeBtn} className="btn btn-quiet btn-block" onClick={onClose}>
          {t('Tutup', 'Close')}
        </button>
      </div>
    </div>
  )
}
