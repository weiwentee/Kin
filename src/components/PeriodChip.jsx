import Icon from './Icon'
import { useLang } from '../lib/lang'

// A small coloured pill for a part of the day: [sunrise Pagi], or [moon 21:30] when given a time.
// lang="en" forces English (family screens); otherwise it follows the helper's language switch.
export default function PeriodChip({ period, time, lang: forced, size = 'md' }) {
  const { t } = useLang()
  const label = time ?? (forced === 'en' ? period.en : t(period.idn, period.en))
  return (
    <span className={`period-chip p-${period.id} chip-${size}`}>
      <Icon name={period.icon} size={size === 'sm' ? 14 : 16} stroke={2.2} />
      <span>{label}</span>
    </span>
  )
}
