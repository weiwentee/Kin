import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from './supabase'

const AuthContext = createContext(null)

// Keeps track of who is logged in, and which senior's care circle they belong to.
export function AuthProvider({ children }) {
  const [session, setSession] = useState(undefined) // undefined = still checking
  const [membership, setMembership] = useState({ userId: null, data: null })

  // 1. Who is logged in?
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: listener } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => listener.subscription.unsubscribe()
  }, [])

  // 2. Are they family or helper, and for which patient?
  const userId = session?.user?.id ?? null
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    supabase
      .from('care_members')
      .select('patient_id, role, language, patients(display_name)')
      .eq('user_id', userId)
      .limit(1)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) console.error('Could not load care circle:', error.message)
        setMembership({ userId, data: data ?? null })
      })
    return () => {
      cancelled = true
    }
  }, [userId])

  const loading = session === undefined || (userId !== null && membership.userId !== userId)
  const member = userId && membership.userId === userId ? membership.data : null

  const value = {
    loading,
    session,
    member, // { patient_id, role: 'family' | 'helper', language: 'en' | 'id', patients: { display_name } }
    signIn: (email, password) => supabase.auth.signInWithPassword({ email, password }),
    signOut: () => supabase.auth.signOut(),
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  return useContext(AuthContext)
}
