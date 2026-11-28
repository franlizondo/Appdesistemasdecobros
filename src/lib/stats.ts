/** Cálculos de estadísticas (funciones puras, se prueban con `npm test`). */
import { arParts } from './dates'
import { addDays } from './dates'
import type { Category, CategoryKind, Expense, PaymentMethod, Product, SalesLine } from './types'
import { PAYMENT_METHODS } from './types'

export interface ClosedOrder {
  id: string
  business_day: string
  total: number
  payment_method: PaymentMethod | null
  opened_at: string
  delivery_fee?: number
  source?: string
}

export interface ProductStat {
  key: string
  name: string
  category: string
  quantity: number
  sales: number
  cost: number
  profit: number
}

export interface Stats {
  sales: number
  orders: number
  cost: number
  gross: number
  grossPct: number
  expenses: number
  net: number
  avgTicket: number
  daysWithSales: number
  avgPerDay: number
  units: number
  deliveryFees: number
  webOrders: number
  byMethod: { method: PaymentMethod; total: number; count: number }[]
  byKind: { kind: CategoryKind; sales: number; profit: number }[]
  byCategory: { name: string; sales: number; profit: number; quantity: number }[]
  byDay: { day: string; sales: number; orders: number }[]
  byWeekday: { weekday: number; sales: number; orders: number; days: number }[]
  byHour: { hour: number; sales: number; orders: number }[]
  products: ProductStat[]
  leastSold: ProductStat[]
  expensesByCategory: { category: string; total: number }[]
}

export function computeStats(input: {
  from: string
  to: string
  orders: ClosedOrder[]
  lines: SalesLine[]
  expenses: Expense[]
  products?: Product[]
  categories?: Category[]
}): Stats {
  const { from, to, orders, lines, expenses } = input
  const sales = orders.reduce((s, o) => s + Number(o.total), 0)
  const cost = lines.reduce((s, l) => s + Number(l.cost_total), 0)
  const gross = sales - cost
  const exp = expenses.reduce((s, e) => s + Number(e.amount), 0)
  const units = lines.reduce((s, l) => s + Number(l.quantity), 0)

  const byMethod = PAYMENT_METHODS.map((m) => {
    const list = orders.filter((o) => o.payment_method === m)
    return { method: m, total: list.reduce((s, o) => s + Number(o.total), 0), count: list.length }
  })

  const kinds: CategoryKind[] = ['comida', 'bebida', 'otro']
  const byKind = kinds
    .map((k) => {
      const ls = lines.filter((l) => l.kind === k)
      const s = ls.reduce((a, l) => a + Number(l.subtotal), 0)
      return { kind: k, sales: s, profit: s - ls.reduce((a, l) => a + Number(l.cost_total), 0) }
    })
    .filter((k) => k.kind !== 'otro' || k.sales > 0)

  const catMap = new Map<string, { name: string; sales: number; profit: number; quantity: number }>()
  for (const l of lines) {
    const c = catMap.get(l.category_name) ?? { name: l.category_name, sales: 0, profit: 0, quantity: 0 }
    c.sales += Number(l.subtotal)
    c.profit += Number(l.subtotal) - Number(l.cost_total)
    c.quantity += Number(l.quantity)
    catMap.set(l.category_name, c)
  }
  const byCategory = [...catMap.values()].sort((a, b) => b.sales - a.sales)

  // Por día (todos los días del período, aunque no haya ventas)
  const dayMap = new Map<string, { sales: number; orders: number }>()
  for (let d = from; d <= to; d = addDays(d, 1)) dayMap.set(d, { sales: 0, orders: 0 })
  for (const o of orders) {
    const d = dayMap.get(o.business_day) ?? { sales: 0, orders: 0 }
    d.sales += Number(o.total)
    d.orders += 1
    dayMap.set(o.business_day, d)
  }
  const byDay = [...dayMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, v]) => ({ day, ...v }))
  const daysWithSales = byDay.filter((d) => d.orders > 0).length

  // Día de la semana (según el día de trabajo) y hora (en que se abrió el pedido)
  const byWeekday = [1, 2, 3, 4, 5, 6, 0].map((w) => ({ weekday: w, sales: 0, orders: 0, days: 0 }))
  for (const d of byDay) {
    const w = new Date(`${d.day}T12:00:00Z`).getUTCDay()
    const row = byWeekday.find((x) => x.weekday === w)!
    row.sales += d.sales
    row.orders += d.orders
    if (d.orders) row.days += 1
  }
  const hours = new Map<number, { sales: number; orders: number }>()
  for (const o of orders) {
    const h = arParts(new Date(o.opened_at)).hour
    const v = hours.get(h) ?? { sales: 0, orders: 0 }
    v.sales += Number(o.total)
    v.orders += 1
    hours.set(h, v)
  }
  // Orden de un día de bar: desde la mañana hasta la madrugada
  const hourOrder = [...Array(24).keys()].map((i) => (i + 6) % 24)
  const used = hourOrder.filter((h) => hours.has(h))
  const first = used.length ? hourOrder.indexOf(used[0]) : 0
  const last = used.length ? hourOrder.indexOf(used[used.length - 1]) : -1
  const byHour = hourOrder.slice(first, last + 1).map((h) => ({ hour: h, ...(hours.get(h) ?? { sales: 0, orders: 0 }) }))

  // Productos
  const pMap = new Map<string, ProductStat>()
  for (const l of lines) {
    const key = l.product_id ?? `nombre:${l.product_name}`
    const p = pMap.get(key) ?? { key, name: l.product_name, category: l.category_name, quantity: 0, sales: 0, cost: 0, profit: 0 }
    p.quantity += Number(l.quantity)
    p.sales += Number(l.subtotal)
    p.cost += Number(l.cost_total)
    p.profit = p.sales - p.cost
    pMap.set(key, p)
  }
  const catName = new Map((input.categories ?? []).map((c) => [c.id, c.name]))
  for (const pr of input.products ?? []) {
    if (pr.active && !pMap.has(pr.id)) {
      pMap.set(pr.id, { key: pr.id, name: pr.name, category: catName.get(pr.category_id) ?? '', quantity: 0, sales: 0, cost: 0, profit: 0 })
    }
  }
  const products = [...pMap.values()].sort((a, b) => b.quantity - a.quantity || b.sales - a.sales)
  const activeIds = new Set((input.products ?? []).filter((p) => p.active).map((p) => p.id))
  const leastSold = [...pMap.values()]
    .filter((p) => !input.products || activeIds.has(p.key))
    .sort((a, b) => a.quantity - b.quantity || a.sales - b.sales)
    .slice(0, 10)

  const expMap = new Map<string, number>()
  for (const e of expenses) expMap.set(e.category, (expMap.get(e.category) ?? 0) + Number(e.amount))

  return {
    sales,
    orders: orders.length,
    cost,
    gross,
    grossPct: sales > 0 ? (gross / sales) * 100 : 0,
    expenses: exp,
    net: gross - exp,
    avgTicket: orders.length ? sales / orders.length : 0,
    daysWithSales,
    avgPerDay: daysWithSales ? sales / daysWithSales : 0,
    units,
    deliveryFees: orders.reduce((s, o) => s + Number(o.delivery_fee ?? 0), 0),
    webOrders: orders.filter((o) => o.source === 'web').length,
    byMethod,
    byKind,
    byCategory,
    byDay,
    byWeekday,
    byHour,
    products,
    leastSold,
    expensesByCategory: [...expMap.entries()].map(([category, total]) => ({ category, total })).sort((a, b) => b.total - a.total),
  }
}

/** Variación porcentual contra el período anterior (null si no hay base). */
export function delta(current: number, previous: number): number | null {
  if (!previous) return null
  return ((current - previous) / Math.abs(previous)) * 100
}
