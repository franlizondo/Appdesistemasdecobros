import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, errorMessage, isNetworkError } from '../lib/supabase'
import type { Profile } from '../lib/types'
import { readJSON, writeJSON } from '../lib/storage'

interface AuthState {
  session: Session | null
  profile: Profile | null
  loading: boolean
  profileError: string | null
  isOwner: boolean
  signIn: (email: string, password: string) => Promise<string | null>
  signOut: () => Promise<void>
  reloadProfile: () => Promise<void>
}

const Ctx = createContext<AuthState | null>(null)
const PROFILE_KEY = 'bar.profile'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [profileError, setProfileError] = useState<string | null>(null)
  const profileId = useRef<string | null>(null)

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) {
      setProfile(null)
      return
    }
    const cached = readJSON<Profile | null>(PROFILE_KEY, null)
    if (cached && cached.id === s.user.id) {
      profileId.current = cached.id
      setProfile(cached)
    }
    const { data, error } = await supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle()
    if (error) {
      // Sin internet: seguimos con el perfil guardado
      if (!(isNetworkError(error) && cached?.id === s.user.id)) setProfileError(errorMessage(error))
      return
    }
    if (!data) {
      setProfileError('Tu usuario no tiene perfil. Pedile al dueño que ejecute el script SQL de nuevo.')
      setProfile(null)
      return
    }
    setProfileError(null)
    profileId.current = (data as Profile).id
    setProfile(data as Profile)
    writeJSON(PROFILE_KEY, data)
  }, [])

  useEffect(() => {
    let alive = true
    supabase.auth.getSession().then(async ({ data }) => {
      if (!alive) return
      setSession(data.session)
      await loadProfile(data.session)
      if (alive) setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'SIGNED_OUT') {
        profileId.current = null
        setProfile(null)
      } else if ((event === 'SIGNED_IN' || event === 'USER_UPDATED') && s && s.user.id !== profileId.current) {
        // Usuario nuevo en este dispositivo: esperar a saber su rol antes de mostrar pantallas
        setLoading(true)
        setTimeout(() => {
          void loadProfile(s).finally(() => setLoading(false))
        }, 0)
      }
    })
    return () => {
      alive = false
      sub.subscription.unsubscribe()
    }
  }, [loadProfile])

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    return error ? errorMessage(error) : null
  }, [])

  const signOut = useCallback(async () => {
    writeJSON(PROFILE_KEY, null)
    await supabase.auth.signOut()
    setProfile(null)
  }, [])

  const value = useMemo<AuthState>(
    () => ({
      session,
      profile,
      loading,
      profileError,
      isOwner: profile?.role === 'dueno' && profile.active,
      signIn,
      signOut,
      reloadProfile: () => loadProfile(session),
    }),
    [session, profile, loading, profileError, signIn, signOut, loadProfile],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth fuera de AuthProvider')
  return v
}
