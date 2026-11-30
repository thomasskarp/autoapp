import { NextRequest, NextResponse } from 'next/server'
import { registerVehicleToAgency } from '@/lib/services/agency-vehicles'
import { requireAuthenticatedUser } from '@/lib/services/auth-guard'

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    const body = await req.json()
    const { vehicleId } = body

    if (!vehicleId) {
      return NextResponse.json({ error: 'vehicleId es requerido' }, { status: 400 })
    }

    const { context, adminClient } = auth
    const strId = String(vehicleId).trim()

    // Intentar asignar columna relacional agency_id si existe en la base
    try {
      await Promise.all([
        adminClient.from('DB_STOCK').update({ agency_id: context.agencyId }).eq('ID', strId),
        adminClient.from('DB_STOCK_OKM').update({ agency_id: context.agencyId }).eq('ID', strId),
      ])
    } catch {
      // Columna aún no migrada en Supabase
    }

    if (!context.isOkmAccount && context.agencyId && context.agencyId !== 'anonymous') {
      await registerVehicleToAgency(adminClient, context.agencyId, strId)
    }

    return NextResponse.json({ success: true, vehicleId: strId })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
