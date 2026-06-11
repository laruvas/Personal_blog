// Auth state container. Persists to localStorage so refreshes keep the session.
// API:
//   const { user, token, login, register, logout, isAuthenticated } = useAuth()
//
// Side effects:
// - Mirrors the current token into the http module so every API call sends a Bearer header.
// - Listens for `slottr:auth-expired` (dispatched by apiFetch on 401) and force-logs out.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { login as apiLogin, register as apiRegister, updateUser as apiUpdateUser, getUser as fetchMe } from '../data/authApi'
import { setAuthToken, AUTH_EXPIRED_EVENT } from '../data/http'
import { useToast } from '../components/Toast'
import { useT } from './SettingsContext'
import type { AuthResponse, LoginPayload, RegisterPayload, User } from '../types'

const STORAGE_KEY = 'slottr.auth'

interface AuthState {
  user: User
  token: string
}

function readStored(): AuthState | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as AuthState
    if (parsed && parsed.token && parsed.user?.id) return parsed
    return null
  } catch {
    return null
  }
}

interface AuthContextValue {
  user: User | null
  token: string | null
  isAuthenticated: boolean
  login: (payload: LoginPayload) => Promise<void>
  register: (payload: RegisterPayload) => Promise<void>
  logout: () => void
  /** PATCH the current user; updates AuthContext state on success. */
  updateProfile: (patch: Partial<Omit<User, 'id'>>) => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const toast = useToast()
  const t = useT()
  const [state, setState] = useState<AuthState | null>(() => {
    const stored = readStored()
    // Prime the http module BEFORE first render so initial fetches have the token.
    setAuthToken(stored?.token ?? null)
    return stored
  })

  // Mirror state -> localStorage + http module.
  useEffect(() => {
    if (state) localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    else localStorage.removeItem(STORAGE_KEY)
    setAuthToken(state?.token ?? null)
  }, [state])

  // Global 401 handler — apiFetch dispatches this when the server rejects our token.
  useEffect(() => {
    const onExpired = (e: Event) => {
      const hadToken = (e as CustomEvent<{ hadToken?: boolean }>).detail?.hadToken
      setState(null)
      // Only toast if we lost an active session — silent if user never had one.
      if (hadToken) toast.error(t('auth.sessionExpired'))
    }
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired)
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired)
  }, [toast, t])

  /**
   * After /login or /register, json-server-auth returns a User without our custom
   * fields (role, phone, workingHours, ...). Re-fetch the full record so the UI
   * has everything — especially `role` which gates the entire sidebar.
   */
  const hydrateAndSet = async (resp: AuthResponse) => {
    setAuthToken(resp.accessToken)
    let fullUser = resp.user
    try {
      fullUser = await fetchMe(resp.user.id)
    } catch {
      // Fallback to partial; server guards still enforce role correctly.
    }
    setState({ user: fullUser, token: resp.accessToken })
  }

  const login = useCallback(async (payload: LoginPayload) => {
    await hydrateAndSet(await apiLogin(payload))
  }, [])

  const register = useCallback(async (payload: RegisterPayload) => {
    await hydrateAndSet(await apiRegister(payload))
  }, [])

  const logout = useCallback(() => {
    setState(null)
  }, [])

  const updateProfile = useCallback(async (patch: Partial<Omit<User, 'id'>>) => {
    if (!state) throw new Error('Not authenticated')
    const updated = await apiUpdateUser(state.user.id, patch)
    setState({ user: updated, token: state.token })
  }, [state])

  const value = useMemo<AuthContextValue>(() => ({
    user: state?.user ?? null,
    token: state?.token ?? null,
    isAuthenticated: !!state,
    login,
    register,
    logout,
    updateProfile,
  }), [state, login, register, logout, updateProfile])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
