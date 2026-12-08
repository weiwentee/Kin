import { useEffect, useRef, useState } from 'react'

// A small voice recorder for the browser, shared by the visits calendar and grandkid messages.
// (The helper's voice note has its own copy of this logic in HelperNote.jsx.)
// Recording needs https or localhost, and permission for the microphone.

export const canRecord = () => typeof window !== 'undefined' && !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder)

// The first format this browser can record (Chrome/Android: webm, iPhone: mp4)
function pickType() {
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']
  return types.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) ?? ''
}

// status: 'idle' | 'recording' | 'done'
// onDone(recording) runs when recording stops: { blob, url, mimeType, seconds }
export function useRecorder({ maxSeconds = 60, onDone } = {}) {
  const [status, setStatus] = useState('idle')
  const [seconds, setSeconds] = useState(0)
  const [recording, setRecording] = useState(null)
  const [error, setError] = useState('')
  const rec = useRef(null)
  const stream = useRef(null)
  const timer = useRef(null)
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  })

  // Stop the microphone if the page closes mid-recording
  useEffect(
    () => () => {
      clearInterval(timer.current)
      if (rec.current?.state === 'recording') rec.current.stop()
      stream.current?.getTracks().forEach((t) => t.stop())
    },
    [],
  )

  // Free the old recording's memory when it is replaced
  useEffect(() => () => recording && URL.revokeObjectURL(recording.url), [recording])

  async function start() {
    setError('')
    if (!canRecord()) {
      setError('no-recorder')
      return false
    }
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      setError('no-mic')
      return false
    }
    const type = pickType()
    const r = new MediaRecorder(stream.current, type ? { mimeType: type } : undefined)
    const chunks = []
    const startedAt = Date.now()
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    r.onstop = () => {
      clearInterval(timer.current)
      stream.current?.getTracks().forEach((t) => t.stop())
      const mimeType = (r.mimeType || type || 'audio/webm').split(';')[0]
      const blob = new Blob(chunks, { type: mimeType })
      const result = { blob, url: URL.createObjectURL(blob), mimeType, seconds: Math.max(1, Math.round((Date.now() - startedAt) / 1000)) }
      setRecording(result)
      setStatus('done')
      done.current?.(result)
    }
    rec.current = r
    r.start()
    setSeconds(0)
    setStatus('recording')
    timer.current = setInterval(() => {
      const s = Math.floor((Date.now() - startedAt) / 1000)
      setSeconds(s)
      if (s >= maxSeconds) stop()
    }, 250)
    return true
  }

  function stop() {
    clearInterval(timer.current)
    if (rec.current?.state === 'recording') rec.current.stop()
  }

  function reset() {
    setRecording(null)
    setSeconds(0)
    setError('')
    setStatus('idle')
  }

  return { status, seconds, recording, error, start, stop, reset }
}

// File extension for a recording type, for storage paths
export const audioExt = (mimeType) => (mimeType.includes('mp4') ? 'm4a' : mimeType.includes('ogg') ? 'ogg' : 'webm')
