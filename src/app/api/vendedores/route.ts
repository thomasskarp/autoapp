import { NextRequest, NextResponse } from 'next/server'
import { getErrorMessage, isAdminRole, requireAdminUser } from '@/lib/services/auth-guard'
import { getAccountContextForUser } from '@/lib/services/account-context'

// GET: Obtener lista de vendedores del equipo de la agencia actual
export async function GET(req: NextRequest) {
  try {
    const auth = await requireAdminUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    const { adminClient, context } = auth
    const { data, error } = await adminClient.auth.admin.listUsers()

    if (error) {
      console.error('[API Vendedores] Error listing users:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    const usersWithCtx = await Promise.all(
      (data?.users || []).map(async (u) => {
        const uCtx = await getAccountContextForUser(adminClient, u)
        return { u, uCtx }
      })
    )

    const agencyUsers = usersWithCtx.filter(({ uCtx }) => uCtx.agencyId === context.agencyId)

    const users = agencyUsers.map(({ u, uCtx }) => {
      const isOwner = uCtx.role === 'owner' || uCtx.role === 'superadmin' || u.id === auth.user.id
      return {
        id: u.id,
        email: u.email,
        name: uCtx.name || u.email?.split('@')[0] || 'Vendedor',
        role: uCtx.role === 'owner' ? 'owner' : isAdminRole(uCtx.role) ? 'admin' : 'vendedor',
        isOwner,
        createdAt: u.created_at,
        lastSignIn: u.last_sign_in_at,
      }
    })

    return NextResponse.json({ success: true, users })
  } catch (err: unknown) {
    console.error('[API Vendedores] Exception:', err)
    return NextResponse.json({ error: getErrorMessage(err, 'Error al obtener usuarios') }, { status: 500 })
  }
}

// POST: Crear un nuevo vendedor o admin asociado a esta agencia
export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdminUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    const body = await req.json()
    const { email, password, name, role } = body

    if (!email || !email.includes('@')) {
      return NextResponse.json({ error: 'Debes ingresar un correo electrónico válido.' }, { status: 400 })
    }

    if (!password || password.trim().length < 6) {
      return NextResponse.json({ error: 'La contraseña debe tener al menos 6 caracteres.' }, { status: 400 })
    }

    const cleanEmail = email.trim().toLowerCase()
    const cleanName = (name || cleanEmail.split('@')[0]).trim()
    const assignedRole = role === 'admin' ? 'admin' : 'vendedor'

    const { adminClient, context, user: caller } = auth

    const { data, error } = await adminClient.auth.admin.createUser({
      email: cleanEmail,
      password: password.trim(),
      email_confirm: true,
      user_metadata: {
        role: assignedRole,
        name: cleanName,
        admin_id: caller.id,
        admin_email: caller.email?.toLowerCase().trim(),
        agency_id: context.agencyId,
        agency_name: context.agencyName,
      },
    })

    if (error) {
      console.error('[API Vendedores] Error creating user:', error)
      if (error.message.includes('already registered') || error.message.includes('already exists')) {
        return NextResponse.json({ error: 'Este correo ya se encuentra registrado en el sistema.' }, { status: 400 })
      }
      return NextResponse.json({ error: error.message }, { status: 400 })
    }

    try {
      await adminClient.from('user_profiles').upsert({
        id: data.user.id,
        agency_id: context.agencyId,
        full_name: cleanName,
        role: assignedRole === 'admin' ? 'admin' : 'seller',
      })
    } catch {
      // Tabla aún no migrada en Supabase
    }

    return NextResponse.json({
      success: true,
      user: {
        id: data.user.id,
        email: data.user.email,
        name: cleanName,
        role: assignedRole,
        isOwner: false,
        createdAt: data.user.created_at,
      },
    })
  } catch (err: unknown) {
    console.error('[API Vendedores] Exception in POST:', err)
    return NextResponse.json({ error: getErrorMessage(err, 'Error interno al crear usuario') }, { status: 500 })
  }
}

// PATCH: Actualizar rol o contraseña de un usuario de la misma agencia
export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAdminUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    const body = await req.json()
    const { id, role, newPassword } = body

    if (!id) {
      return NextResponse.json({ error: 'ID de usuario requerido' }, { status: 400 })
    }

    const { adminClient, context } = auth
    const { data: targetData, error: getErr } = await adminClient.auth.admin.getUserById(id)
    if (getErr || !targetData?.user) {
      return NextResponse.json({ error: 'Usuario no encontrado.' }, { status: 404 })
    }

    const targetCtx = await getAccountContextForUser(adminClient, targetData.user)
    if (targetCtx.agencyId !== context.agencyId) {
      return NextResponse.json({ error: 'No tenés permisos para modificar usuarios de otra agencia.' }, { status: 403 })
    }

    if (targetCtx.role === 'owner' && role && role !== 'owner') {
      return NextResponse.json({ error: 'No se puede degradar el rol del titular de la agencia.' }, { status: 400 })
    }

    const updatePayload: { password?: string; user_metadata?: Record<string, unknown> } = {}
    if (newPassword) {
      if (String(newPassword).trim().length < 6) {
        return NextResponse.json({ error: 'La contraseña debe tener al menos 6 caracteres.' }, { status: 400 })
      }
      updatePayload.password = String(newPassword).trim()
    }

    if (role) {
      const assignedRole = role === 'admin' ? 'admin' : 'vendedor'
      updatePayload.user_metadata = {
        ...(targetData.user.user_metadata || {}),
        role: assignedRole,
        agency_id: context.agencyId,
      }
    }

    const { error: updErr } = await adminClient.auth.admin.updateUserById(id, updatePayload)
    if (updErr) {
      return NextResponse.json({ error: updErr.message }, { status: 400 })
    }

    if (role) {
      try {
        await adminClient
          .from('user_profiles')
          .update({ role: role === 'admin' ? 'admin' : 'seller' })
          .eq('id', id)
      } catch {}
    }

    return NextResponse.json({ success: true })
  } catch (err: unknown) {
    console.error('[API Vendedores] Exception in PATCH:', err)
    return NextResponse.json({ error: getErrorMessage(err, 'Error al actualizar usuario') }, { status: 500 })
  }
}

// DELETE: Dar de baja el acceso a un vendedor (Solo Admin de esa agencia)
export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireAdminUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    const { searchParams } = new URL(req.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json({ error: 'ID de usuario requerido' }, { status: 400 })
    }

    if (id === auth.user.id) {
      return NextResponse.json({ error: 'No podés eliminar tu propia cuenta de administrador.' }, { status: 400 })
    }

    const { adminClient, context } = auth
    const { data: targetUser, error: getErr } = await adminClient.auth.admin.getUserById(id)
    if (getErr || !targetUser?.user) {
      return NextResponse.json({ error: 'Usuario no encontrado.' }, { status: 404 })
    }

    const targetCtx = await getAccountContextForUser(adminClient, targetUser.user)
    if (targetCtx.agencyId !== context.agencyId) {
      return NextResponse.json({ error: 'No tenés permisos para eliminar usuarios de otra agencia.' }, { status: 403 })
    }

    if (targetCtx.role === 'owner') {
      return NextResponse.json({ error: 'No se puede eliminar al titular de la agencia.' }, { status: 403 })
    }

    const { error } = await adminClient.auth.admin.deleteUser(id)
    if (error) {
      console.error('[API Vendedores] Error deleting user:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ success: true, id })
  } catch (err: unknown) {
    console.error('[API Vendedores] Exception in DELETE:', err)
    return NextResponse.json({ error: getErrorMessage(err, 'Error al eliminar usuario') }, { status: 500 })
  }
}
