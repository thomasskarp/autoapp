'use client'

import { useState } from 'react'
import { Lead, LeadStage, Vehicle } from '@/lib/supabase/types'
import { vehicleName } from '@/lib/utils'
import { KanbanBoard } from './kanban-board'
import { OmnichannelInbox } from './omnichannel-inbox'
import { CRMConnectionsModal } from './crm-connections-modal'
import {
  LayoutDashboard,
  MessageSquare,
  Plus,
  Settings,
  X,
  Loader2,
  UserPlus,
} from 'lucide-react'

interface CRMViewContainerProps {
  initialLeads: Lead[]
  vehicles?: Vehicle[]
}

export function CRMViewContainer({ initialLeads, vehicles = [] }: CRMViewContainerProps) {
  const [viewMode, setViewMode] = useState<'KANBAN' | 'INBOX'>('KANBAN')
  const [leads, setLeads] = useState<Lead[]>(initialLeads)
  const [showConnectionsModal, setShowConnectionsModal] = useState(false)
  const [showNewLeadModal, setShowNewLeadModal] = useState(false)

  // Nuevo Lead form state
  const [nombre, setNombre] = useState('')
  const [telefono, setTelefono] = useState('')
  const [email, setEmail] = useState('')
  const [autoInteres, setAutoInteres] = useState('')
  const [presupuesto, setPresupuesto] = useState('')
  const [moneda, setMoneda] = useState<'ARS' | 'USD'>('ARS')
  const [etapa, setEtapa] = useState<LeadStage>('SIN_RESPONDER')
  const [notas, setNotas] = useState('')
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const unreadCount = leads.filter(l => !l.Etapa || l.Etapa === 'SIN_RESPONDER' || l.Etapa === 'NUEVO').length

  const handleLeadUpdated = (updatedLead: Lead) => {
    setLeads(prev => prev.map(l => l.ID === updatedLead.ID ? updatedLead : l))
  }

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!nombre.trim()) {
      setFormError('Ingresá el nombre del cliente.')
      return
    }

    setCreating(true)
    setFormError(null)
    try {
      const res = await fetch('/api/crm/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          Nombre_Cliente: nombre.trim(),
          Telefono: telefono.trim() || undefined,
          Email: email.trim() || undefined,
          Auto_Interes: autoInteres.trim() || undefined,
          Presupuesto: presupuesto.trim() || undefined,
          Moneda: moneda,
          Etapa: etapa,
          Notas: notas.trim() || undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        setFormError(data.error || 'Error al guardar el prospecto.')
        return
      }

      if (data.lead) {
        setLeads(prev => [data.lead, ...prev])
      }
      setNombre('')
      setTelefono('')
      setEmail('')
      setAutoInteres('')
      setPresupuesto('')
      setNotas('')
      setEtapa('SIN_RESPONDER')
      setShowNewLeadModal(false)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error de conexión al crear prospecto.'
      setFormError(msg)
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Selector de Vistas y Acciones */}
      <div className="px-4 sm:px-6 py-2.5 bg-[#0C101A] border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 bg-slate-900/90 p-1 rounded-xl border border-slate-800">
            <button
              type="button"
              onClick={() => setViewMode('KANBAN')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'KANBAN'
                  ? 'bg-amber-500 text-black shadow-md'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <LayoutDashboard size={14} />
              <span>Tablero Pipeline</span>
            </button>

            <button
              type="button"
              onClick={() => setViewMode('INBOX')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'INBOX'
                  ? 'bg-amber-500 text-black shadow-md'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <MessageSquare size={14} />
              <span>Bandeja Omnicanal</span>
              {unreadCount > 0 && (
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                  viewMode === 'INBOX' ? 'bg-black text-amber-400' : 'bg-amber-500/20 text-amber-400'
                }`}>
                  {unreadCount}
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="text-xs text-slate-400 hidden md:inline">
            Total: <strong className="text-white">{leads.length} prospectos</strong>
          </span>

          <button
            type="button"
            onClick={() => setShowConnectionsModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-[#141824] hover:bg-[#1F2337] border border-[#252A3D] text-[#A0A5BD] hover:text-white transition-all cursor-pointer"
            title="Configurar Cuentas y Canales ARM"
          >
            <Settings size={14} className="text-[#FACC15]" />
            <span>Canales</span>
          </button>

          <button
            type="button"
            onClick={() => setShowNewLeadModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-black bg-[#FACC15] hover:bg-[#EAB308] text-black shadow-md transition-all cursor-pointer"
          >
            <Plus size={14} />
            <span>Nuevo Lead</span>
          </button>
        </div>
      </div>

      {/* Renderizado de la Vista Seleccionada */}
      <div className="flex-1 overflow-hidden bg-[#080B11]">
        {viewMode === 'KANBAN' ? (
          <KanbanBoard leads={leads} onLeadUpdated={handleLeadUpdated} />
        ) : (
          <div className="h-full p-3">
            <OmnichannelInbox leads={leads} onLeadUpdated={handleLeadUpdated} />
          </div>
        )}
      </div>

      {/* Modal Nuevo Lead */}
      {showNewLeadModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#0F121C] border border-[#252A3D] rounded-2xl shadow-2xl overflow-hidden animate-in">
            <div className="px-5 py-4 border-b border-[#1F2337] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#FACC1520] text-[#FACC15] flex items-center justify-center">
                  <UserPlus size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white">Nuevo Prospecto</h3>
                  <p className="text-[11px] text-[#8B8FA8]">Cargá una consulta y vinculala a tu stock</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowNewLeadModal(false)}
                className="w-8 h-8 rounded-lg bg-[#141824] hover:bg-[#1F2337] text-[#8B8FA8] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreateLead} className="p-5 space-y-3.5">
              {formError && (
                <div className="p-2.5 rounded-lg bg-red-950/60 border border-red-800/70 text-xs text-red-300">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-[#9CA3AF] block mb-1">Nombre del Cliente *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: Juan Pérez"
                    value={nombre}
                    onChange={e => setNombre(e.target.value)}
                    className="input w-full text-xs"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-[#9CA3AF] block mb-1">WhatsApp / Teléfono</label>
                  <input
                    type="text"
                    placeholder="Ej: 5493624123456"
                    value={telefono}
                    onChange={e => setTelefono(e.target.value)}
                    className="input w-full text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold text-[#9CA3AF] block mb-1">Vehículo de Interés (Stock Disponible)</label>
                {vehicles.length > 0 ? (
                  <select
                    value={autoInteres}
                    onChange={e => setAutoInteres(e.target.value)}
                    className="input w-full text-xs"
                  >
                    <option value="">-- Seleccionar vehículo o dejar general --</option>
                    {vehicles.map(v => {
                      const label = `${vehicleName(v)}${v.Patente ? ` (${v.Patente})` : ''}`
                      return (
                        <option key={v.ID} value={label}>
                          {label}
                        </option>
                      )
                    })}
                  </select>
                ) : (
                  <input
                    type="text"
                    placeholder="Ej: Toyota Hilux SRX 2022"
                    value={autoInteres}
                    onChange={e => setAutoInteres(e.target.value)}
                    className="input w-full text-xs"
                  />
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-[#9CA3AF] block mb-1">Presupuesto</label>
                  <input
                    type="text"
                    placeholder="Ej: 25000000"
                    value={presupuesto}
                    onChange={e => setPresupuesto(e.target.value)}
                    className="input w-full text-xs"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-[#9CA3AF] block mb-1">Moneda</label>
                  <select
                    value={moneda}
                    onChange={e => setMoneda(e.target.value as 'ARS' | 'USD')}
                    className="input w-full text-xs"
                  >
                    <option value="ARS">ARS ($)</option>
                    <option value="USD">USD (u$s)</option>
                  </select>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="text-[11px] font-bold text-[#9CA3AF] block mb-1">Etapa Inicial</label>
                  <select
                    value={etapa}
                    onChange={e => setEtapa(e.target.value as LeadStage)}
                    className="input w-full text-xs"
                  >
                    <option value="SIN_RESPONDER">Sin responder</option>
                    <option value="VISITA">Visita</option>
                    <option value="COTIZACION">Cotización</option>
                    <option value="FINANCIACION">Financiación</option>
                    <option value="FOTOS_INFO">Fotos / Info</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold text-[#9CA3AF] block mb-1">Notas / Consulta</label>
                <textarea
                  rows={3}
                  placeholder="Detalle de lo que busca, permuta o financiación..."
                  value={notas}
                  onChange={e => setNotas(e.target.value)}
                  className="input w-full text-xs resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewLeadModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-[#9CA3AF] hover:text-white bg-[#141824] border border-[#252A3D] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 rounded-xl text-xs font-black bg-[#FACC15] hover:bg-[#EAB308] text-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {creating ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                  <span>Guardar Prospecto</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Conexión de Canales ARM */}
      <CRMConnectionsModal
        isOpen={showConnectionsModal}
        onClose={() => setShowConnectionsModal(false)}
      />
    </div>
  )
}
