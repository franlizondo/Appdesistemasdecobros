import type { Order, OrderItem, Ticket } from './types'
import { orderLabel } from './printer'

export { orderLabel }

export function labelOf(o: Pick<Order, 'type' | 'table_number' | 'customer_name'>) {
  return orderLabel(o.type, o.table_number, o.customer_name)
}

export const TICKET_STATUS: Record<Ticket['status'], { label: string; tone: 'warn' | 'info' | 'success' | 'neutral' }> = {
  pendiente: { label: 'En espera', tone: 'warn' },
  preparando: { label: 'En preparación', tone: 'info' },
  listo: { label: 'Listo para entregar', tone: 'success' },
  entregado: { label: 'Entregado', tone: 'neutral' },
}

export function normalizeOrder(o: Order): Order {
  return {
    ...o,
    total: Number(o.total),
    delivery_fee: Number(o.delivery_fee ?? 0),
    cash_received: o.cash_received == null ? null : Number(o.cash_received),
    change_given: o.change_given == null ? null : Number(o.change_given),
  }
}
export function normalizeItem(i: OrderItem): OrderItem {
  return { ...i, unit_price: Number(i.unit_price), quantity: Number(i.quantity) }
}
