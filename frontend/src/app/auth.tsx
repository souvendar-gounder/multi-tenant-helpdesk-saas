import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import type { AuthPayload, Role, User } from "@/types"
import { demoLogin as demoLoginApi, fetchMe, login as loginApi, logout as logoutApi } from "@/lib/api/endpoints"
import { setAuthToken, setUnauthorizedHandler } from "@/lib/api/client"

const TOKEN_KEY = "sla_token"

interface AuthContextValue {
  user: User | null
  token: string | null
  isBooting: boolean
  login: (email: string, password: string) => Promise<void>
  demoLogin: (role: "super_admin" | "company_admin" | "agent" | "customer") => Promise<void>
  logout: () => Promise<void>
  hasRole: (...roles: Role[]) => boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)

function readStoredToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

function storeToken(token: string | null): void {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token)
    else sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    // ignore storage failures
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient()
  const [token, setToken] = useState<string | null>(() => readStoredToken())
  const [user, setUser] = useState<User | null>(null)
  const [isBooting, setIsBooting] = useState<boolean>(true)

  const applySession = useCallback((payload: AuthPayload | null) => {
    const nextToken = payload?.token ?? null
    setToken(nextToken)
    setUser(payload?.user ?? null)
    setAuthToken(nextToken)
    storeToken(nextToken)
  }, [])

  const clearSession = useCallback(() => {
    setToken(null)
    setUser(null)
    setAuthToken(null)
    storeToken(null)
    queryClient.clear()
  }, [queryClient])

  useEffect(() => {
    setAuthToken(token)
    setUnauthorizedHandler(() => {
      clearSession()
    })
    return () => setUnauthorizedHandler(null)
  }, [token, clearSession])

  useEffect(() => {
    let active = true
    const boot = async () => {
      if (!token) {
        if (active) setIsBooting(false)
        return
      }
      try {
        const me = await fetchMe()
        if (active) setUser(me)
      } catch {
        if (active) clearSession()
      } finally {
        if (active) setIsBooting(false)
      }
    }
    void boot()
    return () => {
      active = false
    }
  }, [token, clearSession])

  const login = useCallback(async (email: string, password: string) => {
    const payload = await loginApi({ email, password })
    queryClient.clear()
    applySession(payload)
  }, [applySession, queryClient])

  const demoLogin = useCallback(async (role: "super_admin" | "company_admin" | "agent" | "customer") => {
    const payload = await demoLoginApi(role)
    queryClient.clear()
    applySession(payload)
  }, [applySession, queryClient])

  const logout = useCallback(async () => {
    try {
      if (token) await logoutApi()
    } catch {
      // local logout still proceeds
    } finally {
      clearSession()
    }
  }, [token, clearSession])

  const hasRole = useCallback((...roles: Role[]) => {
    if (!user) return false
    return roles.some((role) => user.roles.includes(role))
  }, [user])

  const value = useMemo<AuthContextValue>(() => ({
    user,
    token,
    isBooting,
    login,
    demoLogin,
    logout,
    hasRole,
  }), [user, token, isBooting, login, demoLogin, logout, hasRole])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error("useAuth must be used within AuthProvider")
  return ctx
}
