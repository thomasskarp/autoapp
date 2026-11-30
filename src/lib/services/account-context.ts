import { SupabaseClient, User } from '@supabase/supabase-js'

export const OKM_AGENCY_ID = 'okm_motors'

// Legacy primary-agency email mapping kept exclusively as a server-side fallback
// for accounts created before `user_profiles` / `agency_id` metadata existed.
const DEFAULT_LEGACY_PRIMARY_EMAILS = [
  'okmmotorschaco@gmail.com',
  'tomas.skarp@gmail.com',
  'juanpablonu07@gmail.com',
  'tomas.skarp@homail.com',
]

export function getLegacyPrimaryEmails(): string[] {
  const envList = process.env.OKM_PRIMARY_EMAILS
  if (envList && envList.trim()) {
    return envList
      .split(',')
      .map(e => e.trim().toLowerCase())
      .filter(Boolean)
  }
  return DEFAULT_LEGACY_PRIMARY_EMAILS
}

export const OKM_PRIMARY_EMAILS = getLegacyPrimaryEmails()

export type AccountRole = 'admin' | 'vendedor' | 'owner' | 'superadmin'

export interface UserAccountContext {
  userId: string
  email: string
  name: string
  role: AccountRole
  agencyId: string
  agencyName?: string
  isOkmAccount: boolean
  isIndependentAdmin: boolean
  adminEmail?: string
  adminId?: string
}

function normalizeRole(rawRole?: string | null): AccountRole {
  const r = (rawRole || 'vendedor').toLowerCase().trim()
  if (r === 'superadmin') return 'superadmin'
  if (r === 'owner') return 'owner'
  if (r === 'admin' || r === 'administrador') return 'admin'
  return 'vendedor'
}

/**
 * Resuelve el contexto de cuenta, agencia y rol para un objeto User ya autenticado.
 * 1) Intenta leer desde `public.user_profiles` (+ `agencies`) si la migración SQL está aplicada.
 * 2) Si la tabla aún no existe o el usuario no tiene fila, usa `user_metadata` y el fallback legado.
 */
export async function getAccountContextForUser(
  supabase: SupabaseClient,
  user: User | null
): Promise<UserAccountContext> {
  if (!user || !user.email) {
    return {
      userId: 'anonymous',
      email: '',
      name: 'Invitado',
      role: 'vendedor',
      agencyId: 'anonymous',
      isOkmAccount: false,
      isIndependentAdmin: false,
    }
  }

  const email = user.email.toLowerCase().trim()
  const metadata = user.user_metadata || {}

  // 1. Intentar leer desde la tabla relacional user_profiles (Arquitectura Definitiva v1.0)
  try {
    const { data: profile, error: profileErr } = await supabase
      .from('user_profiles')
      .select('agency_id, full_name, role, agencies(id, name, slug)')
      .eq('id', user.id)
      .maybeSingle()

    if (!profileErr && profile?.agency_id) {
      const agencyObj = Array.isArray(profile.agencies)
        ? profile.agencies[0]
        : profile.agencies
      const agencySlug = agencyObj?.slug || ''
      const isOkm =
        profile.agency_id === OKM_AGENCY_ID ||
        agencySlug === 'okm-motors' ||
        agencySlug === 'sarmiento-automotores'

      return {
        userId: user.id,
        email,
        name: profile.full_name || metadata.name || metadata.full_name || email.split('@')[0],
        role: normalizeRole(profile.role),
        agencyId: String(profile.agency_id),
        agencyName: agencyObj?.name || metadata.agency_name,
        isOkmAccount: isOkm,
        isIndependentAdmin: !isOkm && ['admin', 'owner', 'superadmin'].includes(normalizeRole(profile.role)),
      }
    }
  } catch {
    // Tabla user_profiles aún no migrada en Supabase; usar fallback seguro
  }

  // 2. Fallback compatible con metadata y usuarios legados previos a la migración SQL
  const primaryEmails = getLegacyPrimaryEmails()
  const rawRole = normalizeRole(metadata.role)
  const adminEmail = metadata.admin_email?.toLowerCase()?.trim()
  const adminId = metadata.admin_id as string | undefined
  const metaAgencyId = metadata.agency_id as string | undefined

  const isOkmEmail = primaryEmails.includes(email)
  const isOkmSeller = Boolean(adminEmail && primaryEmails.includes(adminEmail))
  const isOkmAccount =
    metaAgencyId === OKM_AGENCY_ID ||
    isOkmEmail ||
    isOkmSeller

  if (isOkmAccount) {
    return {
      userId: user.id,
      email,
      name: metadata.name || metadata.full_name || email.split('@')[0],
      role: rawRole,
      agencyId: metaAgencyId || OKM_AGENCY_ID,
      agencyName: metadata.agency_name || 'OKM Motors',
      isOkmAccount: true,
      isIndependentAdmin: false,
      adminEmail: isOkmSeller ? (adminEmail || primaryEmails[0]) : undefined,
      adminId,
    }
  }

  // Usuario de agencia independiente: vendedor creado por admin
  if (adminId || adminEmail || (metaAgencyId && rawRole === 'vendedor')) {
    return {
      userId: user.id,
      email,
      name: metadata.name || metadata.full_name || email.split('@')[0],
      role: 'vendedor',
      agencyId: metaAgencyId || adminId || adminEmail || user.id,
      agencyName: metadata.agency_name,
      isOkmAccount: false,
      isIndependentAdmin: false,
      adminEmail,
      adminId,
    }
  }

  // Administrador independiente (titular de nueva agencia)
  return {
    userId: user.id,
    email,
    name: metadata.name || metadata.full_name || email.split('@')[0],
    role: rawRole === 'vendedor' ? 'admin' : rawRole,
    agencyId: metaAgencyId || user.id,
    agencyName: metadata.agency_name,
    isOkmAccount: false,
    isIndependentAdmin: true,
  }
}

/**
 * Determina el contexto de cuenta, agencia y jerarquía del usuario actual desde la sesión Supabase.
 */
export async function getAccountContext(supabase: SupabaseClient): Promise<UserAccountContext> {
  const { data: { user } } = await supabase.auth.getUser()
  return getAccountContextForUser(supabase, user)
}
