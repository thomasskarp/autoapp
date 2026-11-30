import { NextRequest, NextResponse } from 'next/server'
import { invalidateVehiclesCache } from '@/lib/services/vehicles-service'
import { requireAuthenticatedUser } from '@/lib/services/auth-guard'

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    invalidateVehiclesCache()
    return NextResponse.json({ success: true, message: 'Vehicles cache invalidated' })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
