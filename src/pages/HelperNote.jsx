import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import TopBar from '../components/TopBar'
import Icon from '../components/Icon'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/lang'
import { supabase } from '../lib/supabase'
import { callApi, toBase64 } from '../lib/api'
import { todaySG } from '../lib/time'
import './HelperNote.css'

// The helper records a note in Bahasa Indonesia (or types one).
// Kin writes down what she said and translates it; the family reads English
// with her own words shown underneath. Kin translates only: no advice, no diagnosis.

const MAX_SECONDS = 60

// The first recording format this browser supports (Chrome/Android: webm, iPhone: mp4).
function pickType() {
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']
  return types.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) ?? ''
}

const canRecord = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder)

export default function HelperNote() {
  const { member } = useAuth()
  const { t } = useLang()
  const pid = member?.patient_id

  const [mode, setMode] = useState(canRecord() ? 'voice' : 'text') // voice | text
  const [phase, setPhase] = useState('idle') // idle | recording | transcribing | review | sending | sent
  const [seconds, setSeconds] = useState(0)
  const [audio, setAudio] = useState(null) // { blob, url }
  const [text, setText] = useState('')
  const [draft, setDraft] = useState(null) // what Kin heard, before she sends it
  const [result, setResult] = useState(null) // { original_text, translated_text }
  const [error, setError] = useState('')

  const recorder = useRef(null)
  const stream = useRef(null)
  const timer = useRef(null)

  // Stop the microphone and timer if she leaves the page mid-recording.
  useEffect(
    () => () => {
      clearInterval(timer.current)
      if (recorder.current?.state === 'recording') recorder.current.stop()
      stream.current?.getTracks().forEach((tr) => tr.stop())
    },
    [],
  )

  // Free the old recording's memory when it is replaced.
  useEffect(() => () => audio && URL.revokeObjectURL(audio.url), [audio])

  async function start() {
    setError('')
    if (!canRecord()) {
      setError(t('Rekam suara tidak bisa di sini. Tulis catatan saja.', 'Recording does not work here (it needs https). Type the note instead.'))
      setMode('text')
      return
    }
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      setError(t('Izinkan mikrofon di browser, lalu coba lagi.', 'Allow the microphone in the browser, then try again.'))
      return
    }

    const type = pickType()
    const rec = new MediaRecorder(stream.current, type ? { mimeType: type } : undefined)
    const chunks = []
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    rec.onstop = () => {
      clearInterval(timer.current)
      stream.current?.getTracks().forEach((tr) => tr.stop())
      const blob = new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' })
      setAudio({ blob, url: URL.createObjectURL(blob) })
      transcribe(blob)
    }
    recorder.current = rec
    rec.start()

    const startedAt = Date.now()
    setSeconds(0)
    setPhase('recording')
    timer.current = setInterval(() => {
      const s = Math.floor((Date.now() - startedAt) / 1000)
      setSeconds(s)
      if (s >= MAX_SECONDS) stop()
    }, 250)
  }

  function stop() {
    clearInterval(timer.current)
    if (recorder.current?.state === 'recording') recorder.current.stop()
  }

  function again() {
    setAudio(null)
    setText('')
    setDraft(null)
    setResult(null)
    setError('')
    setSeconds(0)
    setPhase('idle')
  }

  // As soon as she stops: Kin writes down what she said and translates it, so she can check it.
  async function transcribe(blob) {
    setError('')
    setPhase('transcribing')
    try {
      const mimeType = (blob.type || 'audio/webm').split(';')[0]
      const r = await callApi('translate', { audio: await toBase64(blob), mimeType, from: 'id', to: 'en' })
      setDraft({ original_text: r.original_text, translated_text: r.translated_text, mimeType })
      setPhase('review')
    } catch (err) {
      console.error(err)
      setError(
        err.status === 422
          ? t('Suara kurang jelas. Coba rekam lagi di tempat yang tenang.', 'Could not hear that clearly. Record again somewhere quiet.')
          : t(`Gagal membaca rekaman: ${err.message}`, `Could not read the recording: ${err.message}`),
      )
      setPhase('idle')
    }
  }

  async function send() {
    setError('')
    setPhase('sending')
    try {
      let saved
      if (mode === 'voice') {
        // Keep the recording too, so the family can hear her own voice if they want.
        const { mimeType } = draft
        const ext = mimeType.includes('mp4') ? 'm4a' : mimeType.includes('ogg') ? 'ogg' : 'webm'
        const path = `${pid}/${todaySG()}/${Date.now()}.${ext}`
        const { error: upErr } = await supabase.storage.from('voice-notes').upload(path, audio.blob, { contentType: mimeType })
        if (upErr) console.warn('Voice file not stored, saving the text only:', upErr.message)

        saved = { kind: 'voice', audio_path: upErr ? null : path, original_text: draft.original_text, translated_text: draft.translated_text }
      } else {
        const clean = text.trim()
        const r = await callApi('translate', { text: clean, from: 'id', to: 'en' })
        saved = { kind: 'text', audio_path: null, original_text: clean, translated_text: r.translated_text }
      }

      // The family sees the words (English, with her Indonesian underneath) on their home screen.
      const { error: noteErr } = await supabase.from('notes').insert({
        patient_id: pid,
        ...saved,
        original_lang: 'id',
        translated_lang: 'en',
      })
      if (noteErr) throw noteErr

      setResult(saved)
      setPhase('sent')
    } catch (err) {
      console.error(err)
      setError(t(`Gagal mengirim: ${err.message}`, `Could not send: ${err.message}`))
      setPhase(mode === 'voice' ? 'review' : 'idle')
    }
  }

  const busy = phase === 'sending'

  return (
    <main className="screen">
      <TopBar back="/helper" />
      <header className="hero">
        <h1>{t('Catatan untuk keluarga', 'Note for the family')}</h1>
        <p className="hero-sub">
          {t(
            'Ceritakan keadaan Nenek dalam Bahasa Indonesia. Keluarga membacanya dalam bahasa Inggris.',
            'Tell the family how Grandma is, in Bahasa Indonesia. They read it in English.',
          )}
        </p>
      </header>

      {phase !== 'sent' && (
        <div className="segmented" role="tablist">
          <button role="tab" aria-selected={mode === 'voice'} disabled={busy || phase === 'recording' || phase === 'transcribing'} onClick={() => { again(); setMode('voice') }}>
            <Icon name="mic" size={18} /> {t('Suara', 'Voice')}
          </button>
          <button role="tab" aria-selected={mode === 'text'} disabled={busy || phase === 'recording' || phase === 'transcribing'} onClick={() => { again(); setMode('text') }}>
            <Icon name="keyboard" size={18} /> {t('Tulis', 'Type')}
          </button>
        </div>
      )}

      {error && <p className="error note-error" role="alert">{error}</p>}

      {mode === 'voice' && phase === 'idle' && (
        <div className="stack">
          <button className="record-btn" onClick={start}>
            <span className="record-icon"><Icon name="mic" size={26} stroke={2.2} /></span>
            {t('Mulai rekam', 'Start recording')}
          </button>
          <p className="hint center">
            {t('Contoh: “Nenek pusing setelah makan siang.”', 'Example: “Nenek pusing setelah makan siang.” (Grandma is dizzy after lunch.)')}
          </p>
        </div>
      )}

      {phase === 'recording' && (
        <div className="stack">
          <button className="record-btn is-recording" onClick={stop}>
            <span className="record-icon"><Icon name="stop" size={22} /></span>
            {t('Selesai', 'Stop')} · {seconds}s / {MAX_SECONDS}s
          </button>
          <p className="hint center" role="status">{t('Sedang merekam…', 'Recording…')}</p>
        </div>
      )}

      {phase === 'transcribing' && (
        <p className="card working" role="status"><span className="spinner" aria-hidden="true" />{t('Kin sedang menulis catatan Anda…', 'Kin is writing down your note…')}</p>
      )}

      {mode === 'voice' && (phase === 'review' || phase === 'sending') && draft && (
        <div className="stack">
          <div className="card heard-card">
            <p className="sent-label">{t('Kin mendengar:', 'Kin heard:')}</p>
            <p className="heard-text">{draft.original_text}</p>
            <p className="sent-label">{t('Keluarga akan membaca (bahasa Inggris):', 'The family will read (English):')}</p>
            <p>{draft.translated_text}</p>
          </div>
          <p className="hint">{t('Ada yang salah? Rekam ulang.', 'Something wrong? Record again.')}</p>
          <button className="btn" disabled={busy} onClick={send}>
            {busy ? t('Mengirim…', 'Sending…') : t('Benar, kirim ke keluarga', 'Correct, send to the family')}
          </button>
          <button className="btn btn-secondary" disabled={busy} onClick={again}>{t('Rekam ulang', 'Record again')}</button>
          {audio && (
            <details className="listen">
              <summary>{t('Dengarkan rekaman', 'Listen to the recording')}</summary>
              <audio className="playback" controls src={audio.url} />
            </details>
          )}
        </div>
      )}

      {mode === 'text' && phase !== 'sent' && (
        <div className="stack">
          <label className="field">
            <span>{t('Catatan', 'Note')}</span>
            <textarea
              rows={4}
              maxLength={1000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t('Tulis di sini…', 'Write here (in Bahasa Indonesia)…')}
            />
          </label>
          <button className="btn" disabled={busy || !text.trim()} onClick={send}>
            {busy ? t('Mengirim…', 'Sending…') : t('Kirim ke keluarga', 'Send to the family')}
          </button>
        </div>
      )}

      {phase === 'sent' && result && (
        <div className="stack">
          <div className="card sent-card" role="status">
            <strong>{t('Terkirim ✓', 'Sent ✓')}</strong>
            <p className="sent-label">{t('Yang Anda katakan:', 'What you said:')}</p>
            <p>{result.original_text}</p>
            <p className="sent-label">{t('Yang dibaca keluarga (bahasa Inggris):', 'What the family reads (English):')}</p>
            <p>{result.translated_text}</p>
          </div>
          <button className="btn" onClick={again}>{t('Buat catatan lagi', 'Make another note')}</button>
          <Link to="/helper" className="btn btn-secondary">{t('Kembali ke daftar obat', 'Back to the medicine list')}</Link>
        </div>
      )}
    </main>
  )
}
