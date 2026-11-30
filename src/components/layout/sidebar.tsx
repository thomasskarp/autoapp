'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import {
  Car, Users,
  Settings, LogOut, Zap
} from 'lucide-react'

import { useInfoPrice } from '@/context/info-price-context'

const navItems = [
  { href: '/stock', icon: Car,   label: 'Stock', matchPrefixes: ['/stock'] },
  { href: '/arm',   icon: Users, label: 'ARM',   matchPrefixes: ['/arm', '/crm'] },
]

import { useSyncExternalStore } from 'react'

const emptySubscribe = () => () => {}

export function Sidebar() {
  const pathname = usePathname()
  const { showInfoPrice, toggleInfoPrice } = useInfoPrice()
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false)

  const handleLogout = async () => {
    try {
      const supabase = createClient()
      await supabase.auth.signOut().catch(() => {})
      await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {})
    } finally {
      window.location.href = '/login'
    }
  }

  // To prevent hydration error, render a placeholder with same layout before mount
  const isInfoActive = mounted ? showInfoPrice : false;

  return (
    <>
      {/* ─── DESKTOP SIDEBAR (Visible only on web / desktop >= 768px) ─── */}
      <aside
        suppressHydrationWarning
        className="hidden md:flex fixed left-0 top-0 h-full z-50 flex-col items-center py-4 gap-1"
        style={{
          width: '64px',
          background: '#0D0F16',
          borderRight: '1px solid #1F2337',
        }}>

        {/* Interruptor de Precio Info (Botón Rayo Amarillo) */}
        <button
          onClick={toggleInfoPrice}
          title={isInfoActive ? "Precio Info: ACTIVADO (Haz clic para ocultar)" : "Precio Info: DESACTIVADO (Haz clic para mostrar)"}
          className="mb-4 flex items-center justify-center w-10 h-10 rounded-xl transition-all hover:scale-105 active:scale-95 group relative"
          style={{
            background: isInfoActive ? 'linear-gradient(135deg, #FACC15, #EAB308)' : '#1A1D28',
            border: isInfoActive ? 'none' : '1px solid #2A2F45',
            boxShadow: isInfoActive ? '0 0 20px #FACC1540' : 'none',
            cursor: 'pointer'
          }}>
          <Zap size={18} fill={isInfoActive ? '#000000' : 'none'} color={isInfoActive ? '#000000' : '#A0A5BD'} />
          
          {/* Tooltip */}
          <span className="absolute left-full ml-3 px-2.5 py-1 rounded text-xs font-bold whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-50 shadow-xl"
            style={{ background: '#1A1D28', color: isInfoActive ? '#FACC15' : '#9CA3AF', border: '1px solid #2A2F45' }}>
            {isInfoActive ? '⚡ Precio Info: MOSTRANDO' : '👁️ Precio Info: OCULTO'}
          </span>
        </button>

        {/* Nav */}
        <nav className="flex flex-col gap-1 flex-1 w-full px-2">
          {navItems.map(({ href, icon: Icon, label, matchPrefixes }) => {
            const isActive = matchPrefixes.some(p => pathname.startsWith(p))
            return (
              <Link key={href} href={href}
                title={label}
                prefetch={true}
                className="group relative flex items-center justify-center w-full h-10 rounded-lg transition-all duration-200"
                style={{
                  background: isActive ? '#FACC1520' : 'transparent',
                  color: isActive ? '#FACC15' : '#555870',
                }}>
                {isActive && (
                  <span className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-5 rounded-r"
                    style={{ background: '#FACC15' }} />
                )}
                <Icon size={20} />
                {/* Tooltip */}
                <span className="absolute left-full ml-2 px-2 py-1 rounded text-xs font-medium whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-50"
                  style={{ background: '#1A1D28', color: '#E8EAED', border: '1px solid #2A2F45' }}>
                  {label}
                </span>
              </Link>
            )
          })}
        </nav>

        {/* Bottom */}
        <div className="flex flex-col gap-1 w-full px-2">
          {(() => {
            const isConfigActive = pathname.startsWith('/configuracion')
            return (
              <Link href="/configuracion" title="Configuración" prefetch={true}
                className="group relative flex items-center justify-center w-full h-10 rounded-lg transition-all"
                style={{
                  background: isConfigActive ? '#FACC1520' : 'transparent',
                  color: isConfigActive ? '#FACC15' : '#555870',
                }}>
                {isConfigActive && (
                  <span className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-5 rounded-r"
                    style={{ background: '#FACC15' }} />
                )}
                <Settings size={20} />
                <span className="absolute left-full ml-2 px-2 py-1 rounded text-xs font-medium whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-50"
                  style={{ background: '#1A1D28', color: '#E8EAED', border: '1px solid #2A2F45' }}>
                  Configuración
                </span>
              </Link>
            )
          })()}

          <button onClick={handleLogout} title="Cerrar sesión"
            className="group relative flex items-center justify-center w-full h-10 rounded-lg transition-all"
            style={{ color: '#555870', background: 'none', border: 'none', cursor: 'pointer' }}>
            <LogOut size={18} />
            <span className="absolute left-full ml-2 px-2 py-1 rounded text-xs font-medium whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-50"
              style={{ background: '#1A1D28', color: '#EF4444', border: '1px solid #2A2F45' }}>
              Cerrar sesión
            </span>
          </button>
        </div>
      </aside>

      {/* ─── MOBILE BOTTOM BAR (Visible only on phone / mobile < 768px) ─── */}
      <nav
        suppressHydrationWarning
        className="md:hidden fixed bottom-0 left-0 right-0 h-16 z-50 flex items-center justify-around px-2 backdrop-blur-xl shadow-2xl"
        style={{
          background: '#0D0F16f2',
          borderTop: '1px solid #1F2337',
        }}>
        {/* Stock */}
        {(() => {
          const isStockActive = pathname.startsWith('/stock') || pathname === '/'
          return (
            <Link
              href="/stock"
              prefetch={true}
              className="flex flex-col items-center justify-center gap-1 py-1 px-3 rounded-xl transition-all"
              style={{
                color: isStockActive ? '#FACC15' : '#8B8FA8',
                background: isStockActive ? '#FACC1515' : 'transparent',
              }}>
              <Car size={19} />
              <span className="text-[10px] font-bold tracking-tight">Stock</span>
            </Link>
          )
        })()}

        {/* ARM */}
        {(() => {
          const isCrmActive = pathname.startsWith('/arm') || pathname.startsWith('/crm')
          return (
            <Link
              href="/arm"
              prefetch={true}
              className="flex flex-col items-center justify-center gap-1 py-1 px-3 rounded-xl transition-all"
              style={{
                color: isCrmActive ? '#FACC15' : '#8B8FA8',
                background: isCrmActive ? '#FACC1515' : 'transparent',
              }}>
              <Users size={19} />
              <span className="text-[10px] font-bold tracking-tight">ARM</span>
            </Link>
          )
        })()}

        {/* Rayo InfoAuto */}
        <button
          onClick={toggleInfoPrice}
          title="Alternar visibilidad de Precio Info"
          className="flex flex-col items-center justify-center gap-1 py-1 px-3 rounded-xl transition-all active:scale-95"
          style={{
            color: isInfoActive ? '#FACC15' : '#8B8FA8',
            background: isInfoActive ? '#FACC1520' : 'transparent',
            border: 'none',
            cursor: 'pointer'
          }}>
          <Zap size={19} fill={isInfoActive ? '#FACC15' : 'none'} />
          <span className="text-[10px] font-bold tracking-tight">Info</span>
        </button>

        {/* Configuración */}
        {(() => {
          const isConfigActive = pathname.startsWith('/configuracion')
          return (
            <Link
              href="/configuracion"
              prefetch={true}
              className="flex flex-col items-center justify-center gap-1 py-1 px-3 rounded-xl transition-all"
              style={{
                color: isConfigActive ? '#FACC15' : '#8B8FA8',
                background: isConfigActive ? '#FACC1515' : 'transparent',
              }}>
              <Settings size={19} />
              <span className="text-[10px] font-bold tracking-tight">Ajustes</span>
            </Link>
          )
        })()}

        {/* Cerrar sesión */}
        <button
          onClick={handleLogout}
          title="Cerrar sesión"
          className="flex flex-col items-center justify-center gap-1 py-1 px-3 rounded-xl transition-all active:scale-95"
          style={{
            color: '#EF4444',
            background: 'transparent',
            border: 'none',
            cursor: 'pointer'
          }}>
          <LogOut size={19} />
          <span className="text-[10px] font-bold tracking-tight">Salir</span>
        </button>
      </nav>
    </>
  )
}
