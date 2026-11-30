import { NextRequest, NextResponse } from 'next/server'
import { removeVehicleFromCache, invalidateVehiclesCache } from '@/lib/services/vehicles-service'
import { unregisterVehicleFromAgency } from '@/lib/services/agency-vehicles'
import { assertVehicleOwnership, requireAdminUser } from '@/lib/services/auth-guard'

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdminUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    const body = await req.json()
    const { id } = body

    if (!id) {
      return NextResponse.json({ error: 'ID del vehículo es requerido' }, { status: 400 })
    }

    const strId = String(id).trim()
    const ownership = await assertVehicleOwnership(auth.adminClient, auth.context, strId)
    if (!ownership.found) {
      return NextResponse.json({ error: 'Vehículo no encontrado' }, { status: 404 })
    }
    if (!ownership.authorized) {
      return NextResponse.json(
        { error: 'No tenés permisos para eliminar vehículos de otra agencia' },
        { status: 403 }
      )
    }

    const results = await Promise.all([
      auth.adminClient.from('DB_STOCK').delete().eq('ID', strId),
      auth.adminClient.from('DB_STOCK_OKM').delete().eq('ID', strId),
      auth.adminClient.from('DB_FOTOS').delete().eq('ID_AUTO', strId),
      auth.adminClient.from('DB_FOTOS_OKM').delete().eq('ID_AUTO', strId),
    ])

    const err = results.find(r => r.error)?.error
    if (err) {
      console.error('[API Delete Vehicle] Error en Supabase:', err)
      return NextResponse.json({ error: err.message }, { status: 500 })
    }

    removeVehicleFromCache(strId)
    invalidateVehiclesCache()

    if (!auth.context.isOkmAccount && auth.context.agencyId) {
      await unregisterVehicleFromAgency(auth.adminClient, auth.context.agencyId, strId).catch(() => {})
    }

    return NextResponse.json({ success: true, id: strId })
  } catch (err: any) {
    console.error('[API Delete Vehicle] Error inesperado:', err)
    return NextResponse.json({ error: err.message || 'Error interno del servidor' }, { status: 500 })
  }
}
