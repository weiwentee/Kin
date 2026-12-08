import { useEffect, useState } from 'react'
import TopBar from '../components/TopBar'
import Icon from '../components/Icon'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { lastSeen, markSeen } from '../lib/inbox'
import { clock, shortDate, todaySG } from '../lib/time'
import './Inbox.css'

// Family: every note from the helper, newest first, English on top and her own words underneath.
// Opening this page clears the bell's unread count; notes that were new stay marked "New" until you leave.
export default function Inbox() {
  const { member } = useAuth()
  const pid = member?.patient_id
  const [notes, setNotes] = useState(null)
  const [error, setError] = useState('')
  const [seenBefore] = useState(() => (pid ? lastSeen(pid) : null))

  useEffect(() => {
    if (!pid) return
    let live = true
    async function load() {
      const { data, error: err } = await supabase
        .from('notes')
        .select('id, kind, audio_path, original_text, original_lang, translated_text, created_at')
        .eq('patient_id', pid)
        .order('created_at', { ascending: false })
        .limit(50)
      if (!live) return
      if (err) setError(err.message)
      else {
        setNotes(data)
        markSeen(pid)
      }
    }
    load()
    // A note arriving while the inbox is open appears straight away
    const channel = supabase
      .channel(`inbox-page-${pid}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notes', filter: `patient_id=eq.${pid}` }, load)
      .subscribe()
    return () => {
      live = false
      supabase.removeChannel(channel)
    }
  }, [pid])

  const isNew = (n) => !seenBefore || n.created_at > seenBefore

  return (
    <main className="screen">
      <TopBar back="/family" />
      <header className="hero">
        <h1>Notes from the helper</h1>
        <p className="hero-sub">Translated from Bahasa Indonesia. Her own words are shown underneath.</p>
      </header>

      {error && <p className="error" role="alert">{error}</p>}
      {!notes && !error && <div className="skeleton" />}
      {notes && notes.length === 0 && <p className="hint">No notes yet. When the helper leaves a voice note, it appears here.</p>}

      {notes && notes.length > 0 && (
        <ul className="list inbox-list">
          {notes.map((n, i) => (
            <li key={n.id}>
              {(i === 0 || dayOf(notes[i - 1].created_at) !== dayOf(n.created_at)) && (
                <h2 className="inbox-day">{dayLabel(n.created_at)}</h2>
              )}
              <div className={`card note-card${isNew(n) ? ' is-new' : ''}`}>
                <div className="note-meta">
                  <Icon name={n.kind === 'voice' ? 'mic' : 'note'} size={16} />
                  {clock(n.created_at)}
                  {isNew(n) && <span className="badge inbox-new">New</span>}
                </div>
                <div className="note-text">{n.translated_text ?? 'Translation pending…'}</div>
                {n.original_text && (
                  <div className="note-original">
                    <span className="note-lang">{n.original_lang === 'id' ? 'Bahasa Indonesia' : n.original_lang}</span>
                    {n.original_text}
                  </div>
                )}
                {n.audio_path && <PlayButton path={n.audio_path} />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}

const dayOf = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore' }).format(new Date(ts))

function dayLabel(ts) {
  const d = dayOf(ts)
  const today = todaySG()
  if (d === today) return 'Today'
  const y = new Date(`${today}T12:00:00+08:00`)
  y.setDate(y.getDate() - 1)
  if (d === dayOf(y)) return 'Yesterday'
  return shortDate(ts)
}

// Her recording, through a short-lived private link (the voice-notes bucket is private)
function PlayButton({ path }) {
  const [url, setUrl] = useState(null)
  const [failed, setFailed] = useState(false)

  async function load() {
    const { data, error } = await supabase.storage.from('voice-notes').createSignedUrl(path, 300)
    if (error) setFailed(true)
    else setUrl(data.signedUrl)
  }

  if (url) return <audio className="note-audio" src={url} controls autoPlay />
  return (
    <button className="link photo-link" onClick={load}>
      <Icon name="play" size={18} />
      {failed ? 'Could not load the recording' : 'Play her recording'}
    </button>
  )
}
