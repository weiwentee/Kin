import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'

// The family's inbox of helper notes, behind the bell at the top right.
// "Unread" = notes newer than the last time this phone opened the inbox.
// That time is kept in this browser only (a per-device convenience); the notes live in the database.

const key = (pid) => `kin-inbox-seen-${pid}`

export function lastSeen(pid) {
  try {
    return localStorage.getItem(key(pid))
  } catch {
    return null // storage blocked (private mode): everything counts as unread
  }
}

export function markSeen(pid) {
  try {
    localStorage.setItem(key(pid), new Date().toISOString())
  } catch {
    // storage blocked: the badge just won't clear on this phone
  }
}

// Number of unread notes, kept live: a new note from the helper bumps it straight away.
export function useUnreadNotes(pid) {
  const [count, setCount] = useState(0)

  const refresh = useCallback(async () => {
    if (!pid) return
    let query = supabase.from('notes').select('id', { count: 'exact', head: true }).eq('patient_id', pid)
    const seen = lastSeen(pid)
    if (seen) query = query.gt('created_at', seen)
    const { count: n, error } = await query
    if (!error) setCount(n ?? 0)
  }, [pid])

  useEffect(() => {
    refresh()
    if (!pid) return
    const channel = supabase
      .channel(`inbox-${pid}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notes', filter: `patient_id=eq.${pid}` }, refresh)
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [pid, refresh])

  return count
}
