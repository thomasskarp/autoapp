import { NextResponse } from 'next/server'
import { SupabaseClient, User } from '@supabase/supabase-js'
import { createClient, createAdminClient } from '@/lib/supabase/server'
import { getAccountContextForUser, UserAccountContext } from '@/lib/services/account-context'
import { getAgencyVehicleIds, getAllIndependentVehicleIds } from '@/lib/services/agency-vehicles'
import { Vehicle } from '@/lib/supabase/types'

export function getErrorMessage(err: unknown, fallback = 'Error inesperado'): string {
  if (err instanceof Error && err.message) return err.message
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const msg = (err as { message?: unknown }).message
    if (typeof msg === 'string' && msg) return msg
  }
  return fallback
}

export function isAdminRole(role?: string | null): boolean {
  const norm = (role || '').toLowerCase().trim()
  return norm === 'admin' || norm === 'administrador' || norm === 'owner' || norm === 'superadmin'
}

export type AuthGuardSuccess = {
  authenticated: true
  user: User
  context: UserAccountContext
  userClient: SupabaseClient
  adminClient: SupabaseClient
}

export type AuthGuardFailure = {
  authenticated: false
  errorResponse: NextResponse
}

/**
 * Verifica que el request tenga una sesión Supabase válida (por cookie HTTP o header Bearer).
 * Resuelve además el contexto de agencia y rol del usuario autenticado.
 */
export async function requireAuthenticatedUser(
  req?: Request
): Promise<AuthGuardSuccess | AuthGuardFailure> {
  try {
    const userClient = await createClient()
    const adminClient = createAdminClient()

    let { data: { user } } = await userClient.auth.getUser()

    if (!user && req) {
      const authHeader = req.headers.get('authorization')
      if (authHeader?.startsWith('Bearer ')) {
        const token = authHeader.slice(7).trim()
        if (token) {
          const { data: tokenData } = await adminClient.auth.getUser(token)
          user = tokenData?.user || null
        }
      }
    }

    if (!user) {
      return {
        authenticated: false,
        errorResponse: NextResponse.json(
          { success: false, error: 'No autenticado. Iniciá sesión para continuar.' },
          { status: 401 }
        ),
      }
    }

    const context = await getAccountContextForUser(userClient, user)
    return {
      authenticated: true,
      user,
      context,
      userClient,
      adminClient,
    }
  } catch (err: unknown) {
    console.error('[AuthGuard] Error verificando sesión:', err)
    return {
      authenticated: false,
      errorResponse: NextResponse.json(
        { success: false, error: 'Error al verificar autenticación' },
        { status: 401 }
      ),
    }
  }
}

/**
 * Verifica que el usuario autenticado tenga permisos de Administrador / Titular de Agencia.
 */
export async function requireAdminUser(
  req?: Request
): Promise<AuthGuardSuccess | AuthGuardFailure> {
  const auth = await requireAuthenticatedUser(req)
  if (!auth.authenticated) {
    return auth
  }

  if (!isAdminRole(auth.context.role)) {
    return {
      authenticated: false,
      errorResponse: NextResponse.json(
        { success: false, error: 'Acceso no autorizado. Se requiere rol de Administrador.' },
        { status: 403 }
      ),
    }
  }

  return auth
}

/**
 * Verifica que el vehículo pertenezca a la agencia del usuario autenticado.
 * Soporta tanto la columna relacional `agency_id` como el índice legado en `APP_ENVIOS`.
 */
export async function assertVehicleOwnership(
  adminClient: SupabaseClient,
  context: UserAccountContext,
  vehicleId: string
): Promise<{
  found: boolean
  authorized: boolean
  vehicle: Vehicle | null
  isOkmTable: boolean
}> {
  const strId = String(vehicleId).trim()
  const [stockRes, okmRes] = await Promise.all([
    adminClient.from('DB_STOCK').select('*').eq('ID', strId).maybeSingle(),
    adminClient.from('DB_STOCK_OKM').select('*').eq('ID', strId).maybeSingle(),
  ])

  const vehicle = (stockRes.data || okmRes.data || null) as Vehicle | null
  const isOkmTable = !stockRes.data && Boolean(okmRes.data)

  if (!vehicle) {
    return { found: false, authorized: false, vehicle: null, isOkmTable: false }
  }

  if (vehicle.agency_id) {
    return {
      found: true,
      authorized: String(vehicle.agency_id) === String(context.agencyId),
      vehicle,
      isOkmTable,
    }
  }

  if (context.isOkmAccount) {
    const foreignIds = await getAllIndependentVehicleIds(adminClient)
    return {
      found: true,
      authorized: !foreignIds.includes(strId),
      vehicle,
      isOkmTable,
    }
  }

  const agencyIds = await getAgencyVehicleIds(adminClient, context.agencyId)
  return {
    found: true,
    authorized: agencyIds.includes(strId),
    vehicle,
    isOkmTable,
  }
}
