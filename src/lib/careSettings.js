// The family's settings for one senior: how long Kin keeps data, and the helper's rest days.
// Reads with select('*') so the app still works before migration 007 adds the columns.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { isoDay } from './time'

const DEFAULTS = { retention_days: 7, helper_rest_days: [] }

export function useCareSettings(patientId) {
  const [settings, setSettings] = useState(DEFAULTS)

  const reload = useCallback(async () => {
    if (!patientId) return
    const { data } = await supabase.from('patients').select('*').eq('id', patientId).maybeSingle()
    if (data) {
      setSettings({
        retention_days: data.retention_days ?? 7,
        helper_rest_days: data.helper_rest_days ?? [],
      })
    }
  }, [patientId])

  useEffect(() => {
    reload()
  }, [reload])

  return [settings, reload]
}

// Is this date (YYYY-MM-DD) one of the helper's rest days?
export const isRestDay = (settings, date) => settings.helper_rest_days.includes(isoDay(date))
