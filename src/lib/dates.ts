import { TZ } from './format'

const partsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short',
})

/** Fecha y hora "de reloj" en Argentina para un instante. */
export function arParts(d: Date) {
  const p: Record<string, string> = {}
  for (const part of partsFmt.formatToParts(d)) p[part.type] = part.value
  const weekdayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    hour: Number(p.hour) % 24,
    minute: Number(p.minute),
    weekday: weekdayMap[p.weekday] ?? 0,
  }
}

/** Día de trabajo: si el bar cierra de madrugada, antes de la hora de corte cuenta para el día anterior. */
export function businessDay(d: Date, cutoffHour: number): string {
  return arParts(new Date(d.getTime() - cutoffHour * 3600_000)).date
}

export function addDays(isoDay: string, n: number): string {
  const d = new Date(`${isoDay}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / 86400_000) + 1
}

export function weekdayOf(isoDay: string): number {
  return new Date(`${isoDay}T12:00:00Z`).getUTCDay()
}

export function startOfWeek(isoDay: string): string {
  const wd = weekdayOf(isoDay) // lunes como inicio
  return addDays(isoDay, -((wd + 6) % 7))
}

export function startOfMonth(isoDay: string): string {
  return `${isoDay.slice(0, 7)}-01`
}

export function endOfMonth(isoDay: string): string {
  const [y, m] = isoDay.split('-').map(Number)
  const d = new Date(Date.UTC(y, m, 0, 12))
  return d.toISOString().slice(0, 10)
}

export type PeriodKey = 'hoy' | 'semana' | 'mes' | 'mes_anterior' | 'rango'

export interface Period {
  key: PeriodKey
  from: string
  to: string
  label: string
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export function monthName(isoDay: string): string {
  return MONTHS[Number(isoDay.slice(5, 7)) - 1]
}

export function makePeriod(key: PeriodKey, today: string, custom?: { from: string; to: string }): Period {
  switch (key) {
    case 'hoy':
      return { key, from: today, to: today, label: 'Hoy' }
    case 'semana':
      return { key, from: startOfWeek(today), to: today, label: 'Esta semana' }
    case 'mes':
      return { key, from: startOfMonth(today), to: today, label: `Este mes (${monthName(today)})` }
    case 'mes_anterior': {
      const prev = addDays(startOfMonth(today), -1)
      return { key, from: startOfMonth(prev), to: prev, label: `Mes anterior (${monthName(prev)})` }
    }
    case 'rango': {
      const from = custom?.from ?? today
      const to = custom?.to ?? today
      return from <= to ? { key, from, to, label: 'Rango elegido' } : { key, from: to, to: from, label: 'Rango elegido' }
    }
  }
}

/** Período anterior para comparar: mes contra mes anterior; si no, el mismo largo justo antes. */
export function previousPeriod(p: Period): { from: string; to: string; label: string } {
  if (p.key === 'mes' || p.key === 'mes_anterior') {
    const prevMonthEnd = addDays(startOfMonth(p.from), -1)
    const from = startOfMonth(prevMonthEnd)
    // Mismo tramo de días (si estamos a día 10, comparamos con el 1 al 10 del mes anterior)
    const len = daysBetween(p.from, p.to)
    const end = p.key === 'mes' ? addDays(from, Math.min(len, daysBetween(from, prevMonthEnd)) - 1) : prevMonthEnd
    return { from, to: end, label: `${monthName(from)}` }
  }
  if (p.key === 'semana') {
    const len = daysBetween(p.from, p.to)
    const from = addDays(p.from, -7)
    return { from, to: addDays(from, len - 1), label: 'semana anterior' }
  }
  if (p.key === 'hoy') {
    const from = addDays(p.from, -7)
    return { from, to: from, label: 'mismo día de la semana pasada' }
  }
  const len = daysBetween(p.from, p.to)
  return { from: addDays(p.from, -len), to: addDays(p.from, -1), label: 'período anterior' }
}
