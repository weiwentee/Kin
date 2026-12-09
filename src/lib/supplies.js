// Supplies: what's at home, how fast it's used, and when it runs out.
// Plain code, no AI: the numbers come from her schedule, the helper's logs or the family's estimate.
// Needs supabase/migrations/010_supplies.sql. Until it is run, loadSupplies returns { ready: false }.
import { supabase } from './supabase'
import { addDays, dayRange, todaySG } from './time'

// Kinds of supply, with a default unit and an icon (see components/Icon.jsx)
export const KINDS = {
  medicine: { en: 'Medicine', id: 'Obat', icon: 'pill', unit: 'tablet' },
  inhaler: { en: 'Inhaler', id: 'Inhaler', icon: 'inhaler', unit: 'puff' },
  diaper: { en: 'Diapers', id: 'Popok', icon: 'diaper', unit: 'piece' },
  nutrition: { en: 'Milk & nutrition', id: 'Susu & nutrisi', icon: 'milk', unit: 'scoop' },
  care: { en: 'Care items', id: 'Perlengkapan', icon: 'box', unit: 'piece' },
  other: { en: 'Other', id: 'Lainnya', icon: 'box', unit: 'piece' },
}

// The two tabs on the Supplies screens. Every kind belongs to exactly one.
export const GROUPS = {
  medicine: { en: 'Medicines', id: 'Obat', icon: 'pill', kinds: ['medicine', 'inhaler'], newKind: 'medicine' },
  daily: { en: 'Daily needs', id: 'Kebutuhan harian', icon: 'box', kinds: ['diaper', 'nutrition', 'care', 'other'], newKind: 'diaper' },
}

export const groupOf = (kind) => (GROUPS.medicine.kinds.includes(kind) ? 'medicine' : 'daily')

// Units, with the word the helper sees
export const SUPPLY_UNITS = {
  tablet: { en: 'tablet', many: 'tablets', id: 'tablet' },
  capsule: { en: 'capsule', many: 'capsules', id: 'kapsul' },
  puff: { en: 'puff', many: 'puffs', id: 'semprotan' },
  piece: { en: 'piece', many: 'pieces', id: 'buah' },
  scoop: { en: 'scoop', many: 'scoops', id: 'sendok takar' },
  g: { en: 'g', many: 'g', id: 'gram' },
  ml: { en: 'ml', many: 'ml', id: 'ml' },
  sachet: { en: 'sachet', many: 'sachets', id: 'sachet' },
  bottle: { en: 'bottle', many: 'bottles', id: 'botol' },
  pack: { en: 'pack', many: 'packs', id: 'bungkus' },
  drop: { en: 'drop', many: 'drops', id: 'tetes' },
}

export function unitWord(unit, n = 2, lang = 'en') {
  const u = SUPPLY_UNITS[unit]
  if (!u) return unit
  if (lang === 'id') return u.id
  return Number(n) === 1 ? u.en : u.many
}

// 12.5 -> "12.5", 12 -> "12"
export const num = (n) => String(Math.round(Number(n) * 10) / 10)

const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, '')

// Everything the Supplies screens need, in one go.
export async function loadSupplies(patientId) {
  const since = dayRange(addDays(todaySG(), -7)).from
  const [s, sched, ev] = await Promise.all([
    supabase.from('supplies').select('*').eq('patient_id', patientId).eq('active', true).order('name'),
    supabase
      .from('schedule_items')
      .select('dose_amount, dose_unit, days_of_week, medicines!inner(name, strength, status)')
      .eq('patient_id', patientId)
      .eq('medicines.status', 'confirmed'),
    supabase
      .from('supply_events')
      .select('supply_id, reason, change, at')
      .eq('patient_id', patientId)
      .gte('at', since)
      .order('at'),
  ])
  if (s.error) {
    console.warn('Supplies not available:', s.error.message) // e.g. migration 010 not run yet
    return { ready: false, supplies: [] }
  }
  const schedule = sched.data ?? []
  const events = ev.data ?? []
  return { ready: true, supplies: s.data.map((x) => withForecast(x, schedule, events)) }
}

// How much is used a day, and where that number comes from.
//   1. Her schedule (medicines and inhalers on the daily list): exact.
//   2. The helper's "used" logs over the past week, once there are 3+ days of them.
//   3. The family's own estimate.
export function dailyUse(supply, schedule, events) {
  if (supply.medicine_name) {
    const items = schedule.filter(
      (i) =>
        norm(i.medicines.name) === norm(supply.medicine_name) &&
        norm(i.medicines.strength) === norm(supply.medicine_strength) &&
        i.dose_unit === supply.unit,
    )
    if (items.length) {
      const perDay = items.reduce((sum, i) => sum + Number(i.dose_amount) * (i.days_of_week.length / 7), 0)
      return { perDay, basis: 'schedule' }
    }
  }

  const used = events.filter((e) => e.supply_id === supply.id && (e.reason === 'used' || e.reason === 'dose') && e.change < 0)
  if (used.length) {
    const first = new Date(used[0].at).getTime()
    const days = Math.min(7, (Date.now() - first) / 86_400_000)
    if (days >= 3) {
      const total = used.reduce((sum, e) => sum - Number(e.change), 0)
      return { perDay: total / days, basis: 'logs' }
    }
  }

  if (supply.per_day > 0) return { perDay: Number(supply.per_day), basis: 'estimate' }
  return { perDay: 0, basis: 'none' }
}

// Adds .use, .daysLeft, .runsOut ("YYYY-MM-DD"), .status and .buy to a supply.
export function withForecast(supply, schedule, events) {
  const use = dailyUse(supply, schedule, events)
  const onHand = Number(supply.on_hand)
  const daysLeft = use.perDay > 0 ? onHand / use.perDay : null
  const runsOut = daysLeft === null ? null : addDays(todaySG(), Math.floor(daysLeft))

  let status = 'ok'
  if (onHand <= 0) status = 'out'
  else if (supply.low_reported_at || (daysLeft !== null && daysLeft <= supply.low_days)) status = 'low'
  else if (daysLeft === null) status = 'unknown'

  return { ...supply, use, daysLeft, runsOut, status, buy: suggestBuy(supply, use.perDay) }
}

// What to buy to last a month: whole packs when the pack size is known.
export function suggestBuy(supply, perDay, days = 30) {
  if (!(perDay > 0)) return supply.pack_size ? { packs: 1, units: Number(supply.pack_size) } : null
  const need = Math.max(0, days * perDay - Number(supply.on_hand))
  if (need <= 0) return null
  if (supply.pack_size) {
    const packs = Math.ceil(need / supply.pack_size)
    return { packs, units: packs * supply.pack_size }
  }
  return { packs: null, units: Math.ceil(need) }
}

export const needsAttention = (s) => s.status === 'low' || s.status === 'out'

// "Buy 2 × box of 30 (60 tablets)"
export function buyText(s, lang = 'en') {
  if (!s.buy) return ''
  const units = `${num(s.buy.units)} ${unitWord(s.unit, s.buy.units, lang)}`
  if (s.buy.packs && s.pack_label) return `${s.buy.packs} × ${s.pack_label} (${units})`
  return units
}

// A shopping list to paste into WhatsApp.
export function shoppingList(supplies, name, lang = 'en') {
  const items = supplies.filter(needsAttention)
  const head = lang === 'id' ? `Belanja untuk ${name}:` : `Shopping for ${name}:`
  const lines = items.map((s) => {
    const label = lang === 'id' ? s.name_id || s.name : s.name
    const qty = buyText(s, lang)
    const rx = s.kind === 'medicine' || s.kind === 'inhaler' ? (lang === 'id' ? ' (resep dokter/apotek)' : ' (prescription refill)') : ''
    return `• ${label}${qty ? ` – ${qty}` : ''}${rx}`
  })
  return [head, ...lines].join('\n')
}

// Log usage, a count, a restock or "running low". The database applies it to the stock.
export async function logSupply(patientId, supplyId, reason, { change = 0, countTo = null, note = null } = {}) {
  const row = { patient_id: patientId, supply_id: supplyId, reason, change, note }
  if (reason === 'count') row.count_to = countTo
  const { error } = await supabase.from('supply_events').insert(row)
  if (error) throw error
}
