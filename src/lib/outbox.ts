/**
 * Cola de envíos: si se corta internet, el pedido queda guardado en el dispositivo
 * y se reintenta solo cuando vuelve la conexión. Nunca se duplica (cada envío tiene un id único).
 */
import { readJSON, writeJSON } from './storage'
import { isNetworkError, supabase, errorMessage } from './supabase'
import type { OrderType } from './types'

export interface SubmitItem {
  product_id: string
  quantity: number
  notes?: string
  // datos para mostrar/imprimir sin depender del servidor
  name: string
  price: number
  to_kitchen: boolean
}

export interface SubmitPayload {
  client_id: string
  order_id?: string | null
  order_client_id?: string | null
  type: OrderType
  table_number?: number | null
  customer_name?: string | null
  customer_phone?: string | null
  delivery_address?: string | null
  delivery_fee?: number
  items: SubmitItem[]
}

export interface SubmitResult {
  order_id: string
  ticket_id: string
  number: number
  seq: number
  duplicate: boolean
}

export interface OutboxEntry {
  payload: SubmitPayload
  label: string
  createdAt: string
  attempts: number
  lastError?: string
  failed?: boolean // error del servidor (no de conexión): necesita que alguien lo revise
}

const KEY = 'bar.outbox'
type Listener = () => void
const listeners = new Set<Listener>()
type SentListener = (entry: OutboxEntry, result: SubmitResult) => void
const sentListeners = new Set<SentListener>()

export function getOutbox(): OutboxEntry[] {
  return readJSON<OutboxEntry[]>(KEY, [])
}
function setOutbox(list: OutboxEntry[]) {
  writeJSON(KEY, list)
  listeners.forEach((l) => l())
}
export function onOutboxChange(l: Listener) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
export function onOutboxSent(l: SentListener) {
  sentListeners.add(l)
  return () => {
    sentListeners.delete(l)
  }
}

export function addToOutbox(entry: OutboxEntry) {
  const list = getOutbox().filter((e) => e.payload.client_id !== entry.payload.client_id)
  setOutbox([...list, entry])
}
export function removeFromOutbox(clientId: string) {
  setOutbox(getOutbox().filter((e) => e.payload.client_id !== clientId))
}
function updateEntry(clientId: string, patch: Partial<OutboxEntry>) {
  setOutbox(getOutbox().map((e) => (e.payload.client_id === clientId ? { ...e, ...patch } : e)))
}

export type SendOutcome =
  | { status: 'sent'; result: SubmitResult }
  | { status: 'queued'; error: string }
  | { status: 'rejected'; error: string }

async function callSubmit(payload: SubmitPayload): Promise<SubmitResult> {
  const body = {
    client_id: payload.client_id,
    order_id: payload.order_id ?? null,
    order_client_id: payload.order_client_id ?? null,
    type: payload.type,
    table_number: payload.table_number ?? null,
    customer_name: payload.customer_name ?? null,
    customer_phone: payload.customer_phone ?? null,
    delivery_address: payload.delivery_address ?? null,
    delivery_fee: payload.delivery_fee ?? 0,
    items: payload.items.map((i) => ({ product_id: i.product_id, quantity: i.quantity, notes: i.notes ?? null })),
  }
  const { data, error } = await supabase.rpc('submit_ticket', { p: body }).abortSignal(AbortSignal.timeout(15000))
  if (error) throw error
  return data as SubmitResult
}

/** Intenta enviar un pedido. Si no hay internet, queda en la cola. */
export async function sendEntry(entry: OutboxEntry): Promise<SendOutcome> {
  addToOutbox(entry)
  return trySend(entry, false)
}

async function trySend(entry: OutboxEntry, notify: boolean): Promise<SendOutcome> {
  const id = entry.payload.client_id
  try {
    const result = await callSubmit(entry.payload)
    removeFromOutbox(id)
    if (notify) sentListeners.forEach((l) => l(entry, result))
    return { status: 'sent', result }
  } catch (err) {
    if (isNetworkError(err)) {
      updateEntry(id, { attempts: entry.attempts + 1, lastError: 'Sin conexión', failed: false })
      return { status: 'queued', error: errorMessage(err) }
    }
    const msg = errorMessage(err)
    if (notify) updateEntry(id, { attempts: entry.attempts + 1, lastError: msg, failed: true })
    else removeFromOutbox(id) // el usuario todavía está en la pantalla del pedido y ve el error
    return { status: 'rejected', error: msg }
  }
}

let flushing = false
/** Reintenta todos los envíos pendientes, en orden. */
export async function flushOutbox(): Promise<void> {
  if (flushing) return
  flushing = true
  try {
    for (const entry of getOutbox()) {
      if (entry.failed) continue
      const r = await trySend(entry, true)
      if (r.status === 'queued') break // sigue sin conexión: no tiene sentido seguir
    }
  } finally {
    flushing = false
  }
}

export function retryFailed(clientId: string) {
  updateEntry(clientId, { failed: false, lastError: undefined })
  void flushOutbox()
}
