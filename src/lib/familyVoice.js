// Grandkid voice messages: short recordings from the family that play for the senior
// after the helper ticks a round of medicines ("Morning pills done -> hear Jun Hao").
// Needs supabase/migrations/009_family_voice.sql. Until it is run, these return empty
// lists and the rest of Kin works as before.
import { supabase } from './supabase'
import { todaySG } from './time'
import { audioExt } from './recorder'

const BUCKET = 'family-voice'

export async function loadMessages(patientId, { activeOnly = false } = {}) {
  if (!patientId) return []
  let q = supabase.from('family_messages').select('*').eq('patient_id', patientId).order('created_at', { ascending: false })
  if (activeOnly) q = q.eq('active', true)
  const { data, error } = await q
  if (error) {
    console.warn('Grandkid messages not available:', error.message) // e.g. migration 008 not run yet
    return []
  }
  return data
}

// Latest play of each message: { message_id: played_at }
export async function loadLastPlays(patientId) {
  const { data, error } = await supabase
    .from('message_plays')
    .select('message_id, played_at')
    .eq('patient_id', patientId)
    .order('played_at', { ascending: false })
    .limit(50)
  if (error) return {}
  const last = {}
  data.forEach((p) => (last[p.message_id] ??= p.played_at))
  return last
}

// A private link to the recording that works for 5 minutes
export async function messageLink(path) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 300)
  if (error) throw error
  return data.signedUrl
}

// "Ah Ma heard it at 08:07": the family sees this on the messages page.
export function logPlay(patientId, messageId) {
  supabase
    .from('message_plays')
    .insert({ patient_id: patientId, message_id: messageId })
    .then(({ error }) => error && console.warn('Play not logged:', error.message))
}

export async function saveMessage(patientId, { blob, mimeType, seconds }, fromLabel) {
  const path = `${patientId}/${todaySG()}/${Date.now()}.${audioExt(mimeType)}`
  const up = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: mimeType })
  if (up.error) throw up.error
  const { error } = await supabase.from('family_messages').insert({
    patient_id: patientId,
    from_label: fromLabel.trim(),
    audio_path: path,
    mime_type: mimeType,
    seconds,
  })
  if (error) {
    await supabase.storage.from(BUCKET).remove([path])
    throw error
  }
}

export async function setActive(id, active) {
  const { error } = await supabase.from('family_messages').update({ active }).eq('id', id)
  if (error) throw error
}

export async function deleteMessage(msg) {
  const { error } = await supabase.from('family_messages').delete().eq('id', msg.id)
  if (error) throw error
  await supabase.storage.from(BUCKET).remove([msg.audio_path])
}

// Take turns: the message heard longest ago (or never) plays next.
export function pickNext(messages, lastPlays) {
  if (!messages.length) return null
  return [...messages].sort((a, b) => (lastPlays[a.id] ?? '').localeCompare(lastPlays[b.id] ?? ''))[0]
}
