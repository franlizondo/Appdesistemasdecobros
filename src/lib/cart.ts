import { readJSON, writeJSON } from './storage'
import type { OrderType } from './types'

export interface CartLine {
  key: string
  product_id: string
  name: string
  price: number
  to_kitchen: boolean
  quantity: number
  notes: string
}

export interface CartDraft {
  type: OrderType
  table_number: number | null
  customer_name: string
  customer_phone?: string
  delivery_address?: string
  lines: CartLine[]
}

export const EMPTY_DRAFT: CartDraft = { type: 'mesa', table_number: null, customer_name: '', lines: [] }

/** El pedido que se está cargando se guarda en el dispositivo para no perderlo. */
export function loadDraft(key: string): CartDraft {
  return { ...EMPTY_DRAFT, ...readJSON<Partial<CartDraft>>(`bar.draft.${key}`, {}) }
}
export function saveDraft(key: string, d: CartDraft) {
  writeJSON(`bar.draft.${key}`, d.lines.length || d.table_number || d.customer_name ? d : null)
}
export function clearDraft(key: string) {
  writeJSON(`bar.draft.${key}`, null)
}

export function cartTotal(lines: CartLine[]): number {
  return lines.reduce((s, l) => s + l.price * l.quantity, 0)
}
export function cartUnits(lines: CartLine[]): number {
  return lines.reduce((s, l) => s + l.quantity, 0)
}
