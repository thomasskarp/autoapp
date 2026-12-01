import { NextRequest, NextResponse } from 'next/server'
import { invalidateVehiclesCache } from '@/lib/services/vehicles-service'
import { registerVehicleToAgency } from '@/lib/services/agency-vehicles'
import { getErrorMessage, isAdminRole, requireAuthenticatedUser } from '@/lib/services/auth-guard'

const BASE_VEHICLE_FIELDS = new Set([
  'Patente',
  'Marca',
  'Modelo',
  'Version',
  'Año',
  'Km',
  'Precio_Venta',
  'Precio_entrega',
  'Estado',
  'Tipo_Combustible',
  'Transmision',
  'Tipo_Carroceria',
  'Estado_Vehiculo',
  'Tipo_Vehiculo',
  'Descripcion',
  'FOTO_PORTADA',
  'FOTOS_EXTRA',
])

function isMissingColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { code?: string; message?: string; details?: string }
  const msg = String(e.message || e.details || '')
  return (
    e.code === '42703' ||
    e.code === 'PGRST204' ||
    msg.includes('column') ||
    msg.includes('schema cache')
  )
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    const body = await req.json()
    const vehicleInput = body?.vehicle || body

    if (!vehicleInput || !String(vehicleInput.Marca || '').trim() || !String(vehicleInput.Modelo || '').trim()) {
      return NextResponse.json(
        { success: false, error: 'La marca y el modelo son campos obligatorios.' },
        { status: 400 }
      )
    }

    const isAdmin = isAdminRole(auth.context.role)
    const isOkm = String(vehicleInput.Tipo_Vehiculo || '').toLowerCase() === '0km'
    const targetTable = isOkm ? 'DB_STOCK_OKM' : 'DB_STOCK'
    const newId = crypto.randomUUID()

    const basePayload: Record<string, unknown> = {
      ID: newId,
      createdAt: new Date().toISOString(),
    }

    for (const [k, v] of Object.entries(vehicleInput as Record<string, unknown>)) {
      if (BASE_VEHICLE_FIELDS.has(k)) {
        basePayload[k] = v
      }
    }

    if (isAdmin && vehicleInput.Precio_Compra !== undefined) {
      basePayload.Precio_Compra = vehicleInput.Precio_Compra
    }
    if (isAdmin && vehicleInput.Precio_Info !== undefined) {
      basePayload.Precio_Info = vehicleInput.Precio_Info
    }

    const extendedPayload: Record<string, unknown> = {
      ...basePayload,
      agency_id: auth.context.agencyId,
    }

    let { data, error } = await auth.adminClient
      .from(targetTable)
      .insert(extendedPayload)
      .select()
      .single()

    if (error && isMissingColumnError(error)) {
      const retry = await auth.adminClient
        .from(targetTable)
        .insert(basePayload)
        .select()
        .single()
      data = retry.data
      error = retry.error
    }

    if (error) {
      console.error(`[API Create Vehicle] Error in ${targetTable}:`, error)
      return NextResponse.json({ success: false, error: error.message }, { status: 500 })
    }

    if (!auth.context.isOkmAccount && auth.context.agencyId && auth.context.agencyId !== 'anonymous') {
      await registerVehicleToAgency(auth.adminClient, auth.context.agencyId, newId).catch(() => {})
    }

    invalidateVehiclesCache()

    return NextResponse.json({
      success: true,
      vehicle: data,
      isOkmTable: isOkm,
    })
  } catch (err: unknown) {
    console.error('[API Create Vehicle] Error:', err)
    return NextResponse.json({ success: false, error: getErrorMessage(err) }, { status: 500 })
  }
}
