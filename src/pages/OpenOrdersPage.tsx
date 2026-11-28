import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useApp } from '../context/AppContext'
import { useToast } from '../context/ToastContext'
import { useRealtime } from '../hooks/useRealtime'
import { Badge, Button, Empty, Loading, PageHeader } from '../components/ui'
import { Icon } from '../components/Icon'
import { WebOrdersPanel } from '../components/WebOrders'
import { ShareOrderLinkModal } from '../components/ShareOrderLink'
import { supabase, errorMessage, fetchAll } from '../lib/supabase'
import { elapsed, money, time } from '../lib/format'
import { labelOf, normalizeOrder, TICKET_STATUS } from '../lib/orders'
import { getOutbox, onOutboxChange, removeFromOutbox, retryFailed, type OutboxEntry } from '../lib/outbox'
import { readJSON, writeJSON } from '../lib/storage'
import type { Order, OrderType, Ticket } from '../lib/types'

type Filter = 'todos' | OrderType

export default function OpenOrdersPage() {
  const navigate = useNavigate()
  const toast = useToast()
  const { online } = useApp()
  const [orders, setOrders] = useState<Order[]>(() => readJSON('bar.openOrdersFull', []))
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [units, setUnits] = useState<Map<string, number>>(() => new Map(readJSON<[string, number][]>('bar.openUnits', [])))
  const [loaded, setLoaded] = useState(false)
  const [filter, setFilter] = useState<Filter>('todos')
  const [shareOpen, setShareOpen] = useState(false)
  const [outbox, setOutbox] = useState<OutboxEntry[]>(getOutbox)
  const [, tick] = useState(0)

  useEffect(() => onOutboxChange(() => setOutbox(getOutbox())), [])
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 30000)
    return () => clearInterval(t)
  }, [])

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('orders').select('*').eq('status', 'abierto').order('opened_at')
    if (error) {
      if (!loaded) setLoaded(true)
      return
    }
    const list = (data as Order[]).map(normalizeOrder)
    setOrders(list)
    writeJSON('bar.openOrdersFull', list)
    writeJSON('bar.openOrders', list.map(({ id, number, type, table_number, customer_name, status }) => ({ id, number, type, table_number, customer_name, status })))
    const ids = list.map((o) => o.id)
    if (ids.length) {
      const [t, items] = await Promise.all([
        supabase.from('kitchen_tickets').select('*').in('order_id', ids),
        fetchAll<{ order_id: string; quantity: number }>((from, to) =>
          supabase.from('order_items').select('order_id,quantity').in('order_id', ids).eq('status', 'activo').range(from, to),
        ).catch(() => null),
      ])
      if (t.data) setTickets(t.data as Ticket[])
      if (items) {
        const m = new Map<string, number>()
        for (const i of items) m.set(i.order_id, (m.get(i.order_id) ?? 0) + Number(i.quantity))
        setUnits(m)
        writeJSON('bar.openUnits', [...m])
      }
    } else {
      setTickets([])
      setUnits(new Map())
    }
    setLoaded(true)
  }, [loaded])

  useRealtime(['orders', 'kitchen_tickets', 'order_items'], load, 20000)
  useEffect(() => { void load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const ticketsByOrder = useMemo(() => {
    const m = new Map<string, Ticket[]>()
    for (const t of tickets) m.set(t.order_id, [...(m.get(t.order_id) ?? []), t])
    return m
  }, [tickets])

  const shown = orders.filter((o) => filter === 'todos' || o.type === filter)
  const totalOpen = orders.reduce((s, o) => s + o.total, 0)

  const markDelivered = async (ticketIds: string[]) => {
    const { error } = await supabase.from('kitchen_tickets').update({ status: 'entregado' }).in('id', ticketIds)
    if (error) toast({ type: 'error', title: 'No se pudo marcar', message: errorMessage(error) })
    else void load()
  }

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Pedidos abiertos"
        subtitle={orders.length ? `${orders.length} abierto${orders.length === 1 ? '' : 's'} · ${money(totalOpen)} sin cobrar` : 'No hay cuentas abiertas'}
        actions={
          <>
            <Button size="xl" variant="secondary" icon="note" onClick={() => setShareOpen(true)} className="flex-1 sm:flex-none">
              Link para clientes
            </Button>
            <Button size="xl" icon="plus" onClick={() => navigate('/caja/nuevo')} className="flex-1 sm:flex-none">
              Nuevo pedido
            </Button>
          </>
        }
      />

      <WebOrdersPanel />

      {outbox.length > 0 && (
        <section className="mb-5 rounded-2xl border border-warn/50 bg-warn-soft p-4">
          <p className="flex items-center gap-2 font-bold text-warn">
            <Icon name="wifiOff" className="h-5 w-5" /> Pedidos guardados en este dispositivo, todavía sin enviar
          </p>
          <ul className="mt-3 flex flex-col gap-2">
            {outbox.map((e) => (
              <li key={e.payload.client_id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-black/20 px-4 py-3">
                <div>
                  <p className="font-semibold">{e.label} · {e.payload.items.reduce((s, i) => s + i.quantity, 0)} productos</p>
                  <p className="text-sm text-ink-2">
                    Cargado {time(e.createdAt)} · {e.failed ? <span className="font-semibold text-danger">Error: {e.lastError}</span> : online ? 'Enviando…' : 'Esperando conexión'}
                  </p>
                </div>
                {e.failed && (
                  <div className="flex gap-2">
                    <Button variant="secondary" onClick={() => retryFailed(e.payload.client_id)}>Reintentar</Button>
                    <Button variant="danger" onClick={() => removeFromOutbox(e.payload.client_id)}>Descartar</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="scroll-x mb-4">
        {(['todos', 'mesa', 'barra', 'llevar', 'delivery'] as Filter[]).map((f) => (
          <button key={f} className={`chip ${filter === f ? 'chip-on' : ''}`} onClick={() => setFilter(f)}>
            {{ todos: 'Todos', mesa: 'Mesas', barra: 'Barra', llevar: 'Para llevar', delivery: 'Delivery' }[f]}
            <span className="opacity-70">{f === 'todos' ? orders.length : orders.filter((o) => o.type === f).length}</span>
          </button>
        ))}
        <Link to="/cierre" className="chip ml-auto"><Icon name="cierre" className="h-5 w-5" /> Cierre de caja</Link>
      </div>

      {!loaded && !orders.length ? (
        <Loading />
      ) : shown.length === 0 ? (
        <Empty icon="caja" title="No hay pedidos abiertos">Tocá “Nuevo pedido” para empezar.</Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((o) => {
            const ts = (ticketsByOrder.get(o.id) ?? []).filter((t) => t.to_kitchen)
            const ready = ts.filter((t) => t.status === 'listo')
            const preparing = ts.some((t) => t.status === 'preparando')
            const waiting = ts.some((t) => t.status === 'pendiente')
            return (
              <article key={o.id} className={`card flex flex-col p-4 ${ready.length ? 'border-success ring-1 ring-success/50' : ''}`}>
                <Link to={`/caja/pedido/${o.id}`} className="flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-2xl font-extrabold">{labelOf(o)}</p>
                      <p className="mt-0.5 text-ink-3">Pedido #{o.number} · {time(o.opened_at)} · hace {elapsed(o.opened_at).replace(/:\d\d$/, ' min')}</p>
                    </div>
                    <p className="shrink-0 text-2xl font-extrabold">{money(o.total)}</p>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Badge>{units.get(o.id) ?? 0} productos</Badge>
                    {ready.length > 0 && <Badge tone="success">● {TICKET_STATUS.listo.label}</Badge>}
                    {preparing && <Badge tone="info">{TICKET_STATUS.preparando.label}</Badge>}
                    {waiting && <Badge tone="warn">En espera en cocina</Badge>}
                    {o.source === 'web' && <Badge tone="accent">Por link</Badge>}
                    {o.payment_note?.startsWith('Paga por transferencia') && <Badge tone="accent">Transferencia</Badge>}
                  </div>
                </Link>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  {ready.length > 0 ? (
                    <Button variant="success" icon="check" onClick={() => markDelivered(ready.map((t) => t.id))}>Entregado</Button>
                  ) : (
                    <Button variant="secondary" icon="plus" onClick={() => navigate(`/caja/pedido/${o.id}/agregar`)}>Agregar</Button>
                  )}
                  <Button icon="caja" onClick={() => navigate(`/caja/pedido/${o.id}?cobrar=1`)}>Cobrar</Button>
                </div>
              </article>
            )
          })}
        </div>
      )}
      <ShareOrderLinkModal open={shareOpen} onClose={() => setShareOpen(false)} />
    </div>
  )
}
