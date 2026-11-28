import { useApp } from '../context/AppContext'
import { Icon } from './Icon'

export function ConnectionBadge({ compact = false }: { compact?: boolean }) {
  const { online, pendingCount } = useApp()
  if (online && pendingCount === 0) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-3 py-1.5 text-sm font-semibold text-success" title="Conectado">
        <span className="h-2.5 w-2.5 rounded-full bg-success" />
        {!compact && 'En línea'}
      </span>
    )
  }
  if (online) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-warn-soft px-3 py-1.5 text-sm font-semibold text-warn">
        <Icon name="refresh" className="h-4 w-4 animate-spin" /> Enviando {pendingCount}
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-danger px-3 py-1.5 text-sm font-bold text-white">
      <Icon name="wifiOff" className="h-4 w-4" /> {compact ? '' : 'Sin internet'}
      {pendingCount > 0 && ` · ${pendingCount} sin enviar`}
    </span>
  )
}

/** Franja de aviso grande cuando no hay conexión. */
export function OfflineBanner() {
  const { online, pendingCount } = useApp()
  if (online) return null
  return (
    <div className="flex items-center justify-center gap-3 bg-danger px-4 py-2.5 text-center font-semibold text-white">
      <Icon name="wifiOff" className="h-5 w-5 shrink-0" />
      <span>
        Sin conexión a internet. Podés seguir cargando pedidos: se guardan en este dispositivo y se envían solos cuando vuelva la conexión.
        {pendingCount > 0 && ` (${pendingCount} pendiente${pendingCount === 1 ? '' : 's'})`}
      </span>
    </div>
  )
}
