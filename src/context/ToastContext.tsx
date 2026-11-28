import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'

export type ToastType = 'success' | 'error' | 'warning' | 'info' | 'ready'

export interface Toast {
  id: number
  type: ToastType
  title: string
  message?: string
  action?: { label: string; onClick: () => void }
  duration?: number
}

interface ToastApi {
  toast: (t: Omit<Toast, 'id'>) => void
  dismiss: (id: number) => void
}

const Ctx = createContext<ToastApi | null>(null)
let nextId = 1

const STYLES: Record<ToastType, string> = {
  success: 'border-success/60 bg-success-soft',
  error: 'border-danger/60 bg-danger-soft',
  warning: 'border-warn/60 bg-warn-soft',
  info: 'border-info/60 bg-info-soft',
  ready: 'border-success bg-success-soft ring-2 ring-success/50',
}
const ICONS: Record<ToastType, string> = { success: '✓', error: '!', warning: '!', info: 'i', ready: '🔔' }

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), [])
  const toast = useCallback(
    (t: Omit<Toast, 'id'>) => {
      const id = nextId++
      setToasts((list) => [...list.slice(-3), { ...t, id }])
      const ms = t.duration ?? (t.type === 'error' || t.type === 'warning' || t.action ? 8000 : 3500)
      if (ms > 0) setTimeout(() => dismiss(id), ms)
    },
    [dismiss],
  )
  const api = useMemo(() => ({ toast, dismiss }), [toast, dismiss])
  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-2 z-[100] flex flex-col items-center gap-2 px-3 sm:top-4">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-2xl border px-4 py-3 shadow-2xl backdrop-blur animate-toast ${STYLES[t.type]}`}
          >
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-black/30 text-sm font-bold">
              {ICONS[t.type]}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold leading-snug">{t.title}</p>
              {t.message && <p className="mt-0.5 text-sm text-ink-2">{t.message}</p>}
              {t.action && (
                <button
                  className="mt-2 rounded-lg bg-white/15 px-3 py-1.5 text-sm font-semibold active:bg-white/25"
                  onClick={() => {
                    t.action!.onClick()
                    dismiss(t.id)
                  }}
                >
                  {t.action.label}
                </button>
              )}
            </div>
            <button aria-label="Cerrar" className="-mr-1 px-2 text-xl leading-none text-ink-2" onClick={() => dismiss(t.id)}>
              ×
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}

export function useToast() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useToast fuera de ToastProvider')
  return v.toast
}
