import { useEffect, useState, type ReactNode } from 'react'
import { audioUnlocked, unlockAudio } from '../lib/sound'
import { NavLink, useLocation } from 'react-router'
import { useAuth } from '../context/AuthContext'
import { useApp } from '../context/AppContext'
import { Icon, type IconName } from './Icon'
import { ConnectionBadge, OfflineBanner } from './ConnectionBadge'
import { ReadyNotifier } from './ReadyNotifier'
import { WebOrdersNotifier } from './WebOrders'

interface NavItem { to: string; label: string; icon: IconName; owner?: boolean }

export const NAV: NavItem[] = [
  { to: '/panel', label: 'Panel', icon: 'panel', owner: true },
  { to: '/caja', label: 'Caja', icon: 'caja' },
  { to: '/cocina', label: 'Cocina', icon: 'cocina' },
  { to: '/cierre', label: 'Cierre de caja', icon: 'cierre' },
  { to: '/menu', label: 'Menú', icon: 'menu', owner: true },
  { to: '/insumos', label: 'Insumos', icon: 'insumos', owner: true },
  { to: '/gastos', label: 'Gastos', icon: 'gastos', owner: true },
  { to: '/historial', label: 'Historial', icon: 'historial', owner: true },
  { to: '/ajustes', label: 'Ajustes', icon: 'ajustes' },
]

export function Layout({ children }: { children: ReactNode }) {
  const { isOwner, profile } = useAuth()
  const { settings } = useApp()
  const [moreOpen, setMoreOpen] = useState(false)
  // Los navegadores solo permiten sonidos después de un toque: lo aprovechamos para habilitarlos
  useEffect(() => {
    const onTouch = () => {
      if (!audioUnlocked()) void unlockAudio()
    }
    window.addEventListener('pointerdown', onTouch)
    return () => window.removeEventListener('pointerdown', onTouch)
  }, [])
  const loc = useLocation()
  const items = NAV.filter((n) => !n.owner || isOwner)
  const mainMobile = items.filter((n) => ['/panel', '/caja', '/cocina', '/cierre'].includes(n.to)).slice(0, 4)
  const rest = items.filter((n) => !mainMobile.includes(n))

  return (
    <div className="flex min-h-dvh">
      <ReadyNotifier />
      <WebOrdersNotifier />
      {/* Barra lateral (tablet) */}
      <aside className="sticky top-0 hidden h-dvh w-24 shrink-0 flex-col border-r border-line bg-surface md:flex xl:w-60">
        <div className="flex items-center gap-3 px-4 py-5">
          <img src="/icon.svg" alt="" className="h-10 w-10 shrink-0 rounded-xl" />
          <div className="hidden min-w-0 xl:block">
            <p className="truncate font-bold leading-tight">{settings.bar_name}</p>
            <p className="truncate text-sm text-ink-3">{profile?.full_name} · {isOwner ? 'Dueño' : 'Empleado'}</p>
          </div>
        </div>
        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-2 pb-4">
          {items.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              className={({ isActive }) =>
                `flex flex-col items-center gap-1 rounded-2xl px-2 py-3 text-xs font-semibold transition xl:flex-row xl:gap-3 xl:px-4 xl:text-base ${
                  isActive ? 'bg-accent text-accent-ink' : 'text-ink-2 active:bg-surface-2 hover:bg-surface-2'
                }`
              }
            >
              <Icon name={n.icon} className="h-6 w-6 shrink-0" />
              <span className="text-center leading-tight">{n.label}</span>
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-line bg-bg/90 px-4 py-2.5 backdrop-blur md:px-6">
          <div className="flex min-w-0 items-center gap-2.5 md:hidden">
            <img src="/icon.svg" alt="" className="h-9 w-9 rounded-lg" />
            <span className="truncate font-bold">{settings.bar_name}</span>
          </div>
          <p className="hidden truncate text-sm text-ink-3 md:block xl:hidden">{settings.bar_name} · {profile?.full_name}</p>
          <span className="hidden xl:block" />
          <ConnectionBadge />
        </header>
        <OfflineBanner />
        <main key={loc.pathname} className="flex-1 px-4 pb-28 pt-4 md:px-6 md:pb-8 md:pt-6">{children}</main>
      </div>

      {/* Barra inferior (celular) */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 grid border-t border-line bg-surface/95 backdrop-blur md:hidden" style={{ gridTemplateColumns: `repeat(${mainMobile.length + 1}, minmax(0,1fr))` }}>
        {mainMobile.map((n) => (
          <NavLink key={n.to} to={n.to} className={({ isActive }) => `flex flex-col items-center gap-1 py-2.5 text-xs font-semibold ${isActive ? 'text-accent' : 'text-ink-2'}`}>
            <Icon name={n.icon} className="h-6 w-6" />
            {n.label === 'Cierre de caja' ? 'Cierre' : n.label}
          </NavLink>
        ))}
        <button onClick={() => setMoreOpen(true)} className="flex flex-col items-center gap-1 py-2.5 text-xs font-semibold text-ink-2">
          <Icon name="more" className="h-6 w-6" /> Más
        </button>
      </nav>
      {moreOpen && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/60 md:hidden" onClick={() => setMoreOpen(false)}>
          <div className="safe-bottom w-full rounded-t-3xl border-t border-line bg-surface p-4" onClick={(e) => e.stopPropagation()}>
            <div className="grid grid-cols-3 gap-2">
              {rest.map((n) => (
                <NavLink key={n.to} to={n.to} onClick={() => setMoreOpen(false)} className="flex flex-col items-center gap-2 rounded-2xl bg-surface-2 px-2 py-4 text-sm font-semibold active:bg-surface-3">
                  <Icon name={n.icon} className="h-7 w-7 text-accent" />
                  {n.label}
                </NavLink>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
