import { NextRequest, NextResponse } from 'next/server'
import { updateVehicleInCache } from '@/lib/services/vehicles-service'
import {
  assertVehicleOwnership,
  getErrorMessage,
  isAdminRole,
  requireAuthenticatedUser,
} from '@/lib/services/auth-guard'

const ALLOWED_VEHICLE_FIELDS = new Set([
  'Marca', 'marca', 'Modelo', 'modelo', 'Version', 'version',
  'Año', 'Anio', 'anio', 'Precio_Venta', 'Precio_entrega',
  'Km', 'km', 'kms', 'Estado', 'estado', 'Tipo_Combustible', 'combustible',
  'Transmision', 'transmision', 'Tipo_Carroceria', 'Estado_Vehiculo',
  'Tipo_Vehiculo', 'Descripcion', 'descripcion', 'FOTO_PORTADA', 'FOTOS_EXTRA',
  'photoLinks', 'Moneda', 'Patente', 'Color'
])

const ADMIN_ONLY_FIELDS = new Set(['Precio_Compra', 'Precio_Info'])

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    const body = await req.json()
    const { id, isOkm, fields } = body

    if (!id || !fields || typeof fields !== 'object') {
      return NextResponse.json(
        { error: 'ID del vehículo y campos a actualizar son requeridos' },
        { status: 400 }
      )
    }

    const isAdmin = isAdminRole(auth.context.role)
    const sanitizedFields: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(fields as Record<string, unknown>)) {
      if (ALLOWED_VEHICLE_FIELDS.has(key) || (isAdmin && ADMIN_ONLY_FIELDS.has(key))) {
        sanitizedFields[key] = val
      }
    }

    if (Object.keys(sanitizedFields).length === 0) {
      return NextResponse.json({ error: 'No se enviaron campos válidos para actualizar' }, { status: 400 })
    }

    const ownership = await assertVehicleOwnership(auth.adminClient, auth.context, String(id))
    if (!ownership.found) {
      return NextResponse.json({ error: 'Vehículo no encontrado' }, { status: 404 })
    }
    if (!ownership.authorized) {
      return NextResponse.json({ error: 'No tenés permisos para modificar vehículos de otra agencia' }, { status: 403 })
    }

    const targetTable = isOkm !== undefined
      ? (isOkm ? 'DB_STOCK_OKM' : 'DB_STOCK')
      : (ownership.isOkmTable ? 'DB_STOCK_OKM' : 'DB_STOCK')

    const { data, error } = await auth.adminClient
      .from(targetTable)
      .update(sanitizedFields)
      .eq('ID', String(id))
      .select()

    if (error) {
      console.error(`Error updating vehicle in ${targetTable}:`, error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    updateVehicleInCache(String(id), sanitizedFields)

    return NextResponse.json({
      success: true,
      updated: data?.[0] || sanitizedFields,
    })
  } catch (err: unknown) {
    console.error('Unhandled error in /api/vehicles/update:', err)
    return NextResponse.json({ error: getErrorMessage(err, 'Error interno del servidor') }, { status: 500 })
  }
}
