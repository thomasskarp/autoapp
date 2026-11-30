import { NextRequest, NextResponse } from 'next/server'
import { deleteAgencyIntegration } from '@/lib/services/integrations'
import { requireAdminUser } from '@/lib/services/auth-guard'

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdminUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    await deleteAgencyIntegration(auth.adminClient, auth.context.agencyId, 'tiktok')

    return NextResponse.json({ success: true, message: 'Cuenta de TikTok desconectada exitosamente' })
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 })
  }
}
