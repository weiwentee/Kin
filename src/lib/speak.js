// Read text aloud with the phone's built-in voice (no AI, no internet needed, nothing sent anywhere).
import { formatAmount, unitLabel } from './slots'

export const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window

export function speak(text, lang = 'id') {
  if (!canSpeak) return false
  const code = lang === 'en' ? 'en-GB' : 'id-ID'
  window.speechSynthesis.cancel() // stop anything already playing
  const u = new SpeechSynthesisUtterance(text)
  u.lang = code
  const voice = window.speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-').startsWith(code.slice(0, 2)))
  if (voice) u.voice = voice
  u.rate = 0.9 // a little slower, easier to follow
  window.speechSynthesis.speak(u)
  return true
}

export function stopSpeaking() {
  if (canSpeak) window.speechSynthesis.cancel()
}

// "Jam 08.00. Metformin 500 mg. 1 tablet. Setelah sarapan."
export function doseSentence(item, lang = 'id') {
  const time = item.time_of_day.slice(0, 5).replace(':', lang === 'en' ? ':' : '.')
  const note = lang === 'en' ? item.note_en : item.note_id
  return [
    `${lang === 'en' ? 'At' : 'Jam'} ${time}`,
    `${item.medicines.name} ${item.medicines.strength ?? ''}`.trim(),
    `${formatAmount(item.dose_amount)} ${unitLabel(item.dose_unit, lang)}`,
    note,
  ]
    .filter(Boolean)
    .join('. ')
}
