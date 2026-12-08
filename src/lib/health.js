// Health profile: allergies, conditions, past operations, care team, and scanned documents.
// Needs supabase/migrations/011_health_profile.sql. Until it is run, loadProfile returns { ready: false }.
import { supabase } from './supabase'
import { logAccess } from './audit'

export const CATEGORIES = {
  allergy: { en: 'Allergies', one: 'Allergy', id: 'Alergi', icon: 'alert' },
  condition: { en: 'Conditions', one: 'Condition', id: 'Kondisi', icon: 'pulse' },
  procedure: { en: 'Operations & hospital stays', one: 'Operation or stay', id: 'Operasi & rawat inap', icon: 'clipboard' },
  care_team: { en: 'Care team', one: 'Doctor or clinic', id: 'Dokter & klinik', icon: 'user' },
  other: { en: 'Other notes', one: 'Note', id: 'Catatan lain', icon: 'note' },
}

export const DOC_TYPES = {
  discharge: 'Discharge summary',
  memo: 'Doctor’s memo',
  referral: 'Referral letter',
  lab: 'Test results',
  appointment: 'Appointment card',
  prescription: 'Prescription',
  other: 'Other document',
}

export async function loadProfile(patientId, { withDocuments = true } = {}) {
  const items = await supabase.from('profile_items').select('*').eq('patient_id', patientId).order('created_at')
  if (items.error) {
    console.warn('Health profile not available:', items.error.message) // e.g. migration 011 not run yet
    return { ready: false, items: [], documents: [] }
  }
  let documents = []
  if (withDocuments) {
    const d = await supabase.from('health_documents').select('*').eq('patient_id', patientId).order('issued_on', { ascending: false })
    documents = d.data ?? []
  }
  return { ready: true, items: items.data, documents }
}

// A kept document photo, through a private link that works for 5 minutes (and is logged).
export async function documentLink(doc) {
  const { data, error } = await supabase.storage.from('health-docs').createSignedUrl(doc.image_path, 300)
  if (error) throw error
  logAccess(doc.patient_id, 'view_document', doc.id)
  return data.signedUrl
}

export async function deleteDocument(doc) {
  const { error } = await supabase.from('health_documents').delete().eq('id', doc.id)
  if (error) throw error
  if (doc.image_path) await supabase.storage.from('health-docs').remove([doc.image_path])
}

export async function saveItem(patientId, item) {
  const row = {
    category: item.category,
    title_en: item.title_en.trim(),
    title_id: item.title_id?.trim() || null,
    detail: item.detail?.trim() || null,
    since: item.since?.trim() || null,
    status: item.status ?? 'current',
  }
  const q = item.id
    ? supabase.from('profile_items').update({ ...row, updated_at: new Date().toISOString() }).eq('id', item.id)
    : supabase.from('profile_items').insert({ ...row, patient_id: patientId, document_id: item.document_id ?? null })
  const { error } = await q
  if (error) throw error
}

export async function deleteItem(id) {
  const { error } = await supabase.from('profile_items').delete().eq('id', id)
  if (error) throw error
}

// "Allergy: Penicillin (rash)" for one line
export const itemLine = (i, lang = 'en') =>
  `${lang === 'id' ? i.title_id || i.title_en : i.title_en}${i.detail ? ` (${i.detail})` : ''}`
