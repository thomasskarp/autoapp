import { Sidebar } from '@/components/layout/sidebar'

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen bg-[#08090E]" suppressHydrationWarning>
      <Sidebar />
      <main className="flex-1 flex flex-col min-w-0 overflow-y-auto md:ml-16 pb-20 md:pb-0">
        {children}
      </main>
    </div>
  )
}
