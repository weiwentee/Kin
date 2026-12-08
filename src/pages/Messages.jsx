import { useCallback, useEffect, useState } from 'react'
import TopBar from '../components/TopBar'
import Icon from '../components/Icon'
import { useAuth } from '../lib/auth'
import { canRecord, useRecorder } from '../lib/recorder'
import { deleteMessage, loadLastPlays, loadMessages, messageLink, saveMessage, setActive } from '../lib/familyVoice'
import { clock, shortDate, todaySG } from '../lib/time'
import './Messages.css'

// Voices for Ah Ma: a grandchild records a short message. When the helper ticks a round of
// medicines, one plays on her phone for Ah Ma ("Morning medicines done!"). They take turns.

const MAX_SECONDS = 30

export default function Messages() {
  const { member } = useAuth()
  const pid = member?.patient_id
  const name = member?.patients?.display_name ?? 'Ah Ma'

  const [messages, setMessages] = useState(null)
  const [plays, setPlays] = useState({})
  const [from, setFrom] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const recorder = useRecorder({ maxSeconds: MAX_SECONDS })

  const load = useCallback(async () => {
    if (!pid) return
    const [m, p] = await Promise.all([loadMessages(pid), loadLastPlays(pid)])
    setMessages(m)
    setPlays(p)
  }, [pid])

  useEffect(() => {
    load()
  }, [load])

  async function start() {
    setError('')
    setNotice('')
    if (!(await recorder.start())) {
      setError(canRecord() ? 'Allow the microphone for Kin in your browser, then try again.' : 'Recording doesn’t work in this browser (it needs https).')
    }
  }

  async function save() {
    if (!from.trim()) return setError('Add who is speaking, e.g. “Jun Hao (grandson)”')
    setBusy(true)
    setError('')
    try {
      await saveMessage(pid, recorder.recording, from)
      setNotice(`Saved. ${name} hears it after a round of medicines.`)
      recorder.reset()
      setFrom('')
      load()
    } catch (e) {
      setError(/family_messages|bucket/i.test(e.message) ? 'Messages aren’t set up yet: run migration 009_family_voice.sql in Supabase.' : `Could not save: ${e.message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="screen">
      <TopBar back="/family" />
      <header className="hero">
        <h1>Voices for {name}</h1>
        <p className="hero-sub">Record a short hello. When the helper ticks a round of medicines, one plays on her phone for {name}.</p>
      </header>

      {error && <p className="error msg-gap" role="alert">{error}</p>}
      {notice && (
        <p className="headline headline-ok" role="status">
          <Icon name="check" />
          <span>{notice}</span>
        </p>
      )}

      <section className="card stack record-card">
        {recorder.status === 'idle' && (
          <>
            <button className="record-btn record-amber" onClick={start}>
              <span className="record-icon"><Icon name="mic" size={26} stroke={2.2} /></span>
              Record a message
            </button>
            <p className="hint center">Up to {MAX_SECONDS} seconds. Try: “Ah Ma, well done for taking your medicine! See you on Sunday.”</p>
          </>
        )}

        {recorder.status === 'recording' && (
          <>
            <button className="record-btn is-recording" onClick={recorder.stop}>
              <span className="record-icon"><Icon name="stop" size={22} /></span>
              Done · {recorder.seconds}s / {MAX_SECONDS}s
            </button>
            <p className="hint center" role="status">Recording… speak close to the phone.</p>
          </>
        )}

        {recorder.status === 'done' && recorder.recording && (
          <>
            <p className="eyebrow">Listen back</p>
            <audio controls src={recorder.recording.url} />
            <label className="field">
              <span>Who is speaking?</span>
              <input value={from} maxLength={60} placeholder="e.g. Jun Hao (grandson)" onChange={(e) => setFrom(e.target.value)} />
              <span className="field-hint">The helper’s screen says “a message from …”. Use a first name or nickname.</span>
            </label>
            <div className="row-2">
              <button className="btn btn-quiet" disabled={busy} onClick={recorder.reset}>Record again</button>
              <button className="btn" disabled={busy || !from.trim()} onClick={save}>{busy ? 'Saving…' : 'Save message'}</button>
            </div>
          </>
        )}
      </section>

      <section className="section">
        <div className="section-head">
          <h2>Messages</h2>
          {messages && <span className="eyebrow" style={{ margin: 0 }}>{messages.filter((m) => m.active).length} playing</span>}
        </div>
        {!messages && <div className="skeleton" />}
        {messages?.length === 0 && <p className="card empty-msgs">No messages yet. The first one you record plays after the next round of medicines.</p>}
        <ul className="list">
          {messages?.map((m) => (
            <MessageRow key={m.id} msg={m} lastPlay={plays[m.id]} onChanged={load} onError={setError} />
          ))}
        </ul>
        <p className="hint">Messages stay until you delete them. They are private to {name}’s care circle.</p>
      </section>
    </main>
  )
}

function MessageRow({ msg, lastPlay, onChanged, onError }) {
  const [url, setUrl] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const today = todaySG()

  async function listen() {
    try {
      setUrl(await messageLink(msg.audio_path))
    } catch (e) {
      onError(`Could not open it: ${e.message}`)
    }
  }

  async function run(fn) {
    setBusy(true)
    try {
      await fn()
      onChanged()
    } catch (e) {
      onError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const heard = lastPlay
    ? `Last played ${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore' }).format(new Date(lastPlay)) === today ? 'today' : shortDate(lastPlay)} at ${clock(lastPlay)}`
    : 'Not played yet'

  return (
    <li className={`card msg ${msg.active ? '' : 'is-off'}`}>
      <div className="msg-head">
        <span className="msg-avatar" aria-hidden="true">{msg.from_label.trim().charAt(0).toUpperCase()}</span>
        <div className="msg-text">
          <strong>{msg.from_label}</strong>
          <span>
            {msg.seconds ? `${msg.seconds}s · ` : ''}recorded {shortDate(msg.created_at)}
          </span>
          <span className={lastPlay ? 'msg-heard' : ''}>{heard}</span>
        </div>
        {!url && (
          <button className="icon-btn msg-play" onClick={listen} aria-label={`Listen to ${msg.from_label}`}>
            <Icon name="play" size={20} />
          </button>
        )}
      </div>
      {url && <audio controls autoPlay src={url} />}
      <div className="msg-actions">
        <label className="inline-check">
          <input type="checkbox" checked={msg.active} disabled={busy} onChange={(e) => run(() => setActive(msg.id, e.target.checked))} />
          Play for her
        </label>
        {!confirming ? (
          <button className="link danger" onClick={() => setConfirming(true)}>
            <Icon name="trash" size={18} /> Delete
          </button>
        ) : (
          <span className="msg-confirm">
            Delete for good?
            <button className="link danger" disabled={busy} onClick={() => run(() => deleteMessage(msg))}>Yes</button>
            <button className="link" onClick={() => setConfirming(false)}>No</button>
          </span>
        )}
      </div>
    </li>
  )
}
