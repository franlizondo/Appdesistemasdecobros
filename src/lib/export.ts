import type { Stats } from './stats'
import { dayLabel, dateTime, WEEKDAYS_SHORT } from './format'
import { EXPENSE_LABELS, KIND_LABELS, PAYMENT_LABELS, type Expense, type ExpenseCategory, type SalesLine } from './types'

type Cell = string | number | null

/** CSV listo para abrir en Excel en español (separador ";" y coma decimal). */
export function toCSV(rows: Cell[][]): string {
  const esc = (v: Cell) => {
    if (v === null || v === undefined) return ''
    if (typeof v === 'number') return String(Math.round(v * 100) / 100).replace('.', ',')
    const s = String(v)
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return '﻿' + rows.map((r) => r.map(esc).join(';')).join('\r\n')
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export function downloadCSV(rows: Cell[][], filename: string) {
  downloadBlob(new Blob([toCSV(rows)], { type: 'text/csv;charset=utf-8' }), filename)
}

export function salesDetailRows(lines: SalesLine[]): Cell[][] {
  return [
    ['Día', 'Pedido', 'Hora de cobro', 'Tipo', 'Mesa / cliente', 'Medio de pago', 'Producto', 'Categoría', 'Comida/Bebida', 'Cantidad', 'Precio unitario', 'Costo unitario', 'Venta', 'Costo', 'Ganancia'],
    ...lines.map((l) => [
      dayLabel(l.business_day), l.number, dateTime(l.closed_at), l.type,
      l.type === 'mesa' ? `Mesa ${l.table_number}` : l.customer_name ?? '',
      PAYMENT_LABELS[l.payment_method] ?? l.payment_method, l.product_name, l.category_name, KIND_LABELS[l.kind] ?? l.kind,
      Number(l.quantity), Number(l.unit_price), Number(l.unit_cost), Number(l.subtotal), Number(l.cost_total), Number(l.subtotal) - Number(l.cost_total),
    ]),
  ]
}

export function summaryRows(s: Stats, from: string, to: string): Cell[][] {
  return [
    ['Período', `${dayLabel(from)} al ${dayLabel(to)}`],
    ['Ventas totales', s.sales],
    ['Pedidos cobrados', s.orders],
    ['Ticket promedio', Math.round(s.avgTicket)],
    ['Promedio de venta por día trabajado', Math.round(s.avgPerDay)],
    ['Envíos cobrados (incluidos en ventas)', s.deliveryFees],
    ['Pedidos hechos por link', s.webOrders],
    ['Costo de lo vendido', s.cost],
    ['Ganancia bruta', s.gross],
    ['Margen promedio %', Math.round(s.grossPct * 10) / 10],
    ['Gastos del local', s.expenses],
    ['Ganancia neta', s.net],
    [],
    ['Medio de pago', 'Pedidos', 'Total'],
    ...s.byMethod.map((m) => [PAYMENT_LABELS[m.method], m.count, m.total]),
    [],
    ['Tipo', 'Ventas', 'Ganancia bruta'],
    ...s.byKind.map((k) => [KIND_LABELS[k.kind], k.sales, k.profit]),
  ]
}

export async function downloadExcel(opts: { s: Stats; from: string; to: string; lines: SalesLine[]; expenses: Expense[]; filename: string }) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  const { s, from, to, lines, expenses } = opts
  const bold = (rows: Cell[][]) =>
    rows.map((r, i) => r.map((v) => (i === 0 ? { value: v ?? '', fontWeight: 'bold' as const } : v === null ? null : { value: v })))
  const sheets = [
    { sheet: 'Resumen', data: summaryRows(s, from, to).map((r) => r.map((v) => (v === null || v === undefined ? null : { value: v }))), columns: [{ width: 36 }, { width: 16 }, { width: 16 }] },
    { sheet: 'Por día', data: bold([['Día', 'Pedidos', 'Ventas'], ...s.byDay.map((d) => [dayLabel(d.day), d.orders, d.sales])]), columns: [{ width: 14 }, { width: 10 }, { width: 14 }] },
    {
      sheet: 'Productos',
      data: bold([['Producto', 'Categoría', 'Cantidad', 'Ventas', 'Costo', 'Ganancia'], ...s.products.map((p) => [p.name, p.category, p.quantity, p.sales, p.cost, p.profit])]),
      columns: [{ width: 30 }, { width: 18 }, { width: 10 }, { width: 14 }, { width: 14 }, { width: 14 }],
    },
    { sheet: 'Categorías', data: bold([['Categoría', 'Cantidad', 'Ventas', 'Ganancia'], ...s.byCategory.map((c) => [c.name, c.quantity, c.sales, c.profit])]), columns: [{ width: 22 }, { width: 10 }, { width: 14 }, { width: 14 }] },
    { sheet: 'Días y horarios', data: bold([['Día de la semana', 'Pedidos', 'Ventas'], ...s.byWeekday.map((w) => [WEEKDAYS_SHORT[w.weekday], w.orders, w.sales]), [], ['Hora', 'Pedidos', 'Ventas'], ...s.byHour.map((h) => [`${String(h.hour).padStart(2, '0')}:00`, h.orders, h.sales])]), columns: [{ width: 18 }, { width: 10 }, { width: 14 }] },
    { sheet: 'Gastos', data: bold([['Fecha', 'Categoría', 'Descripción', 'Importe'], ...expenses.map((e) => [dayLabel(e.date), EXPENSE_LABELS[e.category as ExpenseCategory] ?? e.category, e.description ?? '', Number(e.amount)])]), columns: [{ width: 12 }, { width: 14 }, { width: 30 }, { width: 14 }] },
    { sheet: 'Detalle de ventas', data: bold(salesDetailRows(lines)), columns: Array(15).fill({ width: 14 }) },
  ]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const blob = await writeXlsxFile(sheets as any).toBlob()
  downloadBlob(blob, opts.filename)
}
