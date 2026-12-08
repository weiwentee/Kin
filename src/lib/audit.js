// Access log: a line each time someone opens a private file or makes a summary.
// Records which file, never its contents. Fire-and-forget: a logging problem never blocks the user.
// It records views inside Kin; the database lets people add lines but never edit or delete them.
import { supabase } from './supabase'

export function logAccess(patientId, action, targetId = null) {
  if (!patientId) return
  supabase.auth.getUser().then(({ data }) => {
    if (!data?.user) return
    supabase
      .from('access_log')
      .insert({ patient_id: patientId, user_id: data.user.id, action, target_id: targetId })
      .then(({ error }) => {
        if (error) console.warn('Access log not saved:', error.message) // e.g. migration 007 not run yet
      })
  })
}

// Storage paths start with the patient id: "<patient_id>/2026-12-08/file.jpg"
export const patientFromPath = (path) => String(path).split('/')[0]

export const ACTION_LABELS = {
  view_photo: 'Viewed a dose photo',
  view_label: 'Viewed a label photo',
  play_voice: 'Played a voice note',
  make_summary: 'Made a visit summary',
  delete_old: 'Deleted old data',
  auto_delete: 'Kin deleted old data automatically',
}
