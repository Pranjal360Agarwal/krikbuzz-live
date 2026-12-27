'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { ApiClientError, api, getStoredToken, setAuthToken } from './api'
import type { User } from './types'

type AuthContextValue = {
  user: User | null
  status: 'loading' | 'ready'
  login: (email: string, password: string) => Promise<User>
  signup: (input: { email: string; name: string; password: string }) => Promise<User>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready'>('loading')

  useEffect(() => {
    let cancelled = false
    const token = getStoredToken()
    if (!token) {
      setStatus('ready')
      return
    }
    setAuthToken(token)

    const restore = async (attempt = 0): Promise<void> => {
      try {
        const { user: me } = await api.me()
        if (!cancelled) setUser(me)
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 401) {
          // expired or revoked session — forget the token
          setAuthToken(null)
          if (!cancelled) setUser(null)
        } else if (attempt < 1) {
          // transient network hiccup: keep the stored token and try once more
          await new Promise((resolve) => setTimeout(resolve, 1200))
          if (!cancelled) await restore(attempt + 1)
        }
      } finally {
        if (!cancelled) setStatus('ready')
      }
    }
    void restore()

    return () => {
      cancelled = true
    }
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    const result = await api.login({ email, password })
    setAuthToken(result.token)
    setUser(result.user)
    return result.user
  }, [])

  const signup = useCallback(async (input: { email: string; name: string; password: string }) => {
    const result = await api.signup(input)
    setAuthToken(result.token)
    setUser(result.user)
    return result.user
  }, [])

  const logout = useCallback(async () => {
    try {
      await api.logout()
    } catch {
      // the local session is cleared even if the network call fails
    }
    setAuthToken(null)
    setUser(null)
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({ user, status, login, signup, logout }),
    [user, status, login, signup, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>.')
  return context
}
