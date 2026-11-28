export type Role = 'dueno' | 'empleado'
export type OrderType = 'mesa' | 'barra' | 'llevar' | 'delivery'
export type OrderStatus = 'abierto' | 'cerrado' | 'anulado'
export type TicketStatus = 'pendiente' | 'preparando' | 'listo' | 'entregado'
export type PaymentMethod = 'efectivo' | 'transferencia' | 'tarjeta' | 'mercadopago'
export type CategoryKind = 'comida' | 'bebida' | 'otro'
export type SupplyUnit = 'kg' | 'litro' | 'unidad'
export type ExpenseCategory = 'mercaderia' | 'alquiler' | 'servicios' | 'sueldos' | 'otros'

export interface Profile {
  id: string
  email: string | null
  full_name: string | null
  role: Role
  active: boolean
  created_at: string
}

export interface Settings {
  id: number
  bar_name: string
  kitchen_enabled: boolean
  table_count: number
  day_cutoff_hour: number
  low_margin_pct: number
  kitchen_warn_min: number
  kitchen_late_min: number
  online_orders_enabled: boolean
  delivery_enabled: boolean
  delivery_fee: number
  whatsapp_number: string
  transfer_info: string
}

export interface Category {
  id: string
  name: string
  sort_order: number
  to_kitchen: boolean
  kind: CategoryKind
}

export interface Product {
  id: string
  category_id: string
  name: string
  price: number
  in_stock: boolean
  active: boolean
  sort_order: number
}

export interface ProductCost {
  product_id: string
  cost_mode: 'manual' | 'receta'
  manual_cost: number
  cost: number
}

export interface Supply {
  id: string
  name: string
  unit: SupplyUnit
  price: number
  updated_at: string
}

export interface RecipeItem {
  id: string
  product_id: string
  supply_id: string
  quantity: number
}

export interface Order {
  id: string
  client_id: string | null
  business_day: string
  number: number
  type: OrderType
  table_number: number | null
  customer_name: string | null
  status: OrderStatus
  total: number
  payment_method: PaymentMethod | null
  cash_received: number | null
  change_given: number | null
  opened_at: string
  closed_at: string | null
  void_reason: string | null
  voided_at: string | null
  customer_phone?: string | null
  delivery_address?: string | null
  delivery_fee?: number
  source?: 'local' | 'web'
  payment_note?: string | null
}

export interface WebOrderItem {
  product_id: string
  name: string
  quantity: number
  unit_price: number
  notes: string | null
}

export interface WebOrder {
  id: string
  created_at: string
  customer_name: string
  customer_phone: string
  mode: 'retiro' | 'delivery'
  address: string | null
  notes: string | null
  payment: 'transferencia' | 'al_retirar'
  items: WebOrderItem[]
  subtotal: number
  delivery_fee: number
  total: number
  status: 'nuevo' | 'aceptado' | 'rechazado'
  reject_reason: string | null
  eta_minutes: number | null
  order_id: string | null
}

export interface Ticket {
  id: string
  order_id: string
  seq: number
  to_kitchen: boolean
  status: TicketStatus
  created_at: string
  started_at: string | null
  ready_at: string | null
  delivered_at: string | null
}

export interface OrderItem {
  id: string
  order_id: string
  ticket_id: string
  product_id: string | null
  product_name: string
  category_id: string | null
  category_name: string
  kind: CategoryKind
  to_kitchen: boolean
  quantity: number
  unit_price: number
  notes: string | null
  status: 'activo' | 'anulado'
  void_reason: string | null
  voided_at: string | null
  created_at: string
}

export interface Expense {
  id: string
  date: string
  category: ExpenseCategory
  description: string | null
  amount: number
  created_at: string
}

export interface SalesLine {
  item_id: string
  order_id: string
  number: number
  business_day: string
  opened_at: string
  closed_at: string
  type: OrderType
  table_number: number | null
  customer_name: string | null
  payment_method: PaymentMethod
  product_id: string | null
  product_name: string
  category_id: string | null
  category_name: string
  kind: CategoryKind
  quantity: number
  unit_price: number
  unit_cost: number
  subtotal: number
  cost_total: number
}

export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  tarjeta: 'Tarjeta',
  mercadopago: 'Mercado Pago',
}
export const PAYMENT_METHODS: PaymentMethod[] = ['efectivo', 'transferencia', 'tarjeta', 'mercadopago']

export const KIND_LABELS: Record<CategoryKind, string> = { comida: 'Comida', bebida: 'Bebida', otro: 'Otro' }

export const EXPENSE_LABELS: Record<ExpenseCategory, string> = {
  mercaderia: 'Mercadería',
  alquiler: 'Alquiler',
  servicios: 'Servicios',
  sueldos: 'Sueldos',
  otros: 'Otros',
}

export const UNIT_LABELS: Record<SupplyUnit, string> = { kg: 'kg', litro: 'litro', unidad: 'unidad' }
