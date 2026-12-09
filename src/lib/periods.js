// Parts of the day: how the helper thinks about doses ("give the morning pills").
// Each has its own colour and icon (styles: .p-morning etc. in index.css).
// The colours are deliberately not green, red or orange, which mean taken, missed and late.

export const PERIODS = [
  { id: 'morning', from: 0, to: 11, idn: 'Pagi', en: 'Morning', icon: 'sunrise' },
  { id: 'midday', from: 11, to: 15, idn: 'Siang', en: 'Midday', icon: 'sun' },
  { id: 'afternoon', from: 15, to: 18, idn: 'Sore', en: 'Afternoon', icon: 'sunset' },
  { id: 'night', from: 18, to: 24, idn: 'Malam', en: 'Night', icon: 'moon' },
]

// "08:30:00" or "08:30" -> the morning period
export function periodOf(time) {
  const h = Number(String(time).slice(0, 2))
  return PERIODS.find((p) => h >= p.from && h < p.to) ?? PERIODS[0]
}

// The part of the day it is right now in Singapore
export function currentPeriod(now = new Date()) {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Singapore' }).format(now))
  return PERIODS.find((p) => h >= p.from && h < p.to) ?? PERIODS[0]
}

// Split a list into parts of the day, in order, leaving out empty ones.
// getTime(x) returns "HH:MM" for each entry.
export function groupByPeriod(list, getTime) {
  return PERIODS.map((p) => ({ ...p, entries: list.filter((x) => periodOf(getTime(x)).id === p.id) })).filter((g) => g.entries.length)
}
