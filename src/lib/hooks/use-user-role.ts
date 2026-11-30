'use client'

import { useState, useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { User } from '@supabase/supabase-js'

export type UserRole = 'admin' | 'vendedor'

interface UseUserRoleReturn {
  role: UserRole
  isAdmin: boolean
  isVendedor: boolean
  loading: boolean
  user: User | null
  email: string
  agencyId: string | null
}

let cachedRole: UserRole | null = null
let cachedUser: User | null = null
let cachedAgencyId: string | null = null

export function useUserRole(): UseUserRoleReturn {
  const [role, setRole] = useState<UserRole>(cachedRole || 'vendedor')
  const [user, setUser] = useState<User | null>(cachedUser)
  const [agencyId, setAgencyId] = useState<string | null>(cachedAgencyId)
  const [loading, setLoading] = useState<boolean>(!cachedRole)

  useEffect(() => {
    let isMounted = true

    async function checkRole() {
      try {
        const supabase = createClient()
        const { data: { user: currentUser } } = await supabase.auth.getUser()

        if (!isMounted) return

        if (!currentUser) {
          cachedRole = null
          cachedUser = null
          cachedAgencyId = null
          setRole('vendedor')
          setUser(null)
          setAgencyId(null)
          return
        }

        setUser(currentUser)
        cachedUser = currentUser

        // Obtener rol autoritativo desde el servidor (/api/auth/me)
        try {
          const res = await fetch('/api/auth/me', { cache: 'no-store' })
          if (res.ok) {
            const data = await res.json()
            if (isMounted && data?.user) {
              const resolvedRole: UserRole = data.user.isAdmin ? 'admin' : 'vendedor'
              cachedRole = resolvedRole
              cachedAgencyId = data.user.agencyId || null
              setRole(resolvedRole)
              setAgencyId(cachedAgencyId)
              return
            }
          }
        } catch {}

        // Fallback seguro a user_metadata.role
        const rawRole = currentUser.user_metadata?.role?.toLowerCase()
        const isAdmin =
          rawRole === 'admin' ||
          rawRole === 'administrador' ||
          rawRole === 'owner' ||
          rawRole === 'superadmin'

        const resolvedRole: UserRole = isAdmin ? 'admin' : 'vendedor'
        if (isMounted) {
          setRole(resolvedRole)
          cachedRole = resolvedRole
        }
      } catch (e) {
        console.warn('[useUserRole] Error resolviendo rol:', e)
        if (isMounted) setRole('vendedor')
      } finally {
        if (isMounted) setLoading(false)
      }
    }

    if (!cachedRole) {
      checkRole()
    }

    return () => {
      isMounted = false
    }
  }, [])

  return {
    role,
    isAdmin: role === 'admin',
    isVendedor: role === 'vendedor',
    loading,
    user,
    email: user?.email || '',
    agencyId,
  }
}
