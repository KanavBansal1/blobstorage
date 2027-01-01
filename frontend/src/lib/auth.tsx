import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { api, refreshSession, setAccessToken, setSignedOutHandler } from './api'
import type { User } from './api'

type AuthState = {
  user: User | null
  loading: boolean
  login: (email: string, password: string) => Promise<void>
  register: (name: string, email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  reloadUser: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

// Tabs tell each other when someone signs in or out, so every open tab follows along.
type AuthMessage = { type: 'signed-in'; userId: string } | { type: 'signed-out' }
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('blobbox-auth') : null
const announce = (msg: AuthMessage) => channel?.postMessage(msg)

type TokenResponse = { access_token: string; user: User }

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setSignedOutHandler(() => {
      setAccessToken(null)
      setUser(null)
    })
    refreshSession()
      .then(async (ok) => {
        if (ok) setUser(await api<User>('/api/auth/me'))
      })
      .finally(() => setLoading(false))

    if (!channel) return
    const onMessage = async ({ data }: MessageEvent<AuthMessage>) => {
      if (data.type === 'signed-out') {
        setAccessToken(null)
        setUser(null)
      } else if (await refreshSession()) {
        // The other tab's sign-in set the refresh cookie; use it to get our own token.
        setUser(await api<User>('/api/auth/me'))
      }
    }
    channel.addEventListener('message', onMessage)
    return () => channel.removeEventListener('message', onMessage)
  }, [])

  const signIn = (data: TokenResponse) => {
    setAccessToken(data.access_token)
    setUser(data.user)
    announce({ type: 'signed-in', userId: data.user.id })
  }

  const login = useCallback(async (email: string, password: string) => {
    signIn(await api<TokenResponse>('/api/auth/login', { method: 'POST', json: { email, password } }))
  }, [])

  const register = useCallback(async (name: string, email: string, password: string) => {
    signIn(
      await api<TokenResponse>('/api/auth/register', {
        method: 'POST',
        json: { name, email, password },
      }),
    )
  }, [])

  const logout = useCallback(async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {})
    setAccessToken(null)
    setUser(null)
    announce({ type: 'signed-out' })
  }, [])

  const reloadUser = useCallback(async () => {
    setUser(await api<User>('/api/auth/me'))
  }, [])

  const value = useMemo(
    () => ({ user, loading, login, register, logout, reloadUser }),
    [user, loading, login, register, logout, reloadUser],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth outside AuthProvider')
  return ctx
}
