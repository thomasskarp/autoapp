import { NextRequest, NextResponse } from 'next/server'
import { deleteAgencyIntegration } from '@/lib/services/integrations'
import { requireAdminUser } from '@/lib/services/auth-guard'

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdminUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    await deleteAgencyIntegration(auth.adminClient, auth.context.agencyId, 'instagram')

    const res = NextResponse.json({ success: true, message: 'Instagram desconectado exitosamente' })
    res.cookies.delete('autoapp_ig_username')

    return res
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 })
  }
}
