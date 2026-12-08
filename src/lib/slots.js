// Meal/time-of-day slots that the label reader returns (see api/extract-label.js),
// with the clock time we suggest for each and fixed wording in both languages.
// The AI never picks clock times: these are only starting suggestions, and the
// family checks or changes every time before saving.

export const SLOTS = {
  before_breakfast: { time: '07:30', en: 'before breakfast', id: 'sebelum sarapan' },
  morning: { time: '08:00', en: 'in the morning', id: 'pagi hari' },
  after_breakfast: { time: '08:30', en: 'after breakfast', id: 'setelah sarapan' },
  before_lunch: { time: '11:30', en: 'before lunch', id: 'sebelum makan siang' },
  after_lunch: { time: '13:00', en: 'after lunch', id: 'setelah makan siang' },
  afternoon: { time: '15:00', en: 'in the afternoon', id: 'siang hari' },
  before_dinner: { time: '18:30', en: 'before dinner', id: 'sebelum makan malam' },
  evening: { time: '19:00', en: 'in the evening', id: 'sore hari' },
  after_dinner: { time: '19:30', en: 'after dinner', id: 'setelah makan malam' },
  night: { time: '21:30', en: 'at night', id: 'malam hari' },
  bedtime: { time: '22:00', en: 'at bedtime', id: 'sebelum tidur' },
}

// Units a dose can be measured in, with the Indonesian word for the helper.
export const UNITS = {
  tablet: { en: 'tablet', id: 'tablet' },
  capsule: { en: 'capsule', id: 'kapsul' },
  ml: { en: 'ml', id: 'ml' },
  puff: { en: 'puff', id: 'semprotan' },
  drop: { en: 'drop', id: 'tetes' },
  sachet: { en: 'sachet', id: 'sachet' },
  application: { en: 'application', id: 'oles' },
  unit: { en: 'unit', id: 'unit' },
}

export function unitLabel(unit, lang = 'en') {
  return UNITS[unit]?.[lang] ?? unit
}

const DAY_NUMBERS = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7 }

// ["mon","wed"] -> [1,3]; null or empty -> every day
export function dayNumbers(days) {
  if (!Array.isArray(days) || days.length === 0) return [1, 2, 3, 4, 5, 6, 7]
  return days.map((d) => DAY_NUMBERS[d]).filter(Boolean)
}

const FORM_UNIT = {
  tablet: 'tablet',
  capsule: 'capsule',
  liquid: 'ml',
  inhaler: 'puff',
  eye_drops: 'drop',
  cream: 'application',
  injection: 'unit',
}

// "1 tablet" -> {amount: 1, unit: 'tablet'}; "½ tablet" -> 0.5; "15 ml" -> 15 ml.
// Returns amount null when the text has no number (the family fills it in).
export function parseDose(text, form) {
  const fallbackUnit = FORM_UNIT[form] ?? 'tablet'
  const s = String(text || '').toLowerCase().trim()
  if (!s) return { amount: null, unit: fallbackUnit }

  let amount = null
  const m = s.match(/(\d+(?:\.\d+)?)?\s*(½)?/)
  if (m && (m[1] || m[2])) amount = (m[1] ? parseFloat(m[1]) : 0) + (m[2] ? 0.5 : 0)
  if (amount === null && /\bhalf\b/.test(s)) amount = 0.5

  let unit = fallbackUnit
  if (/tab/.test(s)) unit = 'tablet'
  else if (/cap/.test(s)) unit = 'capsule'
  else if (/\bml\b|mls/.test(s)) unit = 'ml'
  else if (/puff/.test(s)) unit = 'puff'
  else if (/drop/.test(s)) unit = 'drop'
  else if (/sachet/.test(s)) unit = 'sachet'

  return { amount, unit }
}

// 0.5 -> "½", 1 -> "1", 1.5 -> "1½"
export function formatAmount(n) {
  const num = Number(n)
  const whole = Math.floor(num)
  if (num - whole === 0.5) return whole === 0 ? '½' : `${whole}½`
  return String(num)
}

// "08:00:00" or "08:00" -> "08:00"
export const hhmm = (t) => String(t).slice(0, 5)
