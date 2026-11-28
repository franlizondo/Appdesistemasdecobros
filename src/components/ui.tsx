import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Icon, type IconName } from './Icon'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success'
type Size = 'md' | 'lg' | 'xl'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent text-accent-ink active:bg-accent-strong shadow-lg shadow-accent/10',
  secondary: 'bg-surface-3 text-ink border border-line active:bg-line',
  ghost: 'bg-transparent text-ink-2 active:bg-surface-2',
  danger: 'bg-danger text-white active:brightness-110',
  success: 'bg-success text-[#03210f] active:brightness-110',
}
const SIZES: Record<Size, string> = {
  md: 'min-h-12 px-4 text-base rounded-xl gap-2',
  lg: 'min-h-14 px-5 text-lg rounded-2xl gap-2.5',
  xl: 'min-h-16 px-6 text-xl rounded-2xl gap-3',
}

export function Button({
  variant = 'primary', size = 'md', icon, loading, className = '', children, disabled, ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; icon?: IconName; loading?: boolean }) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={`inline-flex select-none items-center justify-center font-semibold transition active:scale-[0.98] disabled:opacity-45 disabled:active:scale-100 ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
    >
      {loading ? <Spinner className="h-5 w-5" /> : icon ? <Icon name={icon} className={size === 'md' ? 'h-5 w-5' : 'h-6 w-6'} /> : null}
      {children}
    </button>
  )
}

export function IconButton({
  icon, label, className = '', variant = 'secondary', ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string; variant?: Variant }) {
  return (
    <button
      {...rest}
      aria-label={label}
      title={label}
      className={`inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl transition active:scale-95 disabled:opacity-40 ${VARIANTS[variant]} ${className}`}
    >
      <Icon name={icon} className="h-5 w-5" />
    </button>
  )
}

export function Spinner({ className = 'h-6 w-6' }: { className?: string }) {
  return <span className={`inline-block animate-spin rounded-full border-[3px] border-current border-t-transparent ${className}`} />
}

export function Loading({ text = 'Cargando…' }: { text?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-ink-2">
      <Spinner /> {text}
    </div>
  )
}

export function Empty({ icon, title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line px-6 py-14 text-center">
      {icon && <Icon name={icon} className="h-10 w-10 text-ink-3" />}
      <p className="text-lg font-semibold">{title}</p>
      {children && <div className="max-w-md text-ink-2">{children}</div>}
    </div>
  )
}

export function Badge({ tone = 'neutral', children, className = '' }: { tone?: 'neutral' | 'accent' | 'success' | 'danger' | 'warn' | 'info'; children: ReactNode; className?: string }) {
  const t = {
    neutral: 'bg-surface-3 text-ink-2',
    accent: 'bg-accent-soft text-accent',
    success: 'bg-success-soft text-success',
    danger: 'bg-danger-soft text-danger',
    warn: 'bg-warn-soft text-warn',
    info: 'bg-info-soft text-info',
  }[tone]
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-sm font-semibold ${t} ${className}`}>{children}</span>
}

export function Modal({
  open, onClose, title, children, footer, wide = false,
}: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        className={`flex max-h-[94dvh] w-full flex-col rounded-t-3xl border border-line bg-surface shadow-2xl animate-pop sm:rounded-3xl ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <h2 className="text-xl font-bold">{title}</h2>
          <IconButton icon="x" label="Cerrar" variant="ghost" onClick={onClose} />
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="safe-bottom flex flex-wrap justify-end gap-3 border-t border-line px-5 py-4">{footer}</div>}
      </div>
    </div>
  )
}

export function Toggle({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 rounded-2xl border border-line bg-surface-2 px-4 py-3 text-left active:bg-surface-3 disabled:opacity-50"
    >
      <span>
        <span className="block text-base font-semibold">{label}</span>
        {description && <span className="mt-0.5 block text-sm text-ink-2">{description}</span>}
      </span>
      <span className={`relative h-8 w-14 shrink-0 rounded-full transition ${checked ? 'bg-success' : 'bg-surface-3 border border-line'}`}>
        <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${checked ? 'left-7' : 'left-1'}`} />
      </span>
    </button>
  )
}

export function Segmented<T extends string>({ value, onChange, options, className = '' }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; className?: string }) {
  return (
    <div className={`grid gap-1 rounded-2xl border border-line bg-surface-2 p-1 ${className}`} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`flex min-h-12 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-2 text-base font-semibold transition ${value === o.value ? 'bg-accent text-accent-ink shadow' : 'text-ink-2 active:bg-surface-3'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-sm text-ink-3">{hint}</span>}
    </label>
  )
}

/** Diálogo para pedir un motivo (anulaciones). */
export function ReasonDialog({
  open, title, description, confirmLabel = 'Anular', suggestions = [], onCancel, onConfirm,
}: { open: boolean; title: string; description?: ReactNode; confirmLabel?: string; suggestions?: string[]; onCancel: () => void; onConfirm: (reason: string) => Promise<void> | void }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (open) {
      setReason('')
      setTimeout(() => ref.current?.focus(), 50)
    }
  }, [open])
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      footer={
        <>
          <Button variant="secondary" size="lg" onClick={onCancel}>Volver</Button>
          <Button
            variant="danger"
            size="lg"
            disabled={!reason.trim()}
            loading={busy}
            onClick={async () => {
              setBusy(true)
              try { await onConfirm(reason.trim()) } finally { setBusy(false) }
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {description && <div className="mb-4 text-ink-2">{description}</div>}
      <span className="label">Motivo (obligatorio)</span>
      <textarea ref={ref} className="input h-24 py-3" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ej.: se cargó por error" />
      {suggestions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <button key={s} type="button" className="chip min-h-10 px-4 text-sm" onClick={() => setReason(s)}>{s}</button>
          ))}
        </div>
      )}
    </Modal>
  )
}

export function ConfirmDialog({
  open, title, children, confirmLabel = 'Confirmar', danger, onCancel, onConfirm,
}: { open: boolean; title: string; children?: ReactNode; confirmLabel?: string; danger?: boolean; onCancel: () => void; onConfirm: () => Promise<void> | void }) {
  const [busy, setBusy] = useState(false)
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      footer={
        <>
          <Button variant="secondary" size="lg" onClick={onCancel}>Cancelar</Button>
          <Button variant={danger ? 'danger' : 'primary'} size="lg" loading={busy} onClick={async () => { setBusy(true); try { await onConfirm() } finally { setBusy(false) } }}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-ink-2">{children}</div>
    </Modal>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-ink-2">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}
