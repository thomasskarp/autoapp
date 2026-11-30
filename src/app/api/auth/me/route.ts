import { NextRequest, NextResponse } from 'next/server'
import { isAdminRole, requireAuthenticatedUser } from '@/lib/services/auth-guard'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req)
  if (!auth.authenticated) {
    return auth.errorResponse
  }

  const { context } = auth
  return NextResponse.json({
    success: true,
    user: {
      userId: context.userId,
      email: context.email,
      name: context.name,
      role: context.role,
      isAdmin: isAdminRole(context.role),
      agencyId: context.agencyId,
      agencyName: context.agencyName || null,
      isOkmAccount: context.isOkmAccount,
    },
  })
}
