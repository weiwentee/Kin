import { daysBetween } from '../lib/time'

// Small pieces shared by Home, the Visits calendar and the helper's visit list.

const TZ = 'Asia/Singapore'
const asDate = (d) => new Date(`${d}T12:00:00+08:00`)

// The little calendar tile: "THU / 10"
export function DateTile({ date, lang = 'en', tone = '' }) {
  const locale = lang === 'id' ? 'id-ID' : 'en-GB'
  const dow = new Intl.DateTimeFormat(locale, { timeZone: TZ, weekday: 'short' }).format(asDate(date))
  const day = new Intl.DateTimeFormat(locale, { timeZone: TZ, day: 'numeric' }).format(asDate(date))
  return (
    <span className={`date-tile ${tone}`} aria-hidden="true">
      <span className="date-tile-dow">{dow.replace('.', '')}</span>
      <span className="date-tile-day">{day}</span>
    </span>
  )
}

// "Today", "Tomorrow", "Thu 10 Dec" (or the Indonesian words)
// eslint-disable-next-line react-refresh/only-export-components
export function whenLabel(date, today, lang = 'en') {
  const n = daysBetween(today, date)
  if (n === 0) return lang === 'id' ? 'Hari ini' : 'Today'
  if (n === 1) return lang === 'id' ? 'Besok' : 'Tomorrow'
  return new Intl.DateTimeFormat(lang === 'id' ? 'id-ID' : 'en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(asDate(date))
}

// "in 2 days", "in 3 weeks"
// eslint-disable-next-line react-refresh/only-export-components
export function countdown(date, today, lang = 'en') {
  const n = daysBetween(today, date)
  if (n <= 1) return whenLabel(date, today, lang)
  if (lang === 'id') return n < 14 ? `${n} hari lagi` : `${Math.round(n / 7)} minggu lagi`
  return n < 14 ? `in ${n} days` : `in ${Math.round(n / 7)} weeks`
}

// eslint-disable-next-line react-refresh/only-export-components
export function placeLabel(place, lang = 'en') {
  if (lang === 'id') return place === 'home' ? 'Kunjungan ke rumah' : place === 'clinic' ? 'Di klinik' : 'Tempat lain'
  return place === 'home' ? 'Home visit' : place === 'clinic' ? 'Clinic or hospital' : 'Somewhere else'
}
