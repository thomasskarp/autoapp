import { NextRequest, NextResponse } from 'next/server'
import {
  assertVehicleOwnership,
  requireAdminUser,
  requireAuthenticatedUser,
  isAdminRole,
} from '@/lib/services/auth-guard'

export const dynamic = 'force-dynamic'

const STORAGE_BUCKET = 'vehicle-images'

interface GastoItem {
  id: string
  concepto: string
  monto: number
  fecha?: string
}

/**
 * GET /api/stock/gastos?vehicleId=...
 * Obtiene los gastos internos de un vehículo.
 * - Admin: Retorna los gastos y montos reales.
 * - Vendedor: Retorna acceso restringido (oculta números confidenciales).
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    const { searchParams } = new URL(req.url)
    const vehicleId = searchParams.get('vehicleId')

    if (!vehicleId) {
      return NextResponse.json({ success: false, error: 'vehicleId requerido' }, { status: 400 })
    }

    if (!isAdminRole(auth.context.role)) {
      return NextResponse.json(
        {
          success: true,
          restricted: true,
          gastos: [],
          totalGastos: 0,
          message: 'Información interna reservada para Administración.'
        },
        { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' } }
      )
    }

    const ownership = await assertVehicleOwnership(auth.adminClient, auth.context, vehicleId)
    if (ownership.found && !ownership.authorized) {
      return NextResponse.json({ success: false, error: 'Sin acceso a este vehículo' }, { status: 403 })
    }

    const supabase = auth.adminClient
    const configId = `GASTOS_AUTO_${vehicleId}`
    const storagePath = `gastos/${vehicleId}.json`

    const { data: dbData } = await supabase
      .from('APP_ENVIOS')
      .select('Observaciones')
      .eq('ID', configId)
      .maybeSingle()

    if (dbData?.Observaciones) {
      try {
        const parsed = JSON.parse(dbData.Observaciones) as GastoItem[]
        if (Array.isArray(parsed)) {
          const totalGastos = parsed.reduce((sum, g) => sum + (Number(g.monto) || 0), 0)
          return NextResponse.json(
            { success: true, restricted: false, gastos: parsed, totalGastos },
            { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' } }
          )
        }
      } catch (e) {
        console.warn('[API Gastos] Error parseando Observaciones:', e)
      }
    }

    try {
      const { data: fileData } = await supabase.storage
        .from(STORAGE_BUCKET)
        .download(storagePath)

      if (fileData) {
        const text = await fileData.text()
        const parsed = JSON.parse(text) as GastoItem[]
        if (Array.isArray(parsed)) {
          const totalGastos = parsed.reduce((sum, g) => sum + (Number(g.monto) || 0), 0)
          return NextResponse.json(
            { success: true, restricted: false, gastos: parsed, totalGastos },
            { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' } }
          )
        }
      }
    } catch {}

    return NextResponse.json(
      { success: true, restricted: false, gastos: [], totalGastos: 0 },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' } }
    )
  } catch (err: any) {
    console.error('[API Gastos] GET Error:', err)
    return NextResponse.json({ success: false, error: err.message, gastos: [] }, { status: 500 })
  }
}

/**
 * POST /api/stock/gastos
 * Guarda los gastos del vehículo en Supabase (Solo Admin de la agencia propietaria)
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdminUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    const body = await req.json()
    const { vehicleId, gastos, precioCompra, isOkm } = body

    if (!vehicleId || !Array.isArray(gastos)) {
      return NextResponse.json({ success: false, error: 'vehicleId y array de gastos requeridos' }, { status: 400 })
    }

    const ownership = await assertVehicleOwnership(auth.adminClient, auth.context, String(vehicleId))
    if (ownership.found && !ownership.authorized) {
      return NextResponse.json({ success: false, error: 'Sin acceso a este vehículo' }, { status: 403 })
    }

    const supabase = auth.adminClient
    const configId = `GASTOS_AUTO_${vehicleId}`
    const storagePath = `gastos/${vehicleId}.json`
    const jsonString = JSON.stringify(gastos)

    const { error: upsertErr } = await supabase
      .from('APP_ENVIOS')
      .upsert({
        ID: configId,
        Patente: 'GASTOS',
        Vehiculo: vehicleId,
        Cliente_Nombre: auth.context.agencyId,
        Observaciones: jsonString
      })

    if (upsertErr) {
      console.error('[API Gastos] Error guardando en APP_ENVIOS:', upsertErr)
    }

    try {
      const blob = new Blob([jsonString], { type: 'application/json' })
      await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(storagePath, blob, { contentType: 'application/json', upsert: true })
    } catch (e) {
      console.warn('[API Gastos] Exception storage backup:', e)
    }

    if (precioCompra != null && !isNaN(Number(precioCompra))) {
      const tableName = isOkm !== undefined
        ? (isOkm ? 'DB_STOCK_OKM' : 'DB_STOCK')
        : (ownership.isOkmTable ? 'DB_STOCK_OKM' : 'DB_STOCK')
      await supabase.from(tableName).update({
        Precio_Compra: Number(precioCompra)
      }).eq('ID', String(vehicleId))
    }

    const totalGastos = gastos.reduce((sum, g) => sum + (Number(g.monto) || 0), 0)

    return NextResponse.json({
      success: true,
      vehicleId,
      totalGastos,
      count: gastos.length,
      syncedAt: new Date().toISOString()
    })
  } catch (err: any) {
    console.error('[API Gastos] POST Error:', err)
    return NextResponse.json({ success: false, error: err.message }, { status: 500 })
  }
}
