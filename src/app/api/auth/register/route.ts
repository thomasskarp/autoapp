import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { email, password, name, agencyName } = body

    if (!email || !email.includes('@')) {
      return NextResponse.json({ error: 'Debes ingresar un correo electrónico válido.' }, { status: 400 })
    }

    if (!password || password.trim().length < 6) {
      return NextResponse.json({ error: 'La contraseña debe tener al menos 6 caracteres.' }, { status: 400 })
    }

    const cleanEmail = email.trim().toLowerCase()
    const displayName = (agencyName || name || cleanEmail.split('@')[0]).trim()

    const supabase = createAdminClient()

    // Crear usuario administrador independiente en Supabase Auth
    const { data, error } = await supabase.auth.admin.createUser({
      email: cleanEmail,
      password: password.trim(),
      email_confirm: true,
      user_metadata: {
        role: 'admin',
        name: displayName,
        agency_name: displayName,
        is_independent: true,
      },
    })

    if (error) {
      console.error('[API Register] Error creating user:', error)
      if (error.message.includes('already registered') || error.message.includes('already exists')) {
        return NextResponse.json({ error: 'Este correo electrónico ya se encuentra registrado.' }, { status: 400 })
      }
      return NextResponse.json({ error: error.message }, { status: 400 })
    }

    const newUserId = data.user.id
    const slugBase = displayName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'agencia'
    const uniqueSlug = `${slugBase}-${newUserId.slice(0, 8)}`

    // Intentar registrar en tablas relacionales agencies + user_profiles (si la migración SQL ya corrió)
    try {
      const { error: agencyErr } = await supabase.from('agencies').upsert({
        id: newUserId,
        name: displayName,
        slug: uniqueSlug,
      })

      if (!agencyErr) {
        await supabase.from('user_profiles').upsert({
          id: newUserId,
          agency_id: newUserId,
          full_name: displayName,
          role: 'owner',
        })
        await supabase.auth.admin.updateUserById(newUserId, {
          user_metadata: {
            ...data.user.user_metadata,
            agency_id: newUserId,
            role: 'owner',
          },
        })
      }
    } catch {
      // Tablas relacionales aún no migradas; continúa con fallback APP_ENVIOS
    }

    // Inicializar registros de inventario e integraciones limpios en APP_ENVIOS (compatibilidad pre-migración)
    try {
      await Promise.all([
        supabase.from('APP_ENVIOS').insert({
          ID: `CONFIG_AGENCY_STOCK_${newUserId}`,
          Patente: 'CONFIG',
          Vehiculo: 'STOCK_INDEX',
          Cliente_Nombre: newUserId,
          Fecha_Envio: new Date().toISOString(),
          Estado_Envio: 'ACTIVO',
          Observaciones: '[]',
        }),
        supabase.from('APP_ENVIOS').insert({
          ID: `CONFIG_INTEGRATIONS_${newUserId}`,
          Patente: 'CONFIG',
          Vehiculo: 'INTEGRATIONS',
          Cliente_Nombre: newUserId,
          Fecha_Envio: new Date().toISOString(),
          Estado_Envio: 'ACTIVO',
          Observaciones: '{}',
        })
      ])
    } catch (e) {
      console.warn('[API Register] Warning initializing config rows:', e)
    }

    return NextResponse.json({
      success: true,
      user: {
        id: data.user.id,
        email: data.user.email,
        name: displayName,
        role: 'admin'
      }
    })
  } catch (err: any) {
    console.error('[API Register] Exception:', err)
    return NextResponse.json({ error: err.message || 'Error al registrar usuario' }, { status: 500 })
  }
}
