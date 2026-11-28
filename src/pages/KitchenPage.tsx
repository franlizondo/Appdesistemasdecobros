import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useApp } from '../context/AppContext'
import { useToast } from '../context/ToastContext'
import { useRealtime } from '../hooks/useRealtime'
import { useWakeLock } from '../hooks/useWakeLock'
import { Button, Empty } from '../components/ui'
import { Icon } from '../components/Icon'
import { ConnectionBadge, OfflineBanner } from '../components/ConnectionBadge'
import { supabase, errorMessage } from '../lib/supabase'
import { elapsed, minutesSince, time } from '../lib/format'
import { labelOf, normalizeItem } from '../lib/orders'
import { audioUnlocked, playNewOrder, unlockAudio } from '../lib/sound'
import type { Order, OrderItem, Ticket } from '../lib/types'

interface Card {
  ticket: Ticket
  order: Order
  items: OrderItem[]
  allVoided: boolean
}

export default function KitchenPage({ fullscreen = false }: { fullscreen?: boolean }) {
  const { settings, device, setDevice } = useApp()
  const toast = useToast()
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [orders, setOrders] = useState<Map<string, Order>>(new Map())
  const [items, setItems] = useState<OrderItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [soundOn, setSoundOn] = useState(audioUnlocked())
  const [now, setNow] = useState(Date.now())
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const [alertFlash, setAlertFlash] = useState(false)
  const seen = useRef<Set<string> | null>(null)
  const wake = useWakeLock(true)

  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now())
      setSoundOn(audioUnlocked())
    }, 1000)
    return () => clearInterval(t)
  }, [])

  // Cualquier toque en la pantalla vuelve a habilitar el sonido (los celulares lo "duermen")
  useEffect(() => {
    const onTouch = () => {
      if (!audioUnlocked()) void unlockAudio().then(setSoundOn)
    }
    window.addEventListener('pointerdown', onTouch)
    return () => window.removeEventListener('pointerdown', onTouch)
  }, [])

  const load = useCallback(async () => {
    const since = new Date(Date.now() - 36 * 3600_000).toISOString()
    const { data: t, error } = await supabase
      .from('kitchen_tickets')
      .select('*')
      .eq('to_kitchen', true)
      .in('status', ['pendiente', 'preparando', 'listo'])
      .gte('created_at', since)
      .order('created_at')
    if (error || !t) return
    const list = t as Ticket[]
    const orderIds = [...new Set(list.map((x) => x.order_id))]
    const ticketIds = list.map((x) => x.id)
    const [o, i] = await Promise.all([
      orderIds.length ? supabase.from('orders').select('*').in('id', orderIds) : Promise.resolve({ data: [], error: null }),
      ticketIds.length ? supabase.from('order_items').select('*').in('ticket_id', ticketIds).eq('to_kitchen', true).order('created_at') : Promise.resolve({ data: [], error: null }),
    ])
    if (o.error || i.error) return
    setTickets(list)
    setOrders(new Map((o.data as Order[]).map((x) => [x.id, x])))
    setItems((i.data as OrderItem[]).map(normalizeItem))
    setLoaded(true)

    // ¿Llegaron pedidos nuevos?
    const active = list.filter((x) => x.status === 'pendiente').map((x) => x.id)
    if (seen.current === null) {
      seen.current = new Set(list.map((x) => x.id))
    } else {
      const nuevos = active.filter((id) => !seen.current!.has(id))
      list.forEach((x) => seen.current!.add(x.id))
      if (nuevos.length) {
        if (device.soundEnabled) void playNewOrder().then((ok) => { if (!ok) setSoundOn(false) })
        setAlertFlash(true)
        setTimeout(() => setAlertFlash(false), 3500)
        setFresh((f) => new Set([...f, ...nuevos]))
        setTimeout(() => setFresh((f) => new Set([...f].filter((id) => !nuevos.includes(id)))), 4000)
      }
    }
  }, [device.soundEnabled])

  useEffect(() => { void load() }, [load])
  useRealtime(['kitchen_tickets', 'order_items', 'orders'], load, 10000)

  const cards = useMemo<Card[]>(() => {
    const byTicket = new Map<string, OrderItem[]>()
    for (const i of items) byTicket.set(i.ticket_id, [...(byTicket.get(i.ticket_id) ?? []), i])
    return tickets
      .map((t) => {
        const order = orders.get(t.order_id)
        const list = byTicket.get(t.id) ?? []
        if (!order) return null
        return { ticket: t, order, items: list, allVoided: order.status === 'anulado' || (list.length > 0 && list.every((i) => i.status === 'anulado')) }
      })
      .filter((c): c is Card => c !== null && c.items.length > 0)
  }, [tickets, orders, items])

  const active = cards.filter((c) => c.ticket.status !== 'listo')
  const recentReady = cards
    .filter((c) => c.ticket.status === 'listo' && c.ticket.ready_at && now - new Date(c.ticket.ready_at).getTime() < 30 * 60_000)
    .sort((a, b) => (b.ticket.ready_at ?? '').localeCompare(a.ticket.ready_at ?? ''))

  const setStatus = async (t: Ticket, status: Ticket['status']) => {
    setTickets((list) => list.map((x) => (x.id === t.id ? { ...x, status, ready_at: status === 'listo' ? new Date().toISOString() : x.ready_at } : x)))
    const { error } = await supabase.from('kitchen_tickets').update({ status }).eq('id', t.id)
    if (error) {
      toast({ type: 'error', title: 'No se pudo actualizar', message: errorMessage(error) })
      void load()
    }
  }

  const enableSound = async () => {
    const ok = await unlockAudio()
    setSoundOn(ok)
    if (ok) {
      setDevice({ soundEnabled: true })
      const played = await playNewOrder()
      if (!played) toast({ type: 'warning', title: 'El navegador no dejó reproducir el sonido', message: 'Subí el volumen multimedia, sacá el modo silencio y tocá de nuevo.' })
    } else toast({ type: 'error', title: 'No se pudo activar el sonido', message: 'Subí el volumen del dispositivo y probá de nuevo.' })
  }

  const header = (
    <div className={`flex flex-wrap items-center justify-between gap-3 ${fullscreen ? 'border-b border-line bg-surface px-4 py-3' : 'mb-4'}`}>
      <div className="flex items-center gap-3">
        {fullscreen && <img src="/icon.svg" alt="" className="h-10 w-10 rounded-xl" />}
        <div>
          <h1 className="text-2xl font-extrabold">Cocina{fullscreen ? ` · ${settings.bar_name}` : ''}</h1>
          <p className="text-ink-2">
            {active.length} pedido{active.length === 1 ? '' : 's'} en curso
            {!settings.kitchen_enabled && <span className="ml-2 font-semibold text-warn">· El envío a cocina está desactivado en Ajustes</span>}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span className="hidden text-3xl font-bold tabular-nums sm:block">{time(new Date(now))}</span>
        <Button variant={soundOn ? 'secondary' : 'primary'} icon={soundOn ? 'volume' : 'volumeOff'} onClick={enableSound}>
          {soundOn ? 'Probar sonido' : 'Activar sonido'}
        </Button>
        <ConnectionBadge compact />
        {fullscreen && (
          <Link to="/ajustes" className="flex h-12 w-12 items-center justify-center rounded-xl bg-surface-3" aria-label="Ajustes">
            <Icon name="ajustes" className="h-5 w-5" />
          </Link>
        )}
      </div>
    </div>
  )

  return (
    <div className={fullscreen ? 'flex min-h-dvh flex-col' : ''}>
      {alertFlash && (
        <div className="pointer-events-none fixed inset-0 z-[90] animate-pulse border-[14px] border-accent bg-accent/15">
          <p className="absolute inset-x-0 top-1/3 text-center text-5xl font-black text-accent drop-shadow-lg">¡PEDIDO NUEVO!</p>
        </div>
      )}
      {header}
      {fullscreen && <OfflineBanner />}
      {!soundOn && (
        <button onClick={enableSound} className="mx-4 mt-4 flex items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-accent bg-accent-soft px-5 py-5 text-xl font-bold text-accent md:mx-0">
          <Icon name="bell" className="h-7 w-7" /> Tocá acá para activar el aviso sonoro de pedidos nuevos
        </button>
      )}
      {wake.supported && !wake.active && (
        <p className="mx-4 mt-2 text-center text-sm text-ink-3 md:mx-0">Tocá la pantalla una vez para que no se apague sola.</p>
      )}

      <div className={fullscreen ? 'flex-1 p-4' : 'mt-4'}>
        {!loaded ? (
          <p className="py-20 text-center text-xl text-ink-2">Cargando pedidos…</p>
        ) : active.length === 0 ? (
          <Empty icon="cocina" title="Sin pedidos pendientes">Los pedidos nuevos aparecen acá al instante, con sonido.</Empty>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {active.map((c) => (
              <KitchenCard key={c.ticket.id} card={c} now={now} fresh={fresh.has(c.ticket.id)} warn={settings.kitchen_warn_min} late={settings.kitchen_late_min} onStatus={setStatus} />
            ))}
          </div>
        )}

        {recentReady.length > 0 && (
          <section className="mt-8">
            <h2 className="mb-3 text-lg font-bold text-ink-2">Listos recientemente</h2>
            <div className="scroll-x">
              {recentReady.map((c) => (
                <div key={c.ticket.id} className="flex shrink-0 items-center gap-3 rounded-2xl border border-success/40 bg-success-soft px-4 py-2.5">
                  <span className="font-bold text-success">#{c.order.number}{c.ticket.seq > 1 ? `·${c.ticket.seq - 1}` : ''} {labelOf(c.order)}</span>
                  <span className="text-sm text-ink-2">{c.ticket.ready_at && time(c.ticket.ready_at)}</span>
                  <button className="rounded-lg bg-black/25 px-3 py-2 text-sm font-semibold active:bg-black/40" onClick={() => setStatus(c.ticket, 'preparando')}>Deshacer</button>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

function KitchenCard({ card, now, fresh, warn, late, onStatus }: { card: Card; now: number; fresh: boolean; warn: number; late: number; onStatus: (t: Ticket, s: Ticket['status']) => void }) {
  const { ticket, order, items, allVoided } = card
  const mins = minutesSince(ticket.created_at, now)
  const level = allVoided ? 'void' : mins >= late ? 'late' : mins >= warn ? 'warn' : 'ok'
  const frame = {
    ok: ticket.status === 'preparando' ? 'border-info bg-surface' : 'border-line bg-surface',
    warn: 'border-warn bg-warn-soft',
    late: 'border-danger bg-danger-soft',
    void: 'border-danger bg-surface opacity-80',
  }[level]
  const timerTone = { ok: 'bg-surface-3 text-ink', warn: 'bg-warn text-black', late: 'bg-danger text-white animate-pulse', void: 'bg-surface-3 text-ink-3' }[level]

  return (
    <article className={`flex flex-col overflow-hidden rounded-3xl border-2 ${frame} ${fresh ? 'animate-flash' : ''}`}>
      <header className="flex items-start justify-between gap-3 px-5 pb-3 pt-4">
        <div className="min-w-0">
          <p className="text-4xl font-black leading-none tracking-tight">#{order.number}</p>
          <p className="mt-1.5 truncate text-2xl font-bold">{labelOf(order)}</p>
          {ticket.seq > 1 && <p className="mt-1 inline-block rounded-lg bg-accent px-2 py-0.5 text-sm font-extrabold uppercase text-accent-ink">Agregado {ticket.seq - 1}</p>}
        </div>
        <div className="text-right">
          <span className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-2xl font-extrabold tabular-nums ${timerTone}`}>
            <Icon name="clock" className="h-5 w-5" /> {elapsed(ticket.created_at, now)}
          </span>
          <p className="mt-1 text-sm text-ink-3">llegó {time(ticket.created_at)}</p>
        </div>
      </header>
      {allVoided && <p className="mx-5 mb-2 rounded-xl bg-danger px-3 py-2 text-center text-xl font-black text-white">ANULADO · NO PREPARAR</p>}
      <ul className="flex-1 space-y-2.5 px-5 pb-4">
        {items.map((i) => (
          <li key={i.id} className={i.status === 'anulado' ? 'opacity-50' : ''}>
            <p className={`text-2xl font-bold leading-snug ${i.status === 'anulado' ? 'line-through' : ''}`}>
              <span className="mr-2 inline-block min-w-10 rounded-lg bg-surface-3 px-2 text-center">{i.quantity}</span>
              {i.product_name}
            </p>
            {i.notes && i.status !== 'anulado' && (
              <p className="ml-12 mt-1 rounded-xl border-2 border-accent bg-accent-soft px-3 py-1.5 text-xl font-extrabold uppercase text-accent">⚠ {i.notes}</p>
            )}
            {i.status === 'anulado' && <p className="ml-12 text-base font-bold text-danger">ANULADO</p>}
          </li>
        ))}
      </ul>
      <footer className="grid gap-2 border-t border-line/70 p-3">
        {allVoided ? (
          <Button size="xl" variant="secondary" onClick={() => onStatus(ticket, 'entregado')}>Quitar de la pantalla</Button>
        ) : ticket.status === 'pendiente' ? (
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <button onClick={() => onStatus(ticket, 'preparando')} className="min-h-18 rounded-2xl bg-info text-xl font-extrabold text-white active:brightness-110">En preparación</button>
            <button onClick={() => onStatus(ticket, 'listo')} className="min-h-18 rounded-2xl bg-surface-3 px-5 text-lg font-bold text-success active:bg-line">Listo</button>
          </div>
        ) : (
          <button onClick={() => onStatus(ticket, 'listo')} className="flex min-h-18 items-center justify-center gap-3 rounded-2xl bg-success text-2xl font-black text-[#03210f] active:brightness-110">
            <Icon name="check" className="h-8 w-8" strokeWidth={3} /> LISTO
          </button>
        )}
        {ticket.status === 'preparando' && !allVoided && <p className="text-center text-sm font-semibold text-info">En preparación desde {ticket.started_at && time(ticket.started_at)}</p>}
      </footer>
    </article>
  )
}
