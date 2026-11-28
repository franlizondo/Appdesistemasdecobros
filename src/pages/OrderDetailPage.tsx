import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { useRealtime } from '../hooks/useRealtime'
import { usePrinter } from '../hooks/usePrinter'
import { Badge, Button, IconButton, Loading, ReasonDialog } from '../components/ui'
import { Icon } from '../components/Icon'
import { CheckoutModal } from '../components/CheckoutModal'
import { readyMessage } from '../components/WebOrders'
import { openWhatsApp } from '../lib/whatsapp'
import { useApp } from '../context/AppContext'
import { supabase, errorMessage } from '../lib/supabase'
import { dateTime, money, time } from '../lib/format'
import { labelOf, normalizeItem, normalizeOrder, TICKET_STATUS } from '../lib/orders'
import { PAYMENT_LABELS, type Order, type OrderItem, type Ticket } from '../lib/types'

const VOID_REASONS = ['Se cargó por error', 'El cliente lo canceló', 'Producto en mal estado', 'Se demoró demasiado', 'Invitación de la casa']

export default function OrderDetailPage() {
  const { id = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { isOwner } = useAuth()
  const printer = usePrinter()
  const { settings } = useApp()
  const [order, setOrder] = useState<Order | null>(null)
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [items, setItems] = useState<OrderItem[]>([])
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [voidItem, setVoidItem] = useState<OrderItem | null>(null)
  const [voidOrder, setVoidOrder] = useState(false)
  const checkout = params.get('cobrar') === '1'

  const load = useCallback(async () => {
    const [o, t, i] = await Promise.all([
      supabase.from('orders').select('*').eq('id', id).maybeSingle(),
      supabase.from('kitchen_tickets').select('*').eq('order_id', id).order('seq'),
      supabase.from('order_items').select('*').eq('order_id', id).order('created_at'),
    ])
    if (o.data) setOrder(normalizeOrder(o.data as Order))
    else if (!o.error) setNotFound(true)
    if (t.data) setTickets(t.data as Ticket[])
    if (i.data) setItems((i.data as OrderItem[]).map(normalizeItem))
    setLoading(false)
  }, [id])

  useEffect(() => { void load() }, [load])
  useRealtime(['orders', 'kitchen_tickets', 'order_items'], load, 20000)

  const itemsByTicket = useMemo(() => {
    const m = new Map<string, OrderItem[]>()
    for (const i of items) m.set(i.ticket_id, [...(m.get(i.ticket_id) ?? []), i])
    return m
  }, [items])

  if (loading) return <Loading />
  if (notFound || !order) {
    return (
      <div className="py-16 text-center">
        <p className="text-lg">No se encontró el pedido.</p>
        <Button className="mt-4" onClick={() => navigate('/caja')}>Volver a la caja</Button>
      </div>
    )
  }

  const open = order.status === 'abierto'
  const canVoidItems = open || (order.status === 'cerrado' && isOwner)
  const activeUnits = items.filter((i) => i.status === 'activo').reduce((s, i) => s + i.quantity, 0)

  const setTicketStatus = async (t: Ticket, status: Ticket['status']) => {
    const { error } = await supabase.from('kitchen_tickets').update({ status }).eq('id', t.id)
    if (error) toast({ type: 'error', title: 'No se pudo actualizar', message: errorMessage(error) })
    else void load()
  }

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-5 flex flex-wrap items-start gap-3">
        <IconButton icon="back" label="Volver" onClick={() => (open || window.history.length < 2 ? navigate('/caja') : navigate(-1))} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-3xl font-extrabold">{labelOf(order)}</h1>
            {order.status === 'cerrado' && <Badge tone="success">Cobrado</Badge>}
            {order.status === 'anulado' && <Badge tone="danger">Anulado</Badge>}
          </div>
          <p className="mt-1 text-ink-2">Pedido #{order.number} · abierto {dateTime(order.opened_at)}</p>
        </div>
        <div className="text-right">
          <p className="text-sm text-ink-3">{activeUnits} productos</p>
          <p className="text-4xl font-extrabold tracking-tight">{money(order.total)}</p>
        </div>
      </div>

      {(order.customer_phone || order.delivery_address || order.payment_note) && (
        <div className="card mb-5 flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            {order.delivery_address && <p className="text-lg font-semibold">📍 {order.delivery_address}</p>}
            {order.customer_phone && <p className="text-ink-2">📞 {order.customer_phone}</p>}
            {order.payment_note && <p className="text-sm text-accent">{order.payment_note}</p>}
            {(order.delivery_fee ?? 0) > 0 && <p className="text-sm text-ink-3">Incluye envío {money(order.delivery_fee)}</p>}
          </div>
          {order.customer_phone && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" icon="note" onClick={() => openWhatsApp(order.customer_phone!, `Hola ${order.customer_name ?? ''}! Te escribimos de ${settings.bar_name} por tu pedido #${order.number}.`)}>Escribir</Button>
              <Button variant="success" icon="bell" onClick={() => openWhatsApp(order.customer_phone!, readyMessage(order.customer_name ?? '', order.number, order.type === 'delivery', settings.bar_name))}>
                {order.type === 'delivery' ? 'Avisar que salió' : 'Avisar que está listo'}
              </Button>
            </div>
          )}
        </div>
      )}

      {order.status === 'cerrado' && (
        <div className="mb-5 rounded-2xl bg-success-soft px-5 py-4 text-success">
          Cobrado con <b>{order.payment_method ? PAYMENT_LABELS[order.payment_method] : '—'}</b> el {order.closed_at && dateTime(order.closed_at)}
          {order.payment_method === 'efectivo' && order.cash_received != null && (
            <> · pagó {money(order.cash_received)} · vuelto {money(order.change_given)}</>
          )}
        </div>
      )}
      {order.status === 'anulado' && (
        <div className="mb-5 rounded-2xl bg-danger-soft px-5 py-4 text-danger">
          Anulado el {order.voided_at && dateTime(order.voided_at)}. Motivo: <b>{order.void_reason}</b>
        </div>
      )}

      {open && (
        <div className="mb-6 grid grid-cols-2 gap-3">
          <Button size="xl" variant="secondary" icon="plus" onClick={() => navigate(`/caja/pedido/${order.id}/agregar`)}>Agregar productos</Button>
          <Button size="xl" icon="caja" disabled={order.total <= 0 && activeUnits === 0} onClick={() => setParams({ cobrar: '1' })}>Cobrar</Button>
        </div>
      )}

      <div className="flex flex-col gap-4">
        {tickets.map((t) => {
          const list = itemsByTicket.get(t.id) ?? []
          const st = TICKET_STATUS[t.status]
          return (
            <section key={t.id} className="card overflow-hidden">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2 px-4 py-3">
                <div className="flex items-center gap-2">
                  <p className="font-bold">{t.seq === 1 ? 'Pedido inicial' : `Agregado ${t.seq - 1}`}</p>
                  <span className="text-sm text-ink-3">{time(t.created_at)}</span>
                  {t.to_kitchen ? <Badge tone={st.tone}>{st.label}</Badge> : <Badge>Sin cocina</Badge>}
                </div>
                <div className="flex gap-2">
                  {t.to_kitchen && t.status === 'listo' && open && (
                    <Button variant="success" icon="check" onClick={() => setTicketStatus(t, 'entregado')}>Entregado</Button>
                  )}
                  {printer.enabled && <IconButton icon="printer" label="Reimprimir comanda" onClick={() => void printer.reprintTicket(t.id)} />}
                </div>
              </header>
              <ul className="divide-y divide-line">
                {list.map((i) => {
                  const voided = i.status === 'anulado'
                  return (
                    <li key={i.id} className={`flex items-center gap-3 px-4 py-3 ${voided ? 'opacity-60' : ''}`}>
                      <span className="w-10 shrink-0 text-xl font-extrabold">{i.quantity}×</span>
                      <div className="min-w-0 flex-1">
                        <p className={`font-semibold ${voided ? 'line-through' : ''}`}>{i.product_name}</p>
                        {i.notes && <p className="text-sm font-semibold text-warn">📝 {i.notes}</p>}
                        {voided && <p className="text-sm text-danger">Anulado: {i.void_reason}</p>}
                      </div>
                      <span className={`shrink-0 font-bold ${voided ? 'line-through' : ''}`}>{money(i.unit_price * i.quantity)}</span>
                      {!voided && canVoidItems && <IconButton icon="trash" label="Anular producto" variant="ghost" onClick={() => setVoidItem(i)} />}
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
      </div>

      {(open || (isOwner && order.status === 'cerrado')) && (
        <div className="mt-8 flex justify-center">
          <Button variant="ghost" className="text-danger" icon="ban" onClick={() => setVoidOrder(true)}>
            {open ? 'Anular pedido completo' : 'Anular este cobro (solo dueño)'}
          </Button>
        </div>
      )}

      <CheckoutModal
        order={order}
        open={checkout && open}
        onClose={() => setParams({})}
        onDone={(o) => {
          toast({ type: 'success', title: `Cobrado ${money(o.total)}`, message: `${labelOf(order)} · ${o.payment_method ? PAYMENT_LABELS[o.payment_method] : ''}${o.change_given ? ` · vuelto ${money(o.change_given)}` : ''}` })
          navigate('/caja')
        }}
      />
      <ReasonDialog
        open={!!voidItem}
        title={voidItem ? `Anular ${voidItem.quantity} × ${voidItem.product_name}` : ''}
        description="El producto queda registrado como anulado y no cuenta como venta."
        suggestions={VOID_REASONS}
        onCancel={() => setVoidItem(null)}
        onConfirm={async (reason) => {
          const { error } = await supabase.rpc('void_item', { p_item_id: voidItem!.id, p_reason: reason })
          if (error) return toast({ type: 'error', title: 'No se pudo anular', message: errorMessage(error) })
          toast({ type: 'info', title: 'Producto anulado' })
          setVoidItem(null)
          void load()
        }}
      />
      <ReasonDialog
        open={voidOrder}
        title={`Anular pedido #${order.number}`}
        description={<>Se anulan todos los productos. Queda registrado con el motivo y <b>no cuenta como venta</b>.</>}
        confirmLabel="Anular pedido"
        suggestions={VOID_REASONS}
        onCancel={() => setVoidOrder(false)}
        onConfirm={async (reason) => {
          const { error } = await supabase.rpc('void_order', { p_order_id: order.id, p_reason: reason })
          if (error) return toast({ type: 'error', title: 'No se pudo anular', message: errorMessage(error) })
          toast({ type: 'info', title: `Pedido #${order.number} anulado` })
          setVoidOrder(false)
          navigate('/caja')
        }}
      />
      {!open && <p className="mt-6 flex items-center justify-center gap-2 text-sm text-ink-3"><Icon name="clock" className="h-4 w-4" /> Este pedido ya no está abierto.</p>}
    </div>
  )
}
