export const TZ = 'America/Argentina/Buenos_Aires'

const moneyFmt = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
const intFmt = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })

/** $ 12.500 */
export function money(n: number | null | undefined): string {
  const v = Number(n ?? 0)
  const s = moneyFmt.format(Math.abs(v))
  return `${v < 0 ? '-' : ''}$ ${s}`
}

/** 12.500 (sin signo $) */
export function num(n: number | null | undefined, decimals = 0): string {
  if (decimals === 0) return intFmt.format(Number(n ?? 0))
  return new Intl.NumberFormat('es-AR', { maximumFractionDigits: decimals }).format(Number(n ?? 0))
}

export function pct(n: number | null | undefined, decimals = 1): string {
  if (n == null || !isFinite(n)) return '—'
  return `${new Intl.NumberFormat('es-AR', { maximumFractionDigits: decimals, minimumFractionDigits: 0 }).format(n)} %`
}

/**
 * Convierte lo que escribe el usuario en un número.
 * Acepta "12500", "12.500", "12.500,50", "$ 12.500", "0,15", "0.15".
 */
export function parseAmount(input: string): number | null {
  let s = (input ?? '').toString().trim().replace(/\$|\s/g, '')
  if (!s) return null
  const hasComma = s.includes(',')
  if (hasComma) {
    s = s.replace(/\./g, '').replace(',', '.')
  } else {
    // "12.500" → miles; "0.15" o "1.5" → decimal
    const parts = s.split('.')
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0] !== '0')) {
      s = s.replace(/\./g, '')
    }
  }
  const n = Number(s)
  return isFinite(n) ? n : null
}

const dateTimeFmt = new Intl.DateTimeFormat('es-AR', {
  timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
})
const timeFmt = new Intl.DateTimeFormat('es-AR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false })

export function dateTime(iso: string | Date): string {
  return dateTimeFmt.format(typeof iso === 'string' ? new Date(iso) : iso).replace(',', '')
}
export function time(iso: string | Date): string {
  return timeFmt.format(typeof iso === 'string' ? new Date(iso) : iso)
}

/** "2026-11-28" → "28/11/2026" */
export function dayLabel(isoDay: string): string {
  const [y, m, d] = isoDay.split('-')
  return `${d}/${m}/${y}`
}

const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
export const WEEKDAYS_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']

export function dayLabelLong(isoDay: string): string {
  const d = new Date(`${isoDay}T12:00:00Z`)
  return `${WEEKDAYS[d.getUTCDay()]} ${dayLabel(isoDay)}`
}

/** Minutos y segundos transcurridos: "12:05" o "1 h 03" */
export function elapsed(fromIso: string, now = Date.now()): string {
  const secs = Math.max(0, Math.floor((now - new Date(fromIso).getTime()) / 1000))
  const m = Math.floor(secs / 60)
  const s = secs % 60
  if (m >= 60) return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

export function minutesSince(fromIso: string, now = Date.now()): number {
  return (now - new Date(fromIso).getTime()) / 60000
}
