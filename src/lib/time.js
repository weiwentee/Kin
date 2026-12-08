// Date helpers. Kin always works in Singapore time, whatever the phone is set to.

const TZ = 'Asia/Singapore'

// "2026-12-08" for today in Singapore
export function todaySG() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date())
}

// "YYYY-MM-DD" moved by n days (n can be negative)
export function addDays(date, n) {
  const d = new Date(`${date}T12:00:00+08:00`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function nextDay(date) {
  return addDays(date, 1)
}

// Monday = 1 ... Sunday = 7, matching schedule_items.days_of_week
export function isoDay(date) {
  const day = new Date(`${date}T12:00:00+08:00`).getUTCDay()
  return ((day + 6) % 7) + 1
}

// The exact moment a dose is due: date + "08:00:00" in Singapore time
export function slotTime(date, timeOfDay) {
  return new Date(`${date}T${timeOfDay.slice(0, 8)}+08:00`).toISOString()
}

// Start and end of a day, for database queries
export function dayRange(date) {
  return {
    from: `${date}T00:00:00+08:00`,
    to: `${nextDay(date)}T00:00:00+08:00`,
  }
}

// "08:06" from a timestamp, in Singapore time
export function clock(timestamp) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestamp))
}

// "Mon 7 Dec" from a timestamp, in Singapore time
export function shortDate(timestamp) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(timestamp))
}

// "Tuesday, 8 December" from "YYYY-MM-DD" (Singapore time)
export function longDate(date, locale = 'en-GB') {
  return new Intl.DateTimeFormat(locale, { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(
    new Date(`${date}T12:00:00+08:00`),
  )
}

// Whole days from `from` to `to` (both "YYYY-MM-DD"): 0 = same day, 1 = tomorrow
export function daysBetween(from, to) {
  return Math.round((new Date(`${to}T12:00:00Z`) - new Date(`${from}T12:00:00Z`)) / 86_400_000)
}
