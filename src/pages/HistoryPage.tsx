import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useApp } from '../context/AppContext'
import { Badge, Button, Empty, Loading, PageHeader } from '../components/ui'
import { Icon } from '../components/Icon'
import { supabase, errorMessage, fetchAll } from '../lib/supabase'
import { addDays } from '../lib/dates'
import { dateTime, dayLabel, money, time } from '../lib/format'
import { labelOf, normalizeItem, normalizeOrder } from '../lib/orders'
import { downloadCSV } from '../lib/export'
import { PAYMENT_LABELS, type Order, type OrderItem, type OrderStatus } from '../lib/types'

type StatusFilter = 'todos' | OrderStatus

export default function HistoryPage() {
  const { today } = useApp()
  const [from, setFrom] = useState(addDays(today(), -6))
  const [to, setTo] = useState(today())
  const [status, setStatus] = useState<StatusFilter>('todos')
  const [orders, setOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [items, setItems] = useState<Record<string, OrderItem[]>>({})

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const rows = await fetchAll<Order>((f, t) =>
        supabase.from('orders').select('*').gte('business_day', from <= to ? from : to).lte('business_day', from <= to ? to : from)
          .order('business_day', { ascending: false }).order('number', { ascending: false }).range(f, t))
      setOrders(rows.map(normalizeOrder))
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    }
    setLoading(false)
  }, [from, to])
  useEffect(() => { void load() }, [load])

  const toggle = async (id: string) => {
    setOpen(open === id ? null : id)
    if (!items[id]) {
      const { data } = await supabase.from('order_items').select('*').eq('order_id', id).order('created_at')
      if (data) setItems((m) => ({ ...m, [id]: (data as OrderItem[]).map(normalizeItem) }))
    }
  }

  const shown = orders.filter((o) => status === 'todos' || o.status === status)
  const byDay = useMemo(() => {
    const m = new Map<string, Order[]>()
    for (const o of shown) m.set(o.business_day, [...(m.get(o.business_day) ?? []), o])
    return [...m.entries()]
  }, [shown])
  const totalClosed = shown.filter((o) => o.status === 'cerrado').reduce((s, o) => s + o.total, 0)

  const exportCsv = () =>
    downloadCSV(
      [
        ['Día', 'Pedido', 'Estado', 'Tipo', 'Mesa / cliente', 'Abierto', 'Cerrado', 'Medio de pago', 'Total', 'Motivo de anulación'],
        ...shown.map((o) => [dayLabel(o.business_day), o.number, o.status, o.type, labelOf(o), dateTime(o.opened_at), o.closed_at ? dateTime(o.closed_at) : '', o.payment_method ? PAYMENT_LABELS[o.payment_method] : '', o.total, o.void_reason ?? '']),
      ],
      `historial_${from}_a_${to}.csv`,
    )

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Historial de ventas" subtitle={`${shown.length} pedidos · ${money(totalClosed)} cobrados`} actions={<Button variant="secondary" icon="download" disabled={!shown.length} onClick={exportCsv}>Exportar CSV</Button>} />
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <label><span className="label">Desde</span><input type="date" className="input h-12" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label><span className="label">Hasta</span><input type="date" className="input h-12" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <div className="scroll-x">
          {(['todos', 'cerrado', 'anulado', 'abierto'] as StatusFilter[]).map((s) => (
            <button key={s} className={`chip ${status === s ? 'chip-on' : ''}`} onClick={() => setStatus(s)}>
              {{ todos: 'Todos', cerrado: 'Cobrados', anulado: 'Anulados', abierto: 'Abiertos' }[s]}
            </button>
          ))}
        </div>
      </div>

      {loading ? <Loading /> : error ? <Empty icon="wifiOff" title="No se pudo cargar">{error}</Empty> : shown.length === 0 ? (
        <Empty icon="historial" title="No hay pedidos en esas fechas" />
      ) : (
        <div className="flex flex-col gap-5">
          {byDay.map(([day, list]) => (
            <section key={day}>
              <h2 className="mb-2 flex justify-between text-lg font-bold">
                <span>{dayLabel(day)}</span>
                <span className="text-ink-2">{money(list.filter((o) => o.status === 'cerrado').reduce((s, o) => s + o.total, 0))}</span>
              </h2>
              <ul className="card divide-y divide-line">
                {list.map((o) => (
                  <li key={o.id}>
                    <button className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-surface-2" onClick={() => toggle(o.id)}>
                      <span className="w-12 shrink-0 font-bold text-ink-2">#{o.number}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{labelOf(o)}</span>
                        <span className="block text-sm text-ink-3">
                          {time(o.opened_at)}{o.closed_at ? ` → ${time(o.closed_at)}` : ''}{o.payment_method ? ` · ${PAYMENT_LABELS[o.payment_method]}` : ''}
                        </span>
                      </span>
                      {o.status === 'anulado' ? <Badge tone="danger">Anulado</Badge> : o.status === 'abierto' ? <Badge tone="warn">Abierto</Badge> : null}
                      <span className={`w-28 shrink-0 text-right font-bold ${o.status === 'anulado' ? 'text-ink-3 line-through' : ''}`}>{money(o.total)}</span>
                      <Icon name={open === o.id ? 'up' : 'down'} className="h-5 w-5 text-ink-3" />
                    </button>
                    {open === o.id && (
                      <div className="border-t border-line bg-surface-2 px-4 py-3">
                        {o.void_reason && <p className="mb-2 text-danger">Motivo de anulación: {o.void_reason}</p>}
                        {!items[o.id] ? <Loading /> : (
                          <ul className="flex flex-col gap-1">
                            {items[o.id].map((i) => (
                              <li key={i.id} className={`flex justify-between gap-3 ${i.status === 'anulado' ? 'text-ink-3 line-through' : ''}`}>
                                <span>{i.quantity} × {i.product_name}{i.notes ? ` (${i.notes})` : ''}{i.status === 'anulado' && i.void_reason ? ` — ${i.void_reason}` : ''}</span>
                                <span>{money(i.quantity * i.unit_price)}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                        <Link to={`/caja/pedido/${o.id}`} className="mt-3 inline-block font-semibold text-accent">Ver detalle completo →</Link>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
