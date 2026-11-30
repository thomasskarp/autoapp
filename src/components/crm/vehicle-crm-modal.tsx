'use client'

import { useState, useEffect, useCallback, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { Vehicle, Lead, LeadStage } from '@/lib/supabase/types'
import { formatPrice, formatKm, vehicleName, getVehicleCoverImage, formatDisplayPatent, stageConfig } from '@/lib/utils'
import {
  ArrowLeft,
  X,
  Settings,
  Users,
  MessageSquare,
  Plus,
  Loader2,
  ExternalLink,
  Phone,
  CheckCircle2,
  UserPlus,
} from 'lucide-react'
import { CRMConnectionsModal } from './crm-connections-modal'

interface VehicleCrmModalProps {
  vehicle: Vehicle | null
  onClose: () => void
}

const STAGES: LeadStage[] = [
  'SIN_RESPONDER',
  'VISITA',
  'COTIZACION',
  'FINANCIACION',
  'FOTOS_INFO',
  'CURIOSOS',
  'CERRADO',
]

const emptySubscribe = () => () => {}

export function VehicleCrmModal({ vehicle, onClose }: VehicleCrmModalProps) {
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false)
  const [showConnectionsModal, setShowConnectionsModal] = useState(false)
  const [leads, setLeads] = useState<Lead[]>([])
  const [loadingLeads, setLoadingLeads] = useState(false)

  // Quick lead form state
  const [nombre, setNombre] = useState('')
  const [telefono, setTelefono] = useState('')
  const [notas, setNotas] = useState('')
  const [saving, setSaving] = useState(false)
  const [savedBanner, setSavedBanner] = useState(false)

  const vehicleTitle = vehicle ? vehicleName(vehicle) : ''

  const fetchVehicleLeads = useCallback(async () => {
    if (!vehicle) return
    setLoadingLeads(true)
    try {
      const searchKey = `${vehicle.Marca || ''} ${vehicle.Modelo || ''}`.trim()
      const res = await fetch(`/api/crm/leads?vehicleQuery=${encodeURIComponent(searchKey)}`)
      const data = await res.json()
      if (data.success && Array.isArray(data.leads)) {
        setLeads(data.leads)
      }
    } catch (e) {
      console.warn('[VehicleCrmModal] Error loading leads:', e)
    } finally {
      setLoadingLeads(false)
    }
  }, [vehicle])

  useEffect(() => {
    if (!vehicle) return
    let active = true
    const searchKey = `${vehicle.Marca || ''} ${vehicle.Modelo || ''}`.trim()
    fetch(`/api/crm/leads?vehicleQuery=${encodeURIComponent(searchKey)}`)
      .then(res => res.json())
      .then(data => {
        if (active && data.success && Array.isArray(data.leads)) {
          setLeads(data.leads)
        }
      })
      .catch(e => console.warn('[VehicleCrmModal] Error loading leads:', e))
    return () => {
      active = false
    }
  }, [vehicle])

  if (!vehicle || !mounted) return null

  const coverImg = getVehicleCoverImage(vehicle)

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!nombre.trim()) return

    setSaving(true)
    try {
      const res = await fetch('/api/crm/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          Nombre_Cliente: nombre.trim(),
          Telefono: telefono.trim() || undefined,
          Auto_Interes: `${vehicleTitle}${vehicle.Patente ? ` (${vehicle.Patente})` : ''}`,
          Notas: notas.trim() || `Consulta directa por ${vehicleTitle}`,
          Etapa: 'SIN_RESPONDER',
        }),
      })
      const data = await res.json()
      if (data.success && data.lead) {
        setLeads(prev => [data.lead, ...prev])
        setNombre('')
        setTelefono('')
        setNotas('')
        setSavedBanner(true)
        setTimeout(() => setSavedBanner(false), 3000)
      }
    } finally {
      setSaving(false)
    }
  }

  const handleStageChange = async (leadId: string, newStage: LeadStage) => {
    setLeads(prev => prev.map(l => l.ID === leadId ? { ...l, Etapa: newStage } : l))
    await fetch('/api/crm/leads', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: leadId, fields: { Etapa: newStage } }),
    }).catch(() => {})
  }

  const buildWhatsAppUrl = (lead: Lead) => {
    const cleanPhone = (lead.Telefono || '').replace(/\D/g, '')
    if (!cleanPhone) return null
    const priceText = vehicle.Precio_Venta ? formatPrice(vehicle.Precio_Venta) : 'Consultar'
    const kmText = vehicle.Km ? formatKm(vehicle.Km) : ''
    const msg = `¡Hola ${lead.Nombre_Cliente}! Te escribimos por tu consulta sobre el *${vehicleTitle}*${vehicle.Año ? ` (${vehicle.Año})` : ''}${kmText ? ` · ${kmText}` : ''}. Valor: ${priceText}. ¿Te gustaría coordinar para verlo?`
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`
  }

  return createPortal(
    <div className="fixed inset-0 z-[99999] bg-[#07090E] flex flex-col h-screen w-screen overflow-hidden p-3 sm:p-4 animate-in fade-in duration-150">
      {/* Top Bar */}
      <div className="flex items-center justify-between px-3 py-2 bg-[#0F1117] border border-[#1F2337] rounded-xl mb-3 shrink-0 gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            title="Volver"
            className="w-8 h-8 rounded-lg bg-[#141824] hover:bg-[#1F2337] border border-[#252A3D] text-[#A0A5BD] hover:text-white flex items-center justify-center transition-all cursor-pointer shrink-0">
            <ArrowLeft size={16} />
          </button>

          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-8 rounded-lg overflow-hidden bg-[#1A1D28] border border-[#2A2F45] flex items-center justify-center shrink-0">
              {coverImg ? (
                <img
                  src={coverImg}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-[8px] font-bold text-[#555870]">SIN FOTO</span>
              )}
            </div>

            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <h3 className="text-xs sm:text-sm font-black text-white uppercase tracking-tight truncate max-w-[240px] sm:max-w-md">
                {vehicleTitle}
              </h3>
              {vehicle.Precio_Venta && (
                <span className="text-xs font-black text-[#FACC15] px-2 py-0.5 rounded bg-[#FACC1515] border border-[#FACC1530]">
                  {formatPrice(vehicle.Precio_Venta)}
                </span>
              )}
              {formatDisplayPatent(vehicle.Patente) && (
                <span className="text-[10px] font-mono font-bold text-[#A0A5BD] px-1.5 py-0.5 rounded bg-[#1A1D28] border border-[#2A2F45]">
                  {formatDisplayPatent(vehicle.Patente)}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Link
            href="/arm"
            onClick={onClose}
            className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#FACC15] text-black hover:bg-[#EAB308] transition-all">
            <Users size={14} />
            <span>Tablero ARM Completo</span>
            <ExternalLink size={12} />
          </Link>

          <button
            type="button"
            onClick={() => setShowConnectionsModal(true)}
            title="Configurar Cuentas y Canales ARM"
            className="w-8 h-8 rounded-lg bg-[#141824] hover:bg-[#1F2337] border border-[#252A3D] text-[#A0A5BD] hover:text-[#FACC15] flex items-center justify-center transition-all cursor-pointer">
            <Settings size={16} />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-[#141824] hover:bg-[#1F2337] border border-[#252A3D] text-[#8B8FA8] hover:text-white flex items-center justify-center transition-all cursor-pointer">
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Main Content: Nuevo Prospecto + Lista de Interesados */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0 overflow-hidden">
        {/* Columna Izquierda: Alta rápida de prospecto para este vehículo */}
        <div className="lg:col-span-4 bg-[#0F1117] border border-[#1F2337] rounded-2xl p-4 flex flex-col overflow-y-auto">
          <div className="flex items-center gap-2 mb-3">
            <div className="w-8 h-8 rounded-lg bg-[#FACC1520] text-[#FACC15] flex items-center justify-center">
              <UserPlus size={16} />
            </div>
            <div>
              <h4 className="text-sm font-black text-white">Registrar Consulta</h4>
              <p className="text-[11px] text-[#8B8FA8]">Vinculada directo a este vehículo</p>
            </div>
          </div>

          {savedBanner && (
            <div className="mb-3 p-2.5 rounded-xl bg-emerald-950/60 border border-emerald-700/60 text-xs text-emerald-300 flex items-center gap-2">
              <CheckCircle2 size={14} />
              <span>¡Prospecto guardado en tu ARM!</span>
            </div>
          )}

          <form onSubmit={handleCreateLead} className="space-y-3">
            <div>
              <label className="text-[11px] font-bold text-[#9CA3AF] block mb-1">Nombre del Cliente *</label>
              <input
                type="text"
                required
                placeholder="Ej: Martín Gómez"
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

            <div>
              <label className="text-[11px] font-bold text-[#9CA3AF] block mb-1">Consulta / Notas</label>
              <textarea
                rows={3}
                placeholder="Ej: Quiere entregar usado o consultar financiación..."
                value={notas}
                onChange={e => setNotas(e.target.value)}
                className="input w-full text-xs resize-none"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full py-2.5 rounded-xl text-xs font-black bg-[#FACC15] hover:bg-[#EAB308] text-black flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50">
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
              <span>Guardar en ARM</span>
            </button>
          </form>
        </div>

        {/* Columna Derecha: Interesados Reales en este Vehículo */}
        <div className="lg:col-span-8 bg-[#0F1117] border border-[#1F2337] rounded-2xl p-4 flex flex-col min-h-0 overflow-hidden">
          <div className="flex items-center justify-between mb-3 pb-3 border-b border-[#1F2337] shrink-0">
            <div className="flex items-center gap-2">
              <Users size={16} className="text-[#FACC15]" />
              <h4 className="text-sm font-black text-white">
                Prospectos Interesados ({leads.length})
              </h4>
            </div>
            <button
              type="button"
              onClick={fetchVehicleLeads}
              className="text-xs font-bold text-[#8B8FA8] hover:text-white cursor-pointer">
              Actualizar
            </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
            {loadingLeads ? (
              <div className="flex items-center justify-center py-12 text-[#8B8FA8] gap-2 text-xs">
                <Loader2 size={16} className="animate-spin text-[#FACC15]" />
                <span>Cargando interesados...</span>
              </div>
            ) : leads.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-14 text-center border border-dashed border-[#252A3D] rounded-xl">
                <Users size={28} className="text-[#555870] mb-2" />
                <p className="text-xs font-bold text-[#9CA3AF]">
                  Todavía no hay consultas registradas para este vehículo
                </p>
                <p className="text-[11px] text-[#6B7280] mt-1">
                  Registrá la primera consulta desde el formulario de la izquierda.
                </p>
              </div>
            ) : (
              leads.map(lead => {
                const waUrl = buildWhatsAppUrl(lead)
                const stageCfg = stageConfig[(lead.Etapa || 'SIN_RESPONDER') as LeadStage] || stageConfig['SIN_RESPONDER']
                return (
                  <div
                    key={lead.ID}
                    className="p-3.5 rounded-xl bg-[#0B0D13] border border-[#1F2337] hover:border-[#2A314A] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-black text-white">{lead.Nombre_Cliente}</span>
                        <span
                          className="text-[10px] font-bold px-2 py-0.5 rounded-full border"
                          style={{
                            color: stageCfg.color,
                            borderColor: `${stageCfg.color}40`,
                            background: `${stageCfg.color}15`,
                          }}>
                          {stageCfg.label}
                        </span>
                      </div>

                      {lead.Telefono && (
                        <p className="text-xs text-[#9CA3AF] flex items-center gap-1.5">
                          <Phone size={12} className="text-emerald-400" />
                          <span>{lead.Telefono}</span>
                        </p>
                      )}

                      {lead.Notas && (
                        <p className="text-xs text-[#CBD5E1] line-clamp-2">{lead.Notas}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      <select
                        value={lead.Etapa || 'SIN_RESPONDER'}
                        onChange={e => handleStageChange(lead.ID, e.target.value as LeadStage)}
                        className="bg-[#141824] border border-[#252A3D] rounded-lg px-2.5 py-1.5 text-xs font-bold text-white outline-none">
                        {STAGES.map(st => (
                          <option key={st} value={st}>
                            {stageConfig[st]?.label || st}
                          </option>
                        ))}
                      </select>

                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black bg-[#25D366] hover:bg-[#22C55E] text-black transition-all">
                          <MessageSquare size={13} />
                          <span>WhatsApp</span>
                        </a>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      </div>

      <CRMConnectionsModal
        isOpen={showConnectionsModal}
        onClose={() => setShowConnectionsModal(false)}
      />
    </div>,
    document.body
  )
}
