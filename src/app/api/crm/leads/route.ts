import { NextRequest, NextResponse } from 'next/server'
import { getErrorMessage, requireAdminUser, requireAuthenticatedUser } from '@/lib/services/auth-guard'
import { Lead } from '@/lib/supabase/types'

export const dynamic = 'force-dynamic'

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

function filterLeadsByAgency(leads: Lead[], agencyId: string, isOkmAccount: boolean): Lead[] {
  const hasAgencyCol = leads.some(l => Boolean(l.agency_id))
  if (!hasAgencyCol) {
    return isOkmAccount ? leads : []
  }
  return leads.filter(l => {
    if (l.agency_id) return String(l.agency_id) === String(agencyId)
    return isOkmAccount
  })
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    const { searchParams } = new URL(req.url)
    const vehicleQuery = searchParams.get('vehicleQuery')?.trim().toLowerCase()

    const { data, error } = await auth.adminClient
      .from('DB_LEADS')
      .select('*')
      .order('created_at', { ascending: false })

    if (error) {
      console.error('[API CRM Leads] GET error:', error)
      return NextResponse.json({ success: false, error: error.message, leads: [] }, { status: 500 })
    }

    let leads = filterLeadsByAgency((data || []) as Lead[], auth.context.agencyId, auth.context.isOkmAccount)

    if (vehicleQuery) {
      leads = leads.filter(l =>
        (l.Auto_Interes && String(l.Auto_Interes).toLowerCase().includes(vehicleQuery)) ||
        (l.Notas && String(l.Notas).toLowerCase().includes(vehicleQuery))
      )
    }

    return NextResponse.json({ success: true, leads })
  } catch (err: unknown) {
    return NextResponse.json({ success: false, error: getErrorMessage(err), leads: [] }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    const body = await req.json()
    const {
      Nombre_Cliente,
      Telefono,
      Email,
      Auto_Interes,
      Presupuesto,
      Moneda = 'ARS',
      Etapa = 'SIN_RESPONDER',
      Notas,
      Vendedor_Asignado,
      Temperatura = 'TIBIO',
    } = body

    if (!Nombre_Cliente || !String(Nombre_Cliente).trim()) {
      return NextResponse.json(
        { success: false, error: 'El nombre del cliente es obligatorio' },
        { status: 400 }
      )
    }

    const id = crypto.randomUUID()
    const now = new Date().toISOString()

    const basePayload: Record<string, unknown> = {
      ID: id,
      Nombre_Cliente: String(Nombre_Cliente).trim(),
      Telefono: Telefono ? String(Telefono).trim() : null,
      Email: Email ? String(Email).trim() : null,
      Auto_Interes: Auto_Interes ? String(Auto_Interes).trim() : null,
      Presupuesto: Presupuesto ? String(Presupuesto).trim() : null,
      Moneda: Moneda || 'ARS',
      Etapa: Etapa || 'SIN_RESPONDER',
      Vendedor_Asignado: Vendedor_Asignado || auth.context.name || auth.context.email,
      Notas: Notas ? String(Notas).trim() : null,
      created_at: now,
    }

    const extendedPayload: Record<string, unknown> = {
      ...basePayload,
      Temperatura,
      agency_id: auth.context.agencyId,
      updated_at: now,
    }

    let { data, error } = await auth.adminClient
      .from('DB_LEADS')
      .insert(extendedPayload)
      .select()
      .single()

    if (error && isMissingColumnError(error)) {
      const retry = await auth.adminClient
        .from('DB_LEADS')
        .insert(basePayload)
        .select()
        .single()
      data = retry.data
      error = retry.error
    }

    if (error) {
      console.error('[API CRM Leads] POST error:', error)
      return NextResponse.json({ success: false, error: error.message }, { status: 500 })
    }

    return NextResponse.json({ success: true, lead: data })
  } catch (err: unknown) {
    return NextResponse.json({ success: false, error: getErrorMessage(err) }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    const body = await req.json()
    const { id, fields } = body

    if (!id || !fields || typeof fields !== 'object') {
      return NextResponse.json(
        { success: false, error: 'id y fields son requeridos' },
        { status: 400 }
      )
    }

    const { data: existing, error: fetchErr } = await auth.adminClient
      .from('DB_LEADS')
      .select('*')
      .eq('ID', String(id))
      .maybeSingle()

    if (fetchErr || !existing) {
      return NextResponse.json({ success: false, error: 'Lead no encontrado' }, { status: 404 })
    }

    if (existing.agency_id && String(existing.agency_id) !== String(auth.context.agencyId)) {
      return NextResponse.json({ success: false, error: 'Sin acceso a este lead' }, { status: 403 })
    }

    const ALLOWED_BASE = new Set([
      'Nombre_Cliente',
      'Telefono',
      'Email',
      'Auto_Interes',
      'Presupuesto',
      'Moneda',
      'Etapa',
      'Vendedor_Asignado',
      'Notas',
      'Proximo_Recordatorio',
    ])
    const ALLOWED_EXTENDED = new Set([
      ...ALLOWED_BASE,
      'Temperatura',
      'Next_Best_Action',
      'AI_Summary',
    ])

    const fullUpdate: Record<string, unknown> = {}
    const baseUpdate: Record<string, unknown> = {}

    for (const [k, v] of Object.entries(fields as Record<string, unknown>)) {
      if (ALLOWED_EXTENDED.has(k)) fullUpdate[k] = v
      if (ALLOWED_BASE.has(k)) baseUpdate[k] = v
    }

    if (Object.keys(fullUpdate).length === 0) {
      return NextResponse.json({ success: false, error: 'Sin campos válidos para actualizar' }, { status: 400 })
    }

    fullUpdate.updated_at = new Date().toISOString()

    let { data, error } = await auth.adminClient
      .from('DB_LEADS')
      .update(fullUpdate)
      .eq('ID', String(id))
      .select()
      .single()

    if (error && isMissingColumnError(error)) {
      if (Object.keys(baseUpdate).length === 0) {
        return NextResponse.json({
          success: true,
          lead: { ...existing, ...fullUpdate },
          warning: 'Columna extendida pendiente de migración SQL',
        })
      }
      const retry = await auth.adminClient
        .from('DB_LEADS')
        .update(baseUpdate)
        .eq('ID', String(id))
        .select()
        .single()
      data = retry.data
      error = retry.error
    }

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 })
    }

    return NextResponse.json({ success: true, lead: data })
  } catch (err: unknown) {
    return NextResponse.json({ success: false, error: getErrorMessage(err) }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireAdminUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    const { searchParams } = new URL(req.url)
    const id = searchParams.get('id')
    if (!id) {
      return NextResponse.json({ success: false, error: 'id requerido' }, { status: 400 })
    }

    const { data: existing } = await auth.adminClient
      .from('DB_LEADS')
      .select('ID, agency_id')
      .eq('ID', id)
      .maybeSingle()

    if (!existing) {
      return NextResponse.json({ success: false, error: 'Lead no encontrado' }, { status: 404 })
    }

    if (existing.agency_id && String(existing.agency_id) !== String(auth.context.agencyId)) {
      return NextResponse.json({ success: false, error: 'Sin acceso a este lead' }, { status: 403 })
    }

    const { error } = await auth.adminClient.from('DB_LEADS').delete().eq('ID', id)
    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 })
    }

    return NextResponse.json({ success: true, id })
  } catch (err: unknown) {
    return NextResponse.json({ success: false, error: getErrorMessage(err) }, { status: 500 })
  }
}
