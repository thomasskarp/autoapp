import { NextRequest, NextResponse } from 'next/server'
import {
  assertVehicleOwnership,
  isAdminRole,
  requireAuthenticatedUser,
} from '@/lib/services/auth-guard'

export const dynamic = 'force-dynamic'

const STORAGE_BUCKET = 'vehicle-images'

/**
 * GET /api/stock/ventas?vehicleId=...
 * Obtiene el reporte de venta guardado en Supabase.
 * - Admin: Reporte completo con costos y ganancia neta.
 * - Vendedor: Oculta costo de compra, gastos internos y ganancia neta.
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

    const ownership = await assertVehicleOwnership(auth.adminClient, auth.context, vehicleId)
    if (ownership.found && !ownership.authorized) {
      return NextResponse.json({ success: false, error: 'Sin acceso a este vehículo' }, { status: 403 })
    }

    const isAdmin = isAdminRole(auth.context.role)
    const supabase = auth.adminClient
    const configId = `REPORTE_VENTA_${vehicleId}`
    const storagePath = `ventas/${vehicleId}.json`

    let reporte: any = null

    const { data: dbData } = await supabase
      .from('APP_ENVIOS')
      .select('Observaciones')
      .eq('ID', configId)
      .maybeSingle()

    if (dbData?.Observaciones) {
      try {
        reporte = JSON.parse(dbData.Observaciones)
      } catch (e) {
        console.warn('[API Ventas] Error parseando Observaciones:', e)
      }
    }

    if (!reporte) {
      try {
        const { data: fileData } = await supabase.storage
          .from(STORAGE_BUCKET)
          .download(storagePath)

        if (fileData) {
          const text = await fileData.text()
          reporte = JSON.parse(text)
        }
      } catch {}
    }

    if (!reporte) {
      return NextResponse.json(
        { success: true, reporte: null },
        { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' } }
      )
    }

    if (!isAdmin) {
      const sanitizedReporte = {
        ...reporte,
        precioCompra: undefined,
        totalGastos: undefined,
        listaGastos: [],
        inversionTotal: undefined,
        gananciaNeta: undefined,
        restricted: true
      }
      return NextResponse.json(
        { success: true, restricted: true, reporte: sanitizedReporte },
        { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' } }
      )
    }

    return NextResponse.json(
      { success: true, restricted: false, reporte },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' } }
    )
  } catch (err: any) {
    console.error('[API Ventas] GET Error:', err)
    return NextResponse.json({ success: false, error: err.message }, { status: 500 })
  }
}

/**
 * POST /api/stock/ventas
 * Registra una venta en Supabase, guarda su reporte y actualiza el estado del stock
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    const body = await req.json()
    const { vehicleId, reporte, isOkm } = body

    if (!vehicleId || !reporte) {
      return NextResponse.json({ success: false, error: 'vehicleId y reporte requeridos' }, { status: 400 })
    }

    const ownership = await assertVehicleOwnership(auth.adminClient, auth.context, String(vehicleId))
    if (ownership.found && !ownership.authorized) {
      return NextResponse.json({ success: false, error: 'Sin acceso a este vehículo' }, { status: 403 })
    }

    const isAdmin = isAdminRole(auth.context.role)
    const supabase = auth.adminClient
    const configId = `REPORTE_VENTA_${vehicleId}`
    const storagePath = `ventas/${vehicleId}.json`
    const jsonString = JSON.stringify(reporte)

    const { error: upsertErr } = await supabase
      .from('APP_ENVIOS')
      .upsert({
        ID: configId,
        Patente: reporte.patente || 'VENTA',
        Vehiculo: vehicleId,
        Cliente_Nombre: reporte.vendedor || auth.context.agencyId,
        Observaciones: jsonString
      })

    if (upsertErr) {
      console.error('[API Ventas] Error guardando reporte en APP_ENVIOS:', upsertErr)
    }

    try {
      const blob = new Blob([jsonString], { type: 'application/json' })
      await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(storagePath, blob, { contentType: 'application/json', upsert: true })
    } catch (e) {
      console.warn('[API Ventas] Exception storage backup:', e)
    }

    const tableName = isOkm !== undefined
      ? (isOkm ? 'DB_STOCK_OKM' : 'DB_STOCK')
      : (ownership.isOkmTable ? 'DB_STOCK_OKM' : 'DB_STOCK')
    const updatePayload: Record<string, any> = {
      Estado: 'VENDIDO',
      Precio_Venta: reporte.precioVentaFinal || 0
    }
    if (isAdmin && reporte.precioCompra != null) {
      updatePayload.Precio_Compra = reporte.precioCompra
    }
    await supabase.from(tableName).update(updatePayload).eq('ID', String(vehicleId))

    const detalleConversacion = isAdmin
      ? `Venta de ${reporte.auto} por $${new Intl.NumberFormat('es-AR').format(reporte.precioVentaFinal || 0)} (Ganancia Neta: $${new Intl.NumberFormat('es-AR').format(reporte.gananciaNeta || 0)}). Método: ${reporte.metodoVenta || 'Contado'}`
      : `Venta de ${reporte.auto} registrada por $${new Intl.NumberFormat('es-AR').format(reporte.precioVentaFinal || 0)}. Método: ${reporte.metodoVenta || 'Contado'}`

    await supabase.from('DB_INTERACCIONES').insert({
      ID: crypto.randomUUID(),
      Tipo_Interaccion: 'VENTA_REGISTRADA',
      Vendedor: reporte.vendedor || auth.context.email || 'Vendedor',
      Detalle_Conversacion: detalleConversacion
    })

    return NextResponse.json({
      success: true,
      vehicleId,
      syncedAt: new Date().toISOString()
    })
  } catch (err: any) {
    console.error('[API Ventas] POST Error:', err)
    return NextResponse.json({ success: false, error: err.message }, { status: 500 })
  }
}
