import { createAdminClient, createClient } from '@/lib/supabase/server'
import { Header } from '@/components/layout/header'
import { VehicleForm } from '@/components/stock/vehicle-form'
import { getAccountContext } from '@/lib/services/account-context'
import { assertVehicleOwnership } from '@/lib/services/auth-guard'
import { notFound } from 'next/navigation'

interface Props {
  params: Promise<{ id: string }>
}

export default async function EditVehiclePage({ params }: Props) {
  const { id } = await params
  const supabase = await createClient()
  const adminClient = createAdminClient()
  const context = await getAccountContext(supabase)

  const ownership = await assertVehicleOwnership(adminClient, context, id)
  if (!ownership.found || !ownership.authorized || !ownership.vehicle) {
    notFound()
  }

  const vehicle = {
    ...ownership.vehicle,
    is_okm_table: ownership.isOkmTable,
  }

  return (
    <div className="flex flex-col h-full overflow-y-auto">
      <Header
        title={`Editar ${vehicle.Marca || ''} ${vehicle.Modelo || ''}`}
        subtitle={vehicle.Patente ? `Patente ${vehicle.Patente}` : 'Unidad 0KM'}
      />
      <div className="p-6 animate-in">
        <VehicleForm initialData={vehicle} isEditing />
      </div>
    </div>
  )
}
