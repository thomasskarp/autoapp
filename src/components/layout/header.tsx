'use client'

import { Bell, ChevronDown, Building2 } from 'lucide-react'

interface HeaderProps {
  title: string
  subtitle?: string
  agencyName?: string
  userEmail?: string
  titleAddon?: React.ReactNode
  titleExtra?: React.ReactNode
  actions?: React.ReactNode
}

export function Header({ title, subtitle, agencyName, titleAddon, titleExtra, actions }: HeaderProps) {
  return (
    <header className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 sm:px-6 py-3.5 sm:py-4"
      style={{ borderBottom: '1px solid #1F2337', background: '#0F1117' }}>

      {/* Title + Reserved Agency Name Slot (Centered on phone, Left-aligned on web) */}
      <div className="flex items-center justify-center sm:justify-start gap-2.5 sm:gap-3 w-full sm:w-auto text-center sm:text-left flex-wrap">
        <h1 className="text-xl sm:text-2xl font-black tracking-tight" style={{ color: '#FFFFFF' }}>{title}</h1>
        {titleAddon}
        {titleExtra}
        {agencyName ? (
          <span className="text-xs sm:text-sm font-extrabold px-3 py-1 rounded-lg bg-[#1A1D28] border border-[#2A2F45] text-[#FACC15] tracking-wide">
            {agencyName}
          </span>
        ) : (
          /* Reserved slot for agency name configured with login & permissions */
          <span id="agency-name-badge" className="hidden text-xs sm:text-sm font-extrabold px-3 py-1 rounded-lg bg-[#1A1D28] border border-[#2A2F45] text-[#FACC15] tracking-wide" />
        )}
        {subtitle && <span className="text-xs sm:text-sm font-semibold text-[#9CA3AF]">{subtitle}</span>}
      </div>

      {/* Actions (Centered on phone, Right-aligned on web) */}
      {actions && (
        <div className="flex items-center justify-center sm:justify-end gap-2.5 sm:gap-3 w-full sm:w-auto flex-wrap">
          {actions}
        </div>
      )}
    </header>
  )
}
