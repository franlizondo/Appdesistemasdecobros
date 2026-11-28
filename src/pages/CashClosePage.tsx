import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { usePrinter } from '../hooks/usePrinter'
import { useRealtime } from '../hooks/useRealtime'
import { Badge, Button, Empty, Loading, PageHeader } from '../components/ui'
import { supabase, fetchAll, errorMessage } from '../lib/supabase'
import { addDays } from '../lib/dates'
import { dayLabelLong, money, time } from '../lib/format'
import { labelOf, normalizeItem, normalizeOrder } from '../lib/orders'
import { PAYMENT_LABELS, PAYMENT_METHODS, type Order, type OrderItem } from '../lib/types'

export default function CashClosePage() {
  const { today } = useApp()
  const { isOwner } = useAuth()
  const printer = usePrinter()
  const [day, setDay] = useState(today())
  const [orders, setOrders] = useState<Order[]>([])
  const [items, setItems] = useState<OrderItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const os = await fetchAll<Order>((f, t) => supabase.from('orders').select('*').eq('business_day', day).order('number').range(f, t))
      const ids = os.map((o) => o.id)
      let its: OrderItem[] = []
      for (let i = 0; i < ids.length; i += 150) {
        const chunk = ids.slice(i, i + 150)
        its = its.concat(await fetchAll<OrderItem>((f, t) => supabase.from('order_items').select('*').in('order_id', chunk).range(f, t)))
      }
      setOrders(os.map(normalizeOrder))
      setItems(its.map(normalizeItem))
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    }
    setLoading(false)
  }, [day])

  useEffect(() => { setLoading(true); void load() }, [load])
  useRealtime(['orders'], load, 60000)

  const s = useMemo(() => {
    const closed = orders.filter((o) => o.status === 'cerrado')
    const open = orders.filter((o) => o.status === 'abierto')
    const closedIds = new Set(closed.map((o) => o.id))
    const total = closed.reduce((a, o) => a + o.total, 0)
    const byMethod = PAYMENT_METHODS.map((m) => {
      const list = closed.filter((o) => o.payment_method === m)
      return { method: m, total: list.reduce((a, o) => a + o.total, 0), count: list.length }
    })
    const top = new Map<string, { name: string; quantity: number; amount: number }>()
    for (const i of items) {
      if (i.status !== 'activo' || !closedIds.has(i.order_id)) continue
      const k = i.product_id ?? i.product_name
      const cur = top.get(k) ?? { name: i.product_name, quantity: 0, amount: 0 }
      cur.quantity += i.quantity
      cur.amount += i.quantity * i.unit_price
      top.set(k, cur)
    }
    const orderById = new Map(orders.map((o) => [o.id, o]))
    const voidedOrders = orders.filter((o) => o.status === 'anulado')
    const voidedItems = items.filter((i) => i.status === 'anulado' && orderById.get(i.order_id)?.status !== 'anulado')
    const voidedOrderAmount = (o: Order) => items.filter((i) => i.order_id === o.id).reduce((a, i) => a + i.quantity * i.unit_price, 0)
    return {
      closed, open, total, byMethod,
      top: [...top.values()].sort((a, b) => b.quantity - a.quantity),
      avg: closed.length ? total / closed.length : 0,
      openTotal: open.reduce((a, o) => a + o.total, 0),
      voidedOrders, voidedItems, voidedOrderAmount, orderById,
    }
  }, [orders, items])

  const canGoBack = isOwner || day > addDays(today(), -1)

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Cierre de caja"
        subtitle={dayLabelLong(day)}
        actions={
          <>
            <Button variant="secondary" icon="back" disabled={!canGoBack} onClick={() => setDay(addDays(day, -1))}>Día anterior</Button>
            <Button variant="secondary" disabled={day >= today()} onClick={() => setDay(addDays(day, 1))}>Siguiente</Button>
            {printer.enabled && (
              <Button icon="printer" onClick={() => void printer.printCierre({
                dayLabel: dayLabelLong(day), total: s.total, orders: s.closed.length, byMethod: s.byMethod.filter((m) => m.count), top: s.top,
                voids: s.voidedOrders.length + s.voidedItems.length,
              })}>Imprimir</Button>
            )}
          </>
        }
      />
      {loading ? <Loading /> : error ? (
        <Empty icon="wifiOff" title="No se pudo cargar">{error}</Empty>
      ) : (
        <>
          {s.open.length > 0 && (
            <Link to="/caja" className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-warn/50 bg-warn-soft px-5 py-4 text-warn">
              <span className="font-semibold">Quedan {s.open.length} cuenta{s.open.length === 1 ? '' : 's'} sin cobrar ({money(s.openTotal)}). No suman al total hasta que se cobren.</span>
              <span className="font-bold underline">Ver</span>
            </Link>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="card p-5 sm:col-span-1">
              <p className="text-ink-2">Total vendido</p>
              <p className="mt-1 text-4xl font-extrabold tracking-tight text-accent">{money(s.total)}</p>
            </div>
            <div className="card p-5">
              <p className="text-ink-2">Pedidos cobrados</p>
              <p className="mt-1 text-4xl font-extrabold">{s.closed.length}</p>
            </div>
            <div className="card p-5">
              <p className="text-ink-2">Ticket promedio</p>
              <p className="mt-1 text-4xl font-extrabold">{money(Math.round(s.avg))}</p>
            </div>
          </div>

          <section className="card mt-5 p-5">
            <h2 className="mb-3 text-lg font-bold">Por medio de pago</h2>
            <div className="grid gap-2 sm:grid-cols-2">
              {s.byMethod.map((m) => (
                <div key={m.method} className="flex items-center justify-between rounded-xl bg-surface-2 px-4 py-3">
                  <span className="font-semibold">{PAYMENT_LABELS[m.method]} <span className="text-ink-3">({m.count})</span></span>
                  <span className="text-xl font-bold">{money(m.total)}</span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-sm text-ink-3">El efectivo que debería haber en la caja (sin contar el cambio inicial) es {money(s.byMethod[0].total)}.</p>
          </section>

          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <section className="card p-5">
              <h2 className="mb-3 text-lg font-bold">Productos más vendidos</h2>
              {s.top.length === 0 ? <p className="text-ink-3">Todavía no hay ventas cobradas.</p> : (
                <ol className="divide-y divide-line">
                  {s.top.slice(0, 12).map((t, i) => (
                    <li key={t.name} className="flex items-center gap-3 py-2.5">
                      <span className="w-6 text-ink-3">{i + 1}</span>
                      <span className="flex-1 font-semibold">{t.name}</span>
                      <span className="text-ink-2">× {t.quantity}</span>
                      <span className="w-28 text-right font-bold">{money(t.amount)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
            <section className="card p-5">
              <h2 className="mb-3 text-lg font-bold">Anulaciones <Badge tone={s.voidedOrders.length + s.voidedItems.length ? 'danger' : 'neutral'}>{s.voidedOrders.length + s.voidedItems.length}</Badge></h2>
              {s.voidedOrders.length + s.voidedItems.length === 0 ? <p className="text-ink-3">No hubo anulaciones.</p> : (
                <ul className="divide-y divide-line">
                  {s.voidedOrders.map((o) => (
                    <li key={o.id} className="py-2.5">
                      <p className="flex justify-between gap-3 font-semibold"><span>Pedido #{o.number} completo · {labelOf(o)}</span><span>{money(s.voidedOrderAmount(o))}</span></p>
                      <p className="text-sm text-ink-2">{o.voided_at && time(o.voided_at)} · {o.void_reason}</p>
                    </li>
                  ))}
                  {s.voidedItems.map((i) => {
                    const o = s.orderById.get(i.order_id)
                    return (
                      <li key={i.id} className="py-2.5">
                        <p className="flex justify-between gap-3 font-semibold"><span>{i.quantity} × {i.product_name} · #{o?.number}</span><span>{money(i.quantity * i.unit_price)}</span></p>
                        <p className="text-sm text-ink-2">{i.voided_at && time(i.voided_at)} · {i.void_reason}</p>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  )
}
