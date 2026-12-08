import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { doseState, loadDay } from './doses'
import { addDays, todaySG } from './time'
import { loadSupplies, needsAttention } from './supplies'

// Action points: the things the family should act on now, behind the "!" at the top right.
//   - doses past due and not ticked, or marked not taken, today
//   - supplies that are low or out
//   - visits today or tomorrow
// All worked out by plain code from the database; no AI.

export async function loadActions(pid) {
  const today = todaySG()
  const [day, sup, visits] = await Promise.all([
    loadDay(pid, today).catch(() => ({ items: [], logs: {} })),
    loadSupplies(pid).catch(() => ({ supplies: [] })),
    supabase
      .from('appointments')
      .select('id, kind_en, visit_date, visit_time, place')
      .eq('patient_id', pid)
      .eq('status', 'confirmed')
      .gte('visit_date', today)
      .lte('visit_date', addDays(today, 1))
      .order('visit_date')
      .order('visit_time'),
  ])

  const doses = day.items
    .map((item) => ({ item, log: day.logs[item.id], state: doseState(day.logs[item.id], item.slot) }))
    .filter((r) => r.state === 'late' || r.state === 'missed')

  return {
    doses,
    supplies: sup.supplies.filter(needsAttention),
    visits: visits.error ? [] : visits.data, // the appointments table may not exist yet
  }
}

export const actionCount = (a) => (a ? a.doses.length + a.supplies.length + a.visits.length : 0)

// Kept fresh: on load, when a dose is ticked or a supply is counted, and every minute
// (a dose turns "late" just by time passing).
export function useActions(pid) {
  const [actions, setActions] = useState(null)

  const refresh = useCallback(async () => {
    if (!pid) return
    try {
      setActions(await loadActions(pid))
    } catch {
      // keep the last good list; the page shows what it has
    }
  }, [pid])

  useEffect(() => {
    refresh()
    if (!pid) return
    const channel = supabase
      .channel(`actions-${pid}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dose_logs', filter: `patient_id=eq.${pid}` }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'supplies', filter: `patient_id=eq.${pid}` }, refresh)
      .subscribe()
    const timer = setInterval(refresh, 60_000)
    return () => {
      supabase.removeChannel(channel)
      clearInterval(timer)
    }
  }, [pid, refresh])

  return actions
}
