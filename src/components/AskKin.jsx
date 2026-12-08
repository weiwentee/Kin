import { useState } from 'react'
import { doseState } from '../lib/doses'
import { clock, shortDate } from '../lib/time'
import { hhmm } from '../lib/slots'
import Icon from './Icon'

// "Did she take it?": answered by plain code from the dose log, never by AI,
// so the answer is always exactly what was ticked.

const PERIODS = {
  morning: { label: 'morning', from: 0, to: 12 },
  afternoon: { label: 'afternoon', from: 12, to: 17 },
  night: { label: 'evening and night', from: 17, to: 24 },
}

const QUESTIONS = [
  { id: 'morning', text: 'Did she take her morning pills?' },
  { id: 'afternoon', text: 'Afternoon pills?' },
  { id: 'night', text: 'Night pills?' },
  { id: 'week', text: 'Missed anything this week?' },
]

// Which question fits the time of day in Singapore
function defaultQuestion() {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Singapore', hour: '2-digit', hourCycle: 'h23' }).format(new Date()))
  if (hour >= 19) return 'night'
  if (hour >= 14) return 'afternoon'
  return 'morning'
}

export default function AskKin({ day, week, roles }) {
  const [asked, setAsked] = useState(defaultQuestion)
  const answer = asked === 'week' ? weekAnswer(week) : periodAnswer(day, PERIODS[asked], roles)

  return (
    <section className="section ask">
      <div className="section-head">
        <h2>Did she take it?</h2>
        <span className="eyebrow" style={{ margin: 0 }}>Ask Kin</span>
      </div>
      <div className="ask-chips" role="group" aria-label="Questions">
        {QUESTIONS.map((q) => (
          <button key={q.id} className="chip" aria-pressed={asked === q.id} onClick={() => setAsked(q.id)}>
            {q.text}
          </button>
        ))}
      </div>
      <div className={`card ask-answer ask-${answer.tone}`} aria-live="polite">
        <strong>{answer.headline}</strong>
        {answer.details.length > 0 && (
          <ul>
            {answer.details.map((d) => <li key={d}>{d}</li>)}
          </ul>
        )}
        <span className="ask-source">
          <Icon name="clipboard" size={14} /> Straight from the dose log, no AI
        </span>
      </div>
    </section>
  )
}

function periodAnswer(day, period, roles) {
  const rows = day.items
    .filter((i) => {
      const h = Number(i.time_of_day.slice(0, 2))
      return h >= period.from && h < period.to
    })
    .map((item) => ({ item, log: day.logs[item.id], state: doseState(day.logs[item.id], item.slot) }))

  if (!rows.length) return { tone: 'neutral', headline: `There are no ${period.label} medicines on today’s list.`, details: [] }

  const by = (log) => (roles[log.logged_by] === 'helper' ? 'helper' : 'family')
  const med = (r) => `${r.item.medicines.name} ${r.item.medicines.strength ?? ''}`.trim()
  const details = rows.map((r) => {
    if (r.state === 'taken') return `✓ ${med(r)}: taken at ${clock(r.log.logged_at)} (ticked by ${by(r.log)})`
    if (r.state === 'missed') return `✗ ${med(r)}: marked not taken by ${by(r.log)}`
    if (r.state === 'late') return `⚠ ${med(r)}: due ${hhmm(r.item.time_of_day)}, not ticked yet`
    return `… ${med(r)}: due ${hhmm(r.item.time_of_day)}`
  })

  const n = (s) => rows.filter((r) => r.state === s).length
  const total = rows.length
  let tone, headline
  if (n('taken') === total) {
    tone = 'ok'
    headline = `Yes. All ${total} ${period.label} medicine${total > 1 ? 's were' : ' was'} ticked as taken.`
  } else if (n('missed')) {
    tone = 'bad'
    headline = `No. ${n('missed')} of ${total} ${n('missed') > 1 ? 'were' : 'was'} marked as not taken.`
  } else if (n('late')) {
    tone = 'warn'
    headline = `Not confirmed yet. ${n('late')} of ${total} ${n('late') > 1 ? 'are' : 'is'} past due and not ticked.`
  } else {
    tone = 'neutral'
    const next = rows.find((r) => r.state === 'due')
    headline = `Not yet. ${n('taken')} of ${total} taken so far; the next is due at ${hhmm(next.item.time_of_day)}.`
  }
  return { tone, headline, details }
}

function weekAnswer(logs) {
  const missed = logs.filter((l) => l.status === 'missed')
  const taken = logs.filter((l) => l.status === 'taken').length
  if (!logs.length) return { tone: 'neutral', headline: 'No doses were logged in the past 6 days.', details: [] }
  if (!missed.length) {
    return { tone: 'ok', headline: `No missed doses in the past 6 days (${taken} taken).`, details: [] }
  }
  return {
    tone: 'bad',
    headline: `${missed.length} dose${missed.length > 1 ? 's were' : ' was'} marked as not taken in the past 6 days.`,
    details: missed.map(
      (l) =>
        `${shortDate(l.scheduled_for)} ${hhmm(l.schedule_items.time_of_day)}: ${l.schedule_items.medicines.name} ${l.schedule_items.medicines.strength ?? ''}`.trim(),
    ),
  }
}
