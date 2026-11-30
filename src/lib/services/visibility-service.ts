import { createAdminClient } from '@/lib/supabase/server'
import { OKM_AGENCY_ID } from '@/lib/services/account-context'

export interface VisibilityData {
  hiddenBrands: string[]
  hiddenVehicles: string[]
}

const visibilityCache = new Map<string, { data: VisibilityData; timestamp: number }>()
const TTL = 30 * 1000 // 30 seconds

function getVisibilityRowId(agencyId?: string, isOkmAccount?: boolean): string {
  if (!agencyId || isOkmAccount || agencyId === OKM_AGENCY_ID) {
    return 'CONFIG_VISIBILITY'
  }
  return `CONFIG_VISIBILITY_${agencyId}`
}

export async function getStoredVisibility(
  agencyId?: string,
  isOkmAccount?: boolean
): Promise<VisibilityData> {
  const rowId = getVisibilityRowId(agencyId, isOkmAccount)
  const now = Date.now()
  const cached = visibilityCache.get(rowId)
  if (cached && now - cached.timestamp < TTL) {
    return cached.data
  }

  try {
    const supabase = createAdminClient()
    const { data } = await supabase
      .from('APP_ENVIOS')
      .select('Observaciones')
      .eq('ID', rowId)
      .maybeSingle()

    if (data?.Observaciones) {
      const parsed = JSON.parse(data.Observaciones)
      const result: VisibilityData = {
        hiddenBrands: Array.isArray(parsed.hidden_brands)
          ? parsed.hidden_brands.map((b: string) => String(b).trim().toUpperCase())
          : [],
        hiddenVehicles: Array.isArray(parsed.hidden_vehicles)
          ? parsed.hidden_vehicles.map((id: unknown) => String(id))
          : [],
      }
      visibilityCache.set(rowId, { data: result, timestamp: now })
      return result
    }
  } catch (err) {
    console.error('[VisibilityService] Error reading visibility config:', err)
  }

  return cached?.data || { hiddenBrands: [], hiddenVehicles: [] }
}

export async function saveStoredVisibility(
  data: VisibilityData,
  agencyId?: string,
  isOkmAccount?: boolean
): Promise<boolean> {
  const rowId = getVisibilityRowId(agencyId, isOkmAccount)
  const normalized: VisibilityData = {
    hiddenBrands: data.hiddenBrands.map(b => b.trim().toUpperCase()),
    hiddenVehicles: data.hiddenVehicles.map(id => String(id)),
  }
  visibilityCache.set(rowId, { data: normalized, timestamp: Date.now() })

  try {
    const supabase = createAdminClient()
    await supabase.from('APP_ENVIOS').upsert({
      ID: rowId,
      Patente: 'CONFIG',
      Vehiculo: 'SYSTEM',
      Cliente_Nombre: agencyId || 'ADMIN_VISIBILITY',
      Observaciones: JSON.stringify({
        hidden_brands: normalized.hiddenBrands,
        hidden_vehicles: normalized.hiddenVehicles,
      }),
    })
    return true
  } catch (err) {
    console.error('[VisibilityService] Error saving visibility config:', err)
    return false
  }
}
