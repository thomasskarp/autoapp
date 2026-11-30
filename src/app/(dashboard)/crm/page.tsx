import { getAllCachedVehicles } from '@/lib/services/vehicles-service'
import { Header } from '@/components/layout/header'
import { CRMViewContainer } from '@/components/crm/crm-view-container'
import { createAdminClient, createClient } from '@/lib/supabase/server'
import { getAccountContext } from '@/lib/services/account-context'
import { filterVehiclesForAgency } from '@/lib/services/agency-vehicles'
import { Lead } from '@/lib/supabase/types'

export const revalidate = 0

export default async function CRMPage() {
  const supabase = await createClient()
  const adminSupabase = createAdminClient()
  const context = await getAccountContext(supabase)

  const [rawVehicles, leadsRes] = await Promise.all([
    getAllCachedVehicles(),
    adminSupabase.from('DB_LEADS').select('*').order('created_at', { ascending: false }),
  ])

  const allVehicles = await filterVehiclesForAgency(
    adminSupabase,
    rawVehicles,
    context.agencyId,
    context.isOkmAccount
  )

  const isAvailable = (estado?: string) => {
    if (!estado) return true
    const normalized = estado.trim().toUpperCase().replace('.', '')
    return normalized === 'DISPONIBLE' || normalized === 'AVAILABLE'
  }

  const availableVehicles = allVehicles.filter(v => isAvailable(v.Estado))

  const rawLeads = (leadsRes.data || []) as Lead[]
  const hasAgencyColumn = rawLeads.some(l => Boolean(l.agency_id))
  const agencyLeads = hasAgencyColumn
    ? rawLeads.filter(l => (l.agency_id ? String(l.agency_id) === String(context.agencyId) : context.isOkmAccount))
    : (context.isOkmAccount ? rawLeads : [])

  return (
    <div className="flex flex-col h-screen overflow-hidden">
      <Header
        title="ARM"
        subtitle="Gestión de prospectos, seguimiento y canales"
        agencyName={context.agencyName}
      />

      <div className="flex-1 min-h-0 overflow-hidden">
        <CRMViewContainer initialLeads={agencyLeads} vehicles={availableVehicles} />
      </div>
    </div>
  )
}
