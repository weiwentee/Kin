// Shared dose logic for the helper's list and the family view.
import { supabase } from './supabase'
import { dayRange, isoDay, slotTime } from './time'
import { cleanPhoto } from './image'
import { logAccess, patientFromPath } from './audit'

export const LATE_AFTER_MS = 60 * 60 * 1000 // a dose counts as late 1 hour after its time

// 'taken' | 'missed' | 'late' | 'due'
export function doseState(log, slot, now = Date.now()) {
  if (log) return log.status
  return now - new Date(slot).getTime() > LATE_AFTER_MS ? 'late' : 'due'
}

// One day's schedule (confirmed medicines only) plus the dose logs for it.
// Returns { items: [...schedule items, each with .slot], logs: { schedule_item_id: log } }
export async function loadDay(patientId, date) {
  const { from, to } = dayRange(date)

  const [schedule, doses] = await Promise.all([
    supabase
      .from('schedule_items')
      .select('id, time_of_day, days_of_week, dose_amount, dose_unit, note_en, note_id, medicines!inner(name, strength, status, confirmed_at)')
      .eq('patient_id', patientId)
      .eq('medicines.status', 'confirmed') // hide stopped medicines
      .order('time_of_day'),
    supabase
      .from('dose_logs')
      .select('id, schedule_item_id, status, photo_path, logged_at, logged_by')
      .eq('patient_id', patientId)
      .gte('scheduled_for', from)
      .lt('scheduled_for', to),
  ])

  if (schedule.error) throw schedule.error
  if (doses.error) throw doses.error

  const logs = Object.fromEntries(doses.data.map((d) => [d.schedule_item_id, d]))
  const items = schedule.data
    .filter((i) => i.days_of_week.includes(isoDay(date)))
    .map((i) => ({ ...i, slot: slotTime(date, i.time_of_day) }))
    // A medicine added or changed at 10:00 starts from its next time, so an
    // 08:00 dose doesn't show as "late" (or get given twice) on the day it changed.
    .filter((i) => logs[i.id] || !i.medicines.confirmed_at || new Date(i.slot) >= new Date(i.medicines.confirmed_at))
  return { items, logs }
}

// A short-lived private link to a dose photo (works for 5 minutes)
export async function photoLink(path) {
  const { data, error } = await supabase.storage.from('dose-photos').createSignedUrl(path, 300)
  if (error) throw error
  logAccess(patientFromPath(path), 'view_photo', path)
  return data.signedUrl
}

// Save "taken" or "missed" for one dose, with an optional photo.
// Used by the helper, and by the family on the helper's rest day. logged_by records who.
export async function markDose(patientId, date, item, status, photo, existingLog) {
  let photo_path = existingLog?.photo_path ?? null
  // Whoever saves it now is recorded, so a correction shows "by family" or "by helper"
  const { data: auth } = await supabase.auth.getSession()
  const logged_by = auth.session?.user?.id

  if (photo) {
    const jpeg = await cleanPhoto(photo) // strips location data, shrinks it
    // Path must start with the patient id: the storage security rules check it.
    const path = `${patientId}/${date}/${item.id}-${Date.now()}.jpg`
    const { error } = await supabase.storage.from('dose-photos').upload(path, jpeg, { contentType: 'image/jpeg' })
    if (error) throw error
    photo_path = path
  }

  const { data, error } = await supabase
    .from('dose_logs')
    .upsert(
      {
        patient_id: patientId,
        schedule_item_id: item.id,
        scheduled_for: slotTime(date, item.time_of_day),
        status,
        photo_path,
        logged_by,
        logged_at: new Date().toISOString(),
      },
      { onConflict: 'schedule_item_id,scheduled_for' },
    )
    .select('id, schedule_item_id, status, photo_path, logged_at, logged_by')
    .single()

  if (error) throw error
  return data
}
