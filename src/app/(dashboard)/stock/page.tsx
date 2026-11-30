import { getAllCachedVehicles } from '@/lib/services/vehicles-service'
import { getStoredVisibility } from '@/lib/services/visibility-service'
import { getAccountContext } from '@/lib/services/account-context'
import { filterVehiclesForAgency } from '@/lib/services/agency-vehicles'
import { Header } from '@/components/layout/header'
import { StockTable } from '@/components/stock/stock-table'
import { ExportExcelButton } from '@/components/stock/export-excel-button'
import Link from 'next/link'
import { Plus } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'

export const revalidate = 0

export default async function StockPage() {
  const supabase = await createClient()
  const accountContext = await getAccountContext(supabase)
  const isAdmin =
    accountContext.role === 'admin' ||
    accountContext.role === 'owner' ||
    accountContext.role === 'superadmin'

  const [unfilteredVehicles, visibility] = await Promise.all([
    getAllCachedVehicles(),
    getStoredVisibility(accountContext.agencyId, accountContext.isOkmAccount)
  ])

  // Filtrar inventario según la agencia a la que pertenece el usuario
  const allVehicles = await filterVehiclesForAgency(
    supabase,
    unfilteredVehicles,
    accountContext.agencyId,
    accountContext.isOkmAccount
  )

  // Si es vendedor, solo exporta los vehículos que no estén ocultos
  const exportVehicles = isAdmin
    ? allVehicles
    : allVehicles.filter(v => {
        const isCarHidden = visibility.hiddenVehicles.includes(String(v.ID))
        const isBrandHidden = visibility.hiddenBrands.includes((v.Marca || '').trim().toUpperCase())
        return !isCarHidden && !isBrandHidden
      })

  return (
    <div className="flex flex-col h-full overflow-y-auto">
      <Header
        title="Stock"
        actions={
          <div className="flex items-center justify-center gap-2 w-full sm:w-auto">
            <ExportExcelButton vehicles={exportVehicles} />
            <Link href="/stock/nuevo" className="btn-primary whitespace-nowrap">
              <Plus size={16} /> Nuevo Vehículo
            </Link>
          </div>
        }
      />
      <div className="p-3 sm:p-6 animate-in w-full max-w-md sm:max-w-2xl md:max-w-none mx-auto">
        <StockTable 
          vehicles={allVehicles}
          initialIsAdmin={!!isAdmin}
          initialHiddenBrands={visibility.hiddenBrands}
          initialHiddenVehicles={visibility.hiddenVehicles}
        />
      </div>
    </div>
  )
}
